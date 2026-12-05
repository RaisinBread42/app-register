import {createHmac, randomBytes} from 'node:crypto';
import {and, asc, eq, gt, lt, sql} from 'drizzle-orm';
import {
  APP_KIND,
  STACK_CHECK_ALL_VISITORS,
  STACK_CHECK_BUDGET_MS,
  STACK_CHECK_DAILY_LIMIT_PER_ADDRESS,
  STACK_CHECK_DAILY_LIMIT_TOTAL,
  STACK_CHECK_INPUT_MAX_BYTES,
  STACK_CHECK_RESULT_DAYS,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {people, stackCheckFindings, stackCheckPackages, stackCheckRateLimits, stackChecks, stackCheckSalts, users} from '@/lib/db/schema';
import {readPublicPackageJson, SourceReadError} from '@/lib/github';
import {sha256Hex} from '@/lib/hash';
import {createFetchText} from '@/lib/monitoring/http';
import type {Actor} from './actor';
import {createApp, getApp, type AppDetailView} from './apps';
import {importDependencies} from './dependency-import';
import {NotFoundError, TooManyRequestsError, ValidationError} from './errors';
import {createPackageSources, type Fetch} from './package-sources';
import {createPerson} from './people';
import {checkStack, parseRepositoryUrl, readStackInput, type StackResult, type StackSources} from './stack-check';

/**
 * [91] The free public stack check's records. A result is stored under a random share token (only its hash is kept) and
 * deleted STACK_CHECK_RESULT_DAYS later; it holds packages and what the public sources said, never who asked. The rate
 * limit counts checks per visitor per day, where a visitor is an HMAC of their address with that day's random salt;
 * every check first deletes earlier days' counts and salts, and expired results. Keeping a result turns its packages
 * into an application of the signed-in person's workspace.
 */

export type StackCheckView = StackResult & {checkedAt: Date; expiresAt: Date};

const DAY_MS = 86_400_000;
const TOKEN_BYTES = 32;
const SALT_BYTES = 32;
const GONE = `This check result is no longer available: results are kept for ${STACK_CHECK_RESULT_DAYS} days`;
const NAMELESS_PROJECT = 'Checked stack';
const randomText = (bytes: number) => randomBytes(bytes).toString('base64url');

export type RunOptions = {sources?: StackSources; send?: Fetch; now?: Date; budgetMs?: number};

/**
 * Runs one check for a visitor: counts it against the day's limits (refused past them), reads the package.json (the
 * text itself, or a public GitHub repository's through the GitHub API), checks it and stores the result.
 */
export async function runPublicStackCheck(db: AppDatabase, input: string, address: string, options: RunOptions = {}): Promise<{token: string; check: StackCheckView}> {
  const {send = fetch, now = new Date(), budgetMs = STACK_CHECK_BUDGET_MS} = options;
  await deleteExpired(db, now);
  await countCheck(db, address, now);
  const signal = AbortSignal.timeout(budgetMs);
  const sources = options.sources ?? {packages: createPackageSources(send), fetchText: createFetchText(send)};
  const result = await checkStack(await readInput(input, send), sources, isoDay(now), signal);
  const token = randomText(TOKEN_BYTES);
  const expiresAt = new Date(now.getTime() + STACK_CHECK_RESULT_DAYS * DAY_MS);
  await store(db, sha256Hex(token), result, now, expiresAt);
  return {token, check: {...result, checkedAt: now, expiresAt}};
}

/** A pasted package.json, or a public GitHub repository's address (read through the GitHub API, never fetched itself). */
async function readInput(text: string, send: Fetch): Promise<ReturnType<typeof readStackInput>> {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed === '') {
    return readStackInput(text);
  }
  const repository = parseRepositoryUrl(trimmed);
  if (!repository) {
    throw new ValidationError('Only a public GitHub repository can be read (https://github.com/owner/repository); for anything else, paste its package.json');
  }
  try {
    return readStackInput(await readPublicPackageJson(repository.owner, repository.name, STACK_CHECK_INPUT_MAX_BYTES, send), repository.name);
  } catch (error) {
    throw error instanceof SourceReadError ? new ValidationError(error.message) : error;
  }
}

/** A stored result by its share token; a 404 once it expired or for a token nobody was given. */
export async function getStackCheck(db: AppDatabase, token: string, now = new Date()): Promise<StackCheckView> {
  const [row] = await db
    .select()
    .from(stackChecks)
    .where(and(eq(stackChecks.tokenHash, sha256Hex(token)), gt(stackChecks.expiresAt, now)));
  if (!row) {
    throw new NotFoundError(GONE);
  }
  const packages = await db
    .select({name: stackCheckPackages.name, version: stackCheckPackages.version, isDev: stackCheckPackages.isDev, isOnNpm: stackCheckPackages.isOnNpm})
    .from(stackCheckPackages)
    .where(eq(stackCheckPackages.checkId, row.id))
    .orderBy(asc(stackCheckPackages.position));
  const findings = await db.select().from(stackCheckFindings).where(eq(stackCheckFindings.checkId, row.id)).orderBy(asc(stackCheckFindings.position));
  return {
    projectName: row.projectName,
    nodeVersion: row.nodeVersion,
    checkedAt: row.checkedAt,
    expiresAt: row.expiresAt,
    packages,
    findings: findings.map((finding) => ({
      kind: finding.kind,
      subject: finding.subject,
      version: finding.version,
      label: finding.label,
      severity: finding.severity,
      advisoryId: finding.advisoryId,
      summary: finding.summary,
      endOfSupportOn: finding.endOfSupportOn,
      latestVersion: finding.latestVersion,
      sourceUrl: finding.sourceUrl,
    })),
  };
}

