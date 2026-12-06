// [107] S07: the CIMA performance targets, measured on demand, never in CI (CI stays inside its 4-minute budget).
//   DATABASE_URL=postgres://app_register@localhost:5432/throwaway npx tsx scripts/cima-perf.ts
// In a workspace of its own it records 1,000 applications (each an asset of one legal entity), 500 providers with an
// arrangement each and 10,000 evidence records, then times each list the CIMA screens load (p95 of 30 runs) and the report
// job (generate a snapshot of the nine reports, approve it, build its inspection bundle). Targets: a list's p95 under
// 2 seconds, the report job within 60 seconds. These are product targets, not regulatory thresholds. It writes only to a
// throwaway database: it refuses one that is not on this machine, one whose name does not say "perf" or "throwaway", and
// one holding any workspace but an empty default one and earlier runs' own. The numbers go in docs/quality/performance.md.
import {cpus, totalmem} from 'node:os';
import {performance} from 'node:perf_hooks';
import {and, count, eq, inArray} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {APP_CRITICALITY, APP_KIND, DEFAULT_WORKSPACE_SLUG, ENTITY_ROLE, LICENCE_TYPE, MATERIALITY, MEMBER_ROLE, PACK_KEY, REPORT_FORMAT} from '../src/lib/constants';
import type {AppDatabase} from '../src/lib/db/client';
import {newId} from '../src/lib/db/ids';
import {isLocalDatabaseUrl} from '../src/lib/db/local-database';
import * as schema from '../src/lib/db/schema';
import {apps, legalEntities, packControls, people, workspaces} from '../src/lib/db/schema';
import {addDaysIso, todayIso} from '../src/lib/notice-alerts';
import {SYSTEM_ACTOR, type Actor} from '../src/lib/services/actor';
import {createApp, listActiveApps} from '../src/lib/services/apps';
import {addEvidence, listEvidence} from '../src/lib/services/cima-evidence';
import {createArrangement, createProvider, providerRegister} from '../src/lib/services/cima-providers';
import {approveSnapshot, createReportLink, downloadReport, generateSnapshot, reportSummaries} from '../src/lib/services/cima-report-snapshots';
import {listEntityControls, loadControlPack, publishControlPack, reviewControlPack} from '../src/lib/services/control-packs';
import {linkEntityAsset, listEntityAssets} from '../src/lib/services/entity-assets';
import {createLegalEntity, grantEntityRole, type EntityCaller} from '../src/lib/services/legal-entities';
import {createPerson} from '../src/lib/services/people';
import {addUser} from '../src/lib/services/users';

const VOLUME = {apps: 1000, providers: 500, evidence: 10_000} as const;
const TARGET_MS = {listP95: 2000, reportJob: 60_000} as const;
const RUNS = 30;
const WARM_UP_RUNS = 2;
const PERCENTILE = 0.95;
const PROGRESS_EVERY = 1000;
/** The run's own workspaces: a slug with this prefix and the run's time. */
const RUN_SLUG_PREFIX = 's07-performance-';
/** A throwaway database says so in its name. */
const THROWAWAY_DATABASE_NAME = /perf|throwaway/i;
const NOT_THROWAWAY = 'cima-perf writes thousands of records: point DATABASE_URL at a throwaway database on this machine (localhost), named for it (perf or throwaway in its name), that holds nothing but earlier S07 runs';
const PASSWORD = 'a long enough password for the S07 run';
const REASON_MAX_LENGTH = 300;

type Setup = {db: AppDatabase; workspaceId: string; entityId: string; admin: Actor; adminCaller: EntityCaller; reviewer: Actor; reviewerCaller: EntityCaller};

function assertThrowawayUrl(url: string): void {
  if (!isLocalDatabaseUrl(url) || !THROWAWAY_DATABASE_NAME.test(new URL(url).pathname)) {
    throw new Error(NOT_THROWAWAY);
  }
}

/** Every workspace is an earlier run's, or the default one with no apps, people or legal entities: nobody's real data. */
async function assertThrowawayData(db: AppDatabase): Promise<void> {
  const rows = await db.select({id: workspaces.id, slug: workspaces.slug}).from(workspaces);
  const defaults = rows.filter((row) => row.slug === DEFAULT_WORKSPACE_SLUG).map((row) => row.id);
  const others = rows.filter((row) => row.slug !== DEFAULT_WORKSPACE_SLUG && !row.slug.startsWith(RUN_SLUG_PREFIX));
  const counts =
    defaults.length > 0
      ? await Promise.all([
          db.select({n: count()}).from(apps).where(inArray(apps.workspaceId, defaults)),
          db.select({n: count()}).from(people).where(inArray(people.workspaceId, defaults)),
          db.select({n: count()}).from(legalEntities).where(inArray(legalEntities.workspaceId, defaults)),
        ])
      : [];
  const held = counts.reduce((sum, [row]) => sum + (row?.n ?? 0), 0);
  if (others.length > 0 || held > 0) {
    throw new Error(NOT_THROWAWAY);
  }
}

/** Milliseconds to run `work` and turn its answer into JSON, as a route does. */
async function timed(work: () => Promise<unknown>): Promise<number> {
  const started = performance.now();
  JSON.stringify(await work());
  return performance.now() - started;
}

function percentile(samples: number[], share: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(share * sorted.length) - 1];
}

const ms = (value: number) => `${Math.round(value).toLocaleString('en-GB')} ms`;
const verdict = (isMet: boolean) => (isMet ? 'met' : 'MISSED');

async function setUp(db: AppDatabase): Promise<Setup> {
  const stamp = Date.now().toString(36);
  const workspaceId = newId();
  await db.insert(workspaces).values({id: workspaceId, name: `S07 performance ${stamp}`, slug: `${RUN_SLUG_PREFIX}${stamp}`});
  const adminId = await addUser(db, workspaceId, {name: 'Perf Admin', email: `perf.admin.${stamp}@example.test`, password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
  const reviewerId = await addUser(db, workspaceId, {name: 'Perf Reviewer', email: `perf.reviewer.${stamp}@example.test`, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
  const admin: Actor = {name: 'Perf Admin', keyId: null, userId: adminId};
  const adminCaller: EntityCaller = {userId: adminId, isTenantAdmin: true};
  const entity = await createLegalEntity(db, workspaceId, {legalName: `Perf Corporate Services ${stamp} Ltd`, licenceType: LICENCE_TYPE.corporateServices}, admin, adminId);
  await grantEntityRole(db, workspaceId, entity.id, {userId: reviewerId, role: ENTITY_ROLE.independentReviewer}, admin, adminCaller);
  const pack = await loadControlPack(db, workspaceId, entity.id, {packKey: PACK_KEY.cimaCyber2023}, admin, adminCaller);
  await reviewControlPack(db, workspaceId, entity.id, pack.id, {note: 'S07 performance run: fictional data.'}, admin, adminCaller);
  await publishControlPack(db, workspaceId, entity.id, pack.id, {markObligationsApplicable: true}, admin, adminCaller);
  return {db, workspaceId, entityId: entity.id, admin, adminCaller, reviewer: {name: 'Perf Reviewer', keyId: null, userId: reviewerId}, reviewerCaller: {userId: reviewerId, isTenantAdmin: false}};
}

/** The volume of S07, through the same services the routes use, so every row is shaped as the app makes it. */
async function populate(setup: Setup): Promise<void> {
  const {db, workspaceId, entityId, admin, adminCaller} = setup;
  const owner = await createPerson(db, workspaceId, {name: 'Perf Owner', email: `perf.owner.${workspaceId.slice(0, 8)}@example.test`});
  const appIds: string[] = [];
  const assetIds: string[] = [];
  for (let index = 0; index < VOLUME.apps; index += 1) {
    const criticality = index % 10 === 0 ? APP_CRITICALITY.critical : APP_CRITICALITY.medium;
    const app = await createApp(db, workspaceId, {name: `Perf App ${index}`, kind: APP_KIND.saas, ownerId: owner.id, criticality});
    appIds.push(app.id);
    assetIds.push((await linkEntityAsset(db, workspaceId, entityId, {appId: app.id, businessFunction: `Business function ${index}`}, admin, adminCaller)).id);
  }
  console.log(`Added ${appIds.length} applications, each an asset of the entity`);
  for (let index = 0; index < VOLUME.providers; index += 1) {
    const provider = await createProvider(db, workspaceId, entityId, {legalName: `Perf Provider ${index} Ltd`, services: 'Hosting', appIds: [appIds[2 * index], appIds[2 * index + 1]]}, admin, adminCaller);
    const material = index % 5 === 0;
    await createArrangement(
      db,
      workspaceId,
      entityId,
      provider.id,
      material ? {service: `Service ${index}`, materiality: MATERIALITY.material, materialityRationale: 'Client data', ownerId: owner.id} : {service: `Service ${index}`, materiality: MATERIALITY.notMaterial},
      admin,
      adminCaller,
    );
  }
  console.log(`Added ${VOLUME.providers} providers with an arrangement each`);
  const controls = await db.select({id: packControls.id}).from(packControls).where(and(eq(packControls.workspaceId, workspaceId), eq(packControls.entityId, entityId)));
  const today = todayIso();
  for (let index = 0; index < VOLUME.evidence; index += 1) {
    await addEvidence(
      db,
      workspaceId,
      entityId,
      {
        title: `Evidence ${index}`,
        controlIds: [controls[index % controls.length].id],
        assetIds: [assetIds[index % assetIds.length]],
        url: `https://evidence.example.test/s07/${index}`,
        collectedOn: today,
        expiresOn: addDaysIso(today, 365),
      },
      admin,
      adminCaller,
    );
    if ((index + 1) % PROGRESS_EVERY === 0) {
      console.log(`Added ${index + 1} evidence records`);
    }
  }
}

async function measureLists(setup: Setup): Promise<{name: string; p50: number; p95: number; max: number}[]> {
  const {db, workspaceId, entityId} = setup;
  const lists: [string, () => Promise<unknown>][] = [
    ['Applications list (1,000 apps)', () => listActiveApps(db, workspaceId)],
    ['CIMA Assets register (1,000 assets)', () => listEntityAssets(db, workspaceId, entityId)],
    ['CIMA Providers register (500 providers)', () => providerRegister(db, workspaceId, entityId)],
    ['CIMA Evidence vault (10,000 records)', () => listEvidence(db, workspaceId, entityId)],
    ['CIMA Controls (118 controls, 10,000 links)', () => listEntityControls(db, workspaceId, entityId)],
    ['CIMA Reports tab (nine report summaries)', () => reportSummaries(db, workspaceId, entityId)],
  ];
  const results = [];
  for (const [name, work] of lists) {
    for (let run = 0; run < WARM_UP_RUNS; run += 1) await work();
    const samples: number[] = [];
    for (let run = 0; run < RUNS; run += 1) samples.push(await timed(work));
    results.push({name, p50: percentile(samples, 0.5), p95: percentile(samples, PERCENTILE), max: Math.max(...samples)});
  }
  return results;
}

type JobStep = {name: string; ms: number; failure: string | null};

/** The database's own reason for a failure, not the failed statement, which can carry thousands of parameters. */
function reasonOf(error: unknown): string {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const code = (cause as {code?: unknown}).code;
  const message = cause instanceof Error ? cause.message : String(cause);
  const prefix = typeof code === 'string' && !message.startsWith(code) ? `${code}: ` : '';
  return `${prefix}${message}`.slice(0, REASON_MAX_LENGTH);
}

/** One step of the report job, timed to its end or to its failure. */
async function step(name: string, work: () => Promise<unknown>): Promise<JobStep> {
  const started = performance.now();
  try {
    JSON.stringify(await work());
    return {name, ms: performance.now() - started, failure: null};
  } catch (error) {
    return {name, ms: performance.now() - started, failure: reasonOf(error)};
  }
}

/** Generate, approve and bundle, stopping at the first step that fails: a failure is reported, not thrown. */
async function measureReportJob(setup: Setup): Promise<JobStep[]> {
  const {db, workspaceId, entityId, admin, adminCaller, reviewer, reviewerCaller} = setup;
  let snapshotId = '';
  const work: [string, () => Promise<unknown>][] = [
    ['Generate the snapshot (nine reports, frozen CSVs)', async () => (snapshotId = (await generateSnapshot(db, workspaceId, entityId, '{}', admin, adminCaller)).id)],
    ['Approve it (nine PDFs drawn and stored)', () => approveSnapshot(db, workspaceId, entityId, snapshotId, reviewer, reviewerCaller)],
    [
      'Build its inspection bundle (ZIP)',
      async () => {
        const link = await createReportLink(db, workspaceId, entityId, JSON.stringify({format: REPORT_FORMAT.zip, snapshotId}), reviewer);
        return (await downloadReport(db, workspaceId, entityId, link.token, reviewer)).bytes.length;
      },
    ],
  ];
  const steps: JobStep[] = [];
  for (const [name, run] of work) {
    steps.push(await step(name, run));
    if (steps.at(-1)!.failure) break;
  }
  return steps;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set (see .env.example)');
  }
  assertThrowawayUrl(url);
  const client = postgres(url, {max: 1, onnotice: () => {}});
  try {
    const db = drizzle(client, {schema});
    await assertThrowawayData(db);
    const [{version}] = await client<{version: string}[]>`select version()`;
    console.log(`Environment: Node ${process.version}; ${version.split(',')[0]}; ${cpus().length} × ${cpus()[0]?.model ?? 'unknown CPU'}; ${Math.round(totalmem() / 2 ** 30)} GiB memory`);
    const started = performance.now();
    const setup = await setUp(db);
    await populate(setup);
    console.log(`Population took ${ms(performance.now() - started)}`);

    let isMet = true;
    console.log(`\n| List | p50 | p95 | max | Target p95 < ${ms(TARGET_MS.listP95)} |\n| --- | --- | --- | --- | --- |`);
    for (const list of await measureLists(setup)) {
      const met = list.p95 < TARGET_MS.listP95;
      isMet &&= met;
      console.log(`| ${list.name} | ${ms(list.p50)} | ${ms(list.p95)} | ${ms(list.max)} | ${verdict(met)} |`);
    }
    const job = await measureReportJob(setup);
    const failure = job.find((jobStep) => jobStep.failure)?.failure ?? null;
    const total = job.reduce((sum, jobStep) => sum + jobStep.ms, 0);
    const isJobMet = failure === null && total < TARGET_MS.reportJob;
    isMet &&= isJobMet;
    console.log(`\n| Report job step | Time |\n| --- | --- |`);
    for (const jobStep of job) {
      console.log(`| ${jobStep.name} | ${ms(jobStep.ms)}${jobStep.failure ? `, then failed: ${jobStep.failure}` : ''} |`);
    }
    console.log(`| Total, target < ${ms(TARGET_MS.reportJob)} | ${ms(total)} (${failure ? 'failed' : verdict(isJobMet)}) |`);
    console.log(isMet ? '\nS07 targets met.' : '\nS07 target missed: see the rows marked MISSED.');
    process.exitCode = isMet ? 0 : 1;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(reasonOf(error));
  process.exit(1);
});