/**
 * "Keep watching this": a new in-house application in the signed-in person's workspace, named after the project, owned
 * by them (their entry in People, added when they have none) and with the checked packages as its dependencies.
 */
export async function keepStackCheck(db: AppDatabase, workspaceId: string, userId: string, token: string, actor: Actor, now = new Date()): Promise<AppDetailView> {
  const check = await getStackCheck(db, token, now);
  const owner = await ownPerson(db, workspaceId, userId);
  const app = await createApp(db, workspaceId, {name: check.projectName ?? NAMELESS_PROJECT, kind: APP_KIND.inHouse, ownerId: owner}, undefined, actor);
  if (check.packages.length > 0) {
    await importDependencies(db, workspaceId, app.id, packageFile(check.packages));
  }
  return getApp(db, workspaceId, app.id);
}

/** The signed-in person's entry in People (by their email), added with their own name when there is none. */
async function ownPerson(db: AppDatabase, workspaceId: string, userId: string): Promise<string> {
  const [user] = await db.select({name: users.name, email: users.email}).from(users).where(eq(users.id, userId));
  const [person] = await db.select({id: people.id}).from(people).where(and(eq(people.workspaceId, workspaceId), eq(people.email, user.email)));
  return person?.id ?? (await createPerson(db, workspaceId, {name: user.name, email: user.email})).id;
}

/** The checked packages as a package.json, so the register's own import records them. */
function packageFile(packages: StackResult['packages']): string {
  const section = (isDev: boolean) => Object.fromEntries(packages.filter((pkg) => pkg.isDev === isDev).map((pkg) => [pkg.name, pkg.version]));
  return JSON.stringify({dependencies: section(false), devDependencies: section(true)});
}

/** Counts a check against the visitor's and everyone's limit for the day; refuses it past either. */
export async function countCheck(db: AppDatabase, address: string, now: Date): Promise<void> {
  const day = isoDay(now);
  const visitor = createHmac('sha256', await daySalt(db, day)).update(address).digest('hex');
  if ((await addOne(db, day, visitor)) > STACK_CHECK_DAILY_LIMIT_PER_ADDRESS) {
    throw new TooManyRequestsError(`You have run ${STACK_CHECK_DAILY_LIMIT_PER_ADDRESS} free checks today: try again tomorrow, or sign up to keep watching your stack`);
  }
  if ((await addOne(db, day, STACK_CHECK_ALL_VISITORS)) > STACK_CHECK_DAILY_LIMIT_TOTAL) {
    throw new TooManyRequestsError('The free check is busy today: try again tomorrow');
  }
}

async function addOne(db: AppDatabase, day: string, visitor: string): Promise<number> {
  const [row] = await db
    .insert(stackCheckRateLimits)
    .values({day, visitor, checks: 1})
    .onConflictDoUpdate({target: [stackCheckRateLimits.day, stackCheckRateLimits.visitor], set: {checks: sql`${stackCheckRateLimits.checks} + 1`}})
    .returning({checks: stackCheckRateLimits.checks});
  return row.checks;
}

/** The day's salt, made by the first check of the day. */
async function daySalt(db: AppDatabase, day: string): Promise<string> {
  await db.insert(stackCheckSalts).values({day, salt: randomText(SALT_BYTES)}).onConflictDoNothing();
  const [row] = await db.select({salt: stackCheckSalts.salt}).from(stackCheckSalts).where(eq(stackCheckSalts.day, day));
  return row.salt;
}

/** Retention: earlier days' counts and salts, and results past their expiry (with their packages and findings). */
export async function deleteExpired(db: AppDatabase, now: Date): Promise<void> {
  const day = isoDay(now);
  await db.delete(stackCheckRateLimits).where(lt(stackCheckRateLimits.day, day));
  await db.delete(stackCheckSalts).where(lt(stackCheckSalts.day, day));
  await db.delete(stackChecks).where(lt(stackChecks.expiresAt, now));
}

async function store(db: AppDatabase, tokenHash: string, result: StackResult, now: Date, expiresAt: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const checkId = newId();
    await tx.insert(stackChecks).values({id: checkId, tokenHash, projectName: result.projectName, nodeVersion: result.nodeVersion, checkedAt: now, expiresAt});
    if (result.packages.length > 0) {
      await tx.insert(stackCheckPackages).values(result.packages.map((pkg, position) => ({id: newId(), checkId, position, ...pkg})));
    }
    if (result.findings.length > 0) {
      await tx.insert(stackCheckFindings).values(result.findings.map((finding, position) => ({id: newId(), checkId, position, ...finding})));
    }
  });
}

/** The UTC day of `now`, as YYYY-MM-DD. */
function isoDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}
