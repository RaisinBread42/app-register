import {and, asc, count, eq, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CHANGE_KIND,
  CODE_LINK_MAX_TOKENS,
  CODE_LINK_ON_SAVE_DEADLINE_MS,
  CODE_LINK_RETRY_DAYS,
  DAILY_JOB_CODE_LINK_SHARE_MS,
  DELIVERY_ERROR_MAX_LENGTH,
  MS_PER_DAY,
  SOURCE_NAME_MAX_LENGTH,
  SOURCE_NOT_READ,
  SOURCE_PROVIDER,
  SOURCE_PROVIDERS,
  SYNC_SOURCE_LABEL,
  SYNC_SOURCE_OF_PROVIDER,
  type ManifestFile,
  type SourceProvider,
} from '@/lib/constants';
import {codeLinkRepository, isCodeLinkRepository, type CodeLinkRepository} from '@/lib/code-link';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appRepositories, apps, auditEvents, azureConnections, entraConnections, sourceCredentials} from '@/lib/db/schema';
import {isAzureProjectName, isAzureRepositoryName, readAzureRepository} from '@/lib/azure-devops';
import {isOrganizationName, isRepositoryName, readRepository} from '@/lib/github';
import {DeadlinePassedError, SourceReadError, sendBefore, unlessOutOfTime, type RepositoryRead} from '@/lib/source-read';
import {CredentialsKeyError, open, seal} from '@/lib/secret-box';
import {SYSTEM_ACTOR, actorColumns, type Actor} from './actor';
import {lockActiveApp} from './app-scope';
import {comparePackages, importDependencies, parsePackageFile, type ImportedPackage, type PackageChange} from './dependency-import';
import {hasRecentProductionDeploy} from './deploy-reports';
import {assertRoomForSource} from './plans';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {recordAppEvent} from './notice-actions';
import {listWorkspaceIdsStalestFirst} from './workspaces';

/**
 * [42][43] Read-only sync from GitHub and Azure DevOps (spec §3 P1, §9). A token is stored only encrypted, shown by its last four characters,
 * and can be rotated or revoked from Settings; each of those is an audit event (never the token). An application can be
 * linked to one repository: its metadata and the dependencies declared in the agreed manifest file are read on demand and
 * by the daily job. Nothing else from the repository is stored. A failed read keeps what was read before and says why.
 */

/** [84] `organization` (and, for Azure DevOps, `project`): where "Find my applications" looks; null for a token that only links repositories. */
export type CredentialView = {
  id: string;
  provider: SourceProvider;
  label: string;
  hint: string;
  isRevoked: boolean;
  repositories: number;
  organization: string | null;
  project: string | null;
  createdAt: Date;
  updatedAt: Date;
};
export type RepositoryView = {
  appId: string;
  provider: SourceProvider;
  owner: string;
  project: string | null;
  name: string;
  credentialId: string;
  defaultBranch: string | null;
  lastPushAt: Date | null;
  isArchived: boolean | null;
  manifestFile: ManifestFile | null;
  syncedAt: Date | null;
  syncError: string | null;
};
export type SyncResult = {appId: string; isOk: boolean; manifestFile: ManifestFile | null; error: string | null};
/**
 * [131] What one read did, for Check now's answer: the repository as linked when it began, the branch read, the packages
 * the file lists, the packages this read changed, and while production deploys say what runs (`isDeploysTruth`: it then
 * only adds packages), the versions it found that differ and left as they were. `isLinkChanged`: the link changed while
 * the code host was being read, so nothing was written.
 */
export type SyncReport = SyncResult & {
  repository: RepositoryView;
  branch: string | null;
  packages: ImportedPackage[];
  changes: PackageChange[];
  notApplied: PackageChange[];
  isDeploysTruth: boolean;
  isLinkChanged: boolean;
};

const NOTHING_APPLIED = {branch: null, packages: [], changes: [], notApplied: [], isDeploysTruth: false, isLinkChanged: false};

const HINT_LENGTH = 4;
const TOKEN_MIN_LENGTH = 20;
const TOKEN_MAX_LENGTH = 400;
const NO_MANIFEST = 'No package-lock.json or package.json at the repository root: no dependencies were read';
const ARCHIVED_REPOSITORY = 'The repository is disabled: its files cannot be read, so the dependencies read before are kept';
const LINK_CHANGED = 'The repository link changed while it was being read: nothing was written';

/** [88] Whether a repository's stored `syncError` says its last read failed; no manifest or a disabled repository is a read that answered. */
export function isReadFailure(syncError: string | null): boolean {
  return syncError !== null && syncError !== NO_MANIFEST && syncError !== ARCHIVED_REPOSITORY;
}

function validText(value: unknown, label: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  // No control characters (a NUL cannot even be stored).
  if (!text || text.length > SOURCE_NAME_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(text)) {
    throw new ValidationError(`${label}: 1 to ${SOURCE_NAME_MAX_LENGTH} characters`);
  }
  return text;
}

function validToken(value: unknown): string {
  const token = typeof value === 'string' ? value.trim() : '';
  // GitHub tokens are printable ASCII; anything else cannot be sent in a header, and would only fail at the first sync.
  if (token.length < TOKEN_MIN_LENGTH || token.length > TOKEN_MAX_LENGTH || !/^[\x21-\x7e]+$/.test(token)) {
    throw new ValidationError('token: paste the whole token, without spaces');
  }
  return token;
}

function validProvider(value: unknown): SourceProvider {
  if (!(SOURCE_PROVIDERS as readonly unknown[]).includes(value)) {
    throw new ValidationError(`provider must be one of: ${SOURCE_PROVIDERS.join(', ')}`);
  }
  return value as SourceProvider;
}

/** Encrypts a token, or a 400 saying CREDENTIALS_KEY is missing (the server cannot store tokens without it). */
function sealToken(token: string) {
  try {
    return seal(token);
  } catch (error: unknown) {
    if (error instanceof CredentialsKeyError) {
      throw new ValidationError(error.message);
    }
    throw error;
  }
}

async function recordCredentialEvent(db: AppDatabase, workspaceId: string, credentialId: string, change: string, label: string, actor: Actor): Promise<void> {
  await db.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: new Date(),
    ...actorColumns(actor),
    action: AUDIT_ACTION.sourceCredentialChanged,
    subjectKind: AUDIT_SUBJECT.workspace,
    subjectId: workspaceId,
    toValue: change,
    note: `Token "${label}" (${credentialId.slice(0, 8)})`,
  });
}

export async function listCredentials(db: AppDatabase, workspaceId: string): Promise<CredentialView[]> {
  const rows = await db.select().from(sourceCredentials).where(eq(sourceCredentials.workspaceId, workspaceId)).orderBy(asc(sourceCredentials.createdAt));
  const uses = await db.select({credentialId: appRepositories.credentialId, n: count()}).from(appRepositories).where(eq(appRepositories.workspaceId, workspaceId)).groupBy(appRepositories.credentialId);
  const usesOf = new Map(uses.map((row) => [row.credentialId, row.n]));
  return rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    label: row.label,
    hint: row.secretHint,
    isRevoked: row.revokedAt !== null,
    repositories: usesOf.get(row.id) ?? 0,
    organization: row.organization,
    project: row.project,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

/**
 * [84] Where a token finds applications: a GitHub organisation, or an Azure DevOps organization and project. Both left
 * out (or blank): the token only links repositories, as before. [113] Also checks the organisation an Admin names to
 * list the repositories of a token that names none.
 */
export function validScope(provider: SourceProvider, input: {organization?: unknown; project?: unknown}): {organization: string | null; project: string | null} {
  const blank = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
  if (blank(input.organization) && blank(input.project)) {
    return {organization: null, project: null};
  }
  const organization = validText(input.organization, 'organization');
  if (provider === SOURCE_PROVIDER.github) {
    if (!blank(input.project) || !isOrganizationName(organization)) {
      throw new ValidationError('organization: a GitHub organisation name, such as octo-org (no project)');
    }
    return {organization, project: null};
  }
  const project = validText(input.project, 'project');
  if (!isAzureProjectName(organization, project)) {
    throw new ValidationError('organization and project: an Azure DevOps organization and project, such as contoso / Portal');
  }
  return {organization, project};
}

/** Stores a token, encrypted; only its last four characters are ever shown again. [83] Refused past the free plan's connected sources. */
export async function addCredential(
  db: AppDatabase,
  workspaceId: string,
  input: {provider?: unknown; label?: unknown; token?: unknown; organization?: unknown; project?: unknown},
  actor: Actor,
): Promise<CredentialView> {
  const provider = validProvider(input.provider ?? SOURCE_PROVIDER.github);
  const label = validText(input.label, 'label');
  const scope = validScope(provider, input);
  const token = validToken(input.token);
  const sealed = sealToken(token);
  const id = newId();
  await db.transaction(async (tx) => {
    await assertRoomForSource(tx, workspaceId);
    await tx.insert(sourceCredentials).values({id, workspaceId, provider, label, ...scope, secretCiphertext: sealed.ciphertext, secretIv: sealed.iv, secretTag: sealed.tag, secretHint: token.slice(-HINT_LENGTH)});
    await recordCredentialEvent(tx, workspaceId, id, 'added', label, actor);
  });
  return (await listCredentials(db, workspaceId)).find((credential) => credential.id === id)!;
}

/** The workspace's token with this id (revoked or not), or a 404: another workspace's id reads as unknown. */
export async function findCredential(db: AppDatabase, workspaceId: string, id: string) {
  const [row] = isUuid(id) ? await db.select().from(sourceCredentials).where(and(eq(sourceCredentials.workspaceId, workspaceId), eq(sourceCredentials.id, id))) : [];
  if (!row) {
    throw new NotFoundError('Token not found');
  }
  return row;
}

/** Replaces a token's secret (the repositories that use it keep using it). Refused once revoked. */
export async function rotateCredential(db: AppDatabase, workspaceId: string, id: string, input: {token?: unknown}, actor: Actor): Promise<CredentialView> {
  const row = await findCredential(db, workspaceId, id);
  if (row.revokedAt) {
    throw new ValidationError('A revoked token cannot be rotated: add a new one');
  }
  const token = validToken(input.token);
  const sealed = sealToken(token);
  await db.transaction(async (tx) => {
    await tx.update(sourceCredentials).set({secretCiphertext: sealed.ciphertext, secretIv: sealed.iv, secretTag: sealed.tag, secretHint: token.slice(-HINT_LENGTH)}).where(eq(sourceCredentials.id, id));
    await recordCredentialEvent(tx, workspaceId, id, 'rotated', row.label, actor);
  });
  return (await listCredentials(db, workspaceId)).find((credential) => credential.id === id)!;
}

/** Revokes a token for good: its secret is wiped, and repositories that used it stop syncing until linked to another. */
export async function revokeCredential(db: AppDatabase, workspaceId: string, id: string, actor: Actor): Promise<CredentialView> {
  const row = await findCredential(db, workspaceId, id);
  if (!row.revokedAt) {
    await db.transaction(async (tx) => {
      await tx.update(sourceCredentials).set({revokedAt: new Date(), secretCiphertext: '', secretIv: '', secretTag: ''}).where(eq(sourceCredentials.id, id));
      await recordCredentialEvent(tx, workspaceId, id, 'revoked', row.label, actor);
    });
  }
  return (await listCredentials(db, workspaceId)).find((credential) => credential.id === id)!;
}

/** 404 unless the application is in this workspace (archived or not), so nothing answers for another workspace's id. */
async function assertAppInWorkspace(db: AppDatabase, workspaceId: string, appId: string): Promise<void> {
  const [app] = isUuid(appId) ? await db.select({id: apps.id}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId))) : [];
  if (!app) {
    throw new NotFoundError('App not found');
  }
}

export async function getRepository(db: AppDatabase, workspaceId: string, appId: string): Promise<RepositoryView | null> {
  await assertAppInWorkspace(db, workspaceId, appId);
  const [row] = await db.select().from(appRepositories).where(and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.appId, appId)));
  return row ? toView(row) : null;
}

function toView(row: typeof appRepositories.$inferSelect): RepositoryView {
  return {
    appId: row.appId,
    provider: row.provider,
    owner: row.owner,
    project: row.project,
    name: row.name,
    credentialId: row.credentialId,
    defaultBranch: row.defaultBranch,
    lastPushAt: row.lastPushAt,
    isArchived: row.isArchived,
    manifestFile: row.manifestFile as ManifestFile | null,
    syncedAt: row.syncedAt,
    syncError: row.syncError,
  };
}

/**
 * Links (or relinks) an active application to a repository with a token of the same code host that is not revoked.
 * GitHub takes an owner and a name; Azure DevOps an organization (owner), a project and a name.
 */
export async function linkRepository(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  input: {provider?: unknown; owner?: unknown; project?: unknown; name?: unknown; credentialId?: unknown},
): Promise<RepositoryView> {
  const provider = validProvider(input.provider ?? SOURCE_PROVIDER.github);
  const owner = validText(input.owner, 'owner');
  const name = validText(input.name, 'name');
  const isAzure = provider === SOURCE_PROVIDER.azureDevOps;
  const project = isAzure ? validText(input.project, 'project') : null;
  if (isAzure ? !isAzureRepositoryName(owner, project!, name) : !isRepositoryName(owner, name)) {
    throw new ValidationError(isAzure ? 'organization, project and name: an Azure DevOps repository, such as contoso / Portal / portal-web' : 'owner and name: a GitHub account and repository, such as octo-org/portal');
  }
  const credential = await findCredential(db, workspaceId, typeof input.credentialId === 'string' ? input.credentialId : '');
  if (credential.revokedAt) {
    throw new ValidationError('That token is revoked: choose another');
  }
  if (credential.provider !== provider) {
    throw new ValidationError(`That token is for ${credential.provider}, not ${provider}: choose a token of the same code host`);
  }
  const [app] = isUuid(appId) ? await db.select({id: apps.id}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId), isNull(apps.archivedAt))) : [];
  if (!app) {
    throw new NotFoundError('App not found');
  }
  const values = {provider, owner, project, name, credentialId: credential.id, defaultBranch: null, lastPushAt: null, isArchived: null, manifestFile: null, syncedAt: null, syncError: null};
  await db
    .insert(appRepositories)
    .values({id: newId(), workspaceId, appId, ...values})
    .onConflictDoUpdate({target: [appRepositories.workspaceId, appRepositories.appId], set: values});
  return (await getRepository(db, workspaceId, appId))!;
}

/** The read for the repository's code host: the same result, so one import path follows (spec: no second import path). */
function readLinked(repo: {provider: SourceProvider; owner: string; project: string | null; name: string}, token: string, send: typeof fetch): Promise<RepositoryRead> {
  return repo.provider === SOURCE_PROVIDER.azureDevOps ? readAzureRepository(repo.owner, repo.project ?? '', repo.name, token, send) : readRepository(repo.owner, repo.name, token, send);
}

/** [143] Names the code host could have (also keeps them from steering its URL); anything else is never tried. */
const isLinkableName = (code: CodeLinkRepository) =>
  code.provider === SOURCE_PROVIDER.azureDevOps ? isAzureRepositoryName(code.owner, code.project ?? '', code.name) : isRepositoryName(code.owner, code.name);

type CodeLinkToken = {id: string; provider: SourceProvider; organization: string | null; secretCiphertext: string; secretIv: string; secretTag: string};

/** [143] A stored token's secret, or null when it cannot be opened: no key, or sealed with a key that has changed since. */
function openedSecret(token: CodeLinkToken): string | null {
  try {
    return open({ciphertext: token.secretCiphertext, iv: token.secretIv, tag: token.secretTag});
  } catch {
    return null;
  }
}

/**
 * [143] The first connected token that can read the repository: those of its code host whose organisation is its owner
 * first, then the others, at most CODE_LINK_MAX_TOKENS. A token that cannot read it (refused, not found, write scopes,
 * one that cannot be opened) is passed over. The deadline stops the search: on the Code link's first call it throws
 * DeadlinePassedError (no call was sent, so it was not tried); on a later one it ends with null, as it was tried.
 */
async function readableToken(tokens: CodeLinkToken[], code: CodeLinkRepository, send: typeof fetch): Promise<CodeLinkToken | null> {
  const isOwners = (token: CodeLinkToken) => token.organization?.toLowerCase() === code.owner.toLowerCase();
  const ofHost = tokens.filter((token) => token.provider === code.provider);
  let calls = 0;
  const counted: typeof fetch = (input, init) => {
    calls += 1;
    return send(input, init);
  };
  for (const token of [...ofHost.filter(isOwners), ...ofHost.filter((token) => !isOwners(token))].slice(0, CODE_LINK_MAX_TOKENS)) {
    const secret = openedSecret(token);
    if (secret === null) {
      continue;
    }
    try {
      await readLinked(code, secret, counted);
      return token;
    } catch (error: unknown) {
      if (error instanceof DeadlinePassedError && calls > 1) {
        return null;
      }
      if (!(error instanceof SourceReadError)) {
        throw error;
      }
    }
  }
  return null;
}

/**
 * [143] Links each active application whose Code link names a GitHub or Azure DevOps repository to that repository, with
 * a connected token that can read it, unless it is linked to it already with a token not revoked: on the daily read, on
 * Check now and after applications are saved (`appIds`: those only, tried at once). The Code link wins over an older,
 * different link once a token can read it; until then the old link stays. An application with no Code link keeps any
 * link it has. An attempt is recorded once a call for it was sent, and the application tried longest ago goes first
 * (never tried first); one the deadline stopped before its first call keeps its place. The daily read tries a Code link
 * tried before again only after CODE_LINK_RETRY_DAYS, or once a token was connected since. A Code link no token could
 * be tried on (another host, a name that could steer the URL) counts as tried, with no call. A link is made only while
 * the Code link still names the repository and is not linked meanwhile. Each link is in the application's history, by
 * the System. It never fails what follows it (the reads, Check now, Azure and Entra ID): any error but the deadline is
 * logged by name and code only. Returns how many Code links never tried the deadline left: one tried before has had its
 * turn and does not count.
 */
export async function linkFromCodeLinks(db: AppDatabase, workspaceId: string, send: typeof fetch = fetch, appIds?: string[]): Promise<number> {
  let toLink: CodeLinkCandidate[] = [];
  let tried = 0;
  try {
    toLink = await appsToLink(db, workspaceId, appIds);
    const tokens = toLink.length > 0 ? await linkTokens(db, workspaceId) : [];
    for (const {appId, code} of toLink) {
      const token = code ? await readableToken(tokens, code, send) : null;
      await db
        .update(apps)
        // Not an edit of the application: its updated_at stays.
        .set({codeLinkLastAttemptAt: new Date(), updatedAt: sql`${apps.updatedAt}`})
        .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)));
      if (code && token) {
        await linkUnlessChanged(db, workspaceId, appId, code, token.id);
      }
      tried += 1;
    }
  } catch (error: unknown) {
    if (error instanceof DeadlinePassedError) {
      return toLink.slice(tried).filter((candidate) => candidate.isNeverTried).length;
    }
    console.error('Linking Code links failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
  return 0;
}

/** [143] An application whose Code link may be linked: the repository it names (null when no token can be tried on it), and whether it was ever tried. */
type CodeLinkCandidate = {appId: string; code: CodeLinkRepository | null; isNeverTried: boolean};

/**
 * [143] The active applications with a Code link that are not linked to its repository with a token not revoked, the one
 * tried longest ago first: `appIds`, or on the daily read (none given) those never tried, tried CODE_LINK_RETRY_DAYS ago
 * or more, or tried before the newest token not revoked was connected.
 */
async function appsToLink(db: AppDatabase, workspaceId: string, appIds: string[] | undefined): Promise<CodeLinkCandidate[]> {
  const ids = appIds?.filter(isUuid);
  if (ids?.length === 0) {
    return [];
  }
  const rows = await db
    .select({appId: apps.id, codeUrl: apps.repositoryUrl, lastAttemptAt: apps.codeLinkLastAttemptAt, linked: appRepositories, revokedAt: sourceCredentials.revokedAt})
    .from(apps)
    .leftJoin(appRepositories, and(eq(appRepositories.workspaceId, apps.workspaceId), eq(appRepositories.appId, apps.id)))
    .leftJoin(sourceCredentials, and(eq(sourceCredentials.workspaceId, apps.workspaceId), eq(sourceCredentials.id, appRepositories.credentialId)))
    .where(and(eq(apps.workspaceId, workspaceId), isNull(apps.archivedAt), isNotNull(apps.repositoryUrl), ids ? inArray(apps.id, ids) : isDueForRetry(workspaceId)))
    .orderBy(sql`${apps.codeLinkLastAttemptAt} asc nulls first`, asc(apps.createdAt), asc(apps.id));
  return rows.flatMap(({appId, codeUrl, lastAttemptAt, linked, revokedAt}) => {
    const code = codeLinkRepository(codeUrl);
    const isLinked = linked !== null && revokedAt === null && code !== null && isCodeLinkRepository(code, linked);
    return isLinked ? [] : [{appId, code: code && isLinkableName(code) ? code : null, isNeverTried: lastAttemptAt === null}];
  });
}

/** [143] On the daily read: a Code link never tried, tried CODE_LINK_RETRY_DAYS ago or more, or tried before a token was connected. */
function isDueForRetry(workspaceId: string): SQL | undefined {
  const newestToken = sql`(select max(${sourceCredentials.createdAt}) from ${sourceCredentials} where ${sourceCredentials.workspaceId} = ${workspaceId} and ${sourceCredentials.revokedAt} is null)`;
  return or(isNull(apps.codeLinkLastAttemptAt), lt(apps.codeLinkLastAttemptAt, new Date(Date.now() - CODE_LINK_RETRY_DAYS * MS_PER_DAY)), lte(apps.codeLinkLastAttemptAt, newestToken));
}

/** [143] The workspace's tokens not revoked, oldest first. */
function linkTokens(db: AppDatabase, workspaceId: string): Promise<CodeLinkToken[]> {
  return db
    .select({id: sourceCredentials.id, provider: sourceCredentials.provider, organization: sourceCredentials.organization, secretCiphertext: sourceCredentials.secretCiphertext, secretIv: sourceCredentials.secretIv, secretTag: sourceCredentials.secretTag})
    .from(sourceCredentials)
    .where(and(eq(sourceCredentials.workspaceId, workspaceId), isNull(sourceCredentials.revokedAt)))
    .orderBy(asc(sourceCredentials.createdAt), asc(sourceCredentials.id));
}

/**
 * [143] Links the application to the repository its Code link named when the read began, under the application's lock,
 * unless the Code link changed or was taken out while the code host was read (then it names another repository, or
 * none), or another link (Check now, a save's follow-up) linked it to that repository meanwhile with a token not revoked:
 * that link and what it read stay. Archived, or the token revoked, meanwhile: nothing is linked either, and the next read
 * tries again. History says what the link replaced: the same repository, whose token was revoked, or another one.
 */
async function linkUnlessChanged(db: AppDatabase, workspaceId: string, appId: string, code: CodeLinkRepository, credentialId: string): Promise<void> {
  const host = SYNC_SOURCE_LABEL[SYNC_SOURCE_OF_PROVIDER[code.provider]];
  try {
    await db.transaction(async (tx) => {
      // In the order a read locks them (the link, then the application), so a read and a link never wait on each other.
      const [current] = await tx.select().from(appRepositories).where(and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.appId, appId))).for('update');
      await lockActiveApp(tx, workspaceId, appId);
      const [app] = await tx.select({codeUrl: apps.repositoryUrl}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)));
      const named = codeLinkRepository(app?.codeUrl ?? null);
      if (!named || !isCodeLinkRepository(named, code)) {
        return;
      }
      let note = current ? `${host}, in place of the repository linked before` : host;
      if (current && isCodeLinkRepository(code, current)) {
        const [token] = await tx.select({revokedAt: sourceCredentials.revokedAt}).from(sourceCredentials).where(and(eq(sourceCredentials.workspaceId, workspaceId), eq(sourceCredentials.id, current.credentialId)));
        if (token?.revokedAt === null) {
          return;
        }
        note = `${host}, linked again with another token`;
      }
      await linkRepository(tx, workspaceId, appId, {provider: code.provider, owner: code.owner, project: code.project, name: code.name, credentialId});
      await recordAppEvent(tx, workspaceId, appId, {action: AUDIT_ACTION.repositoryLinked, actor: SYSTEM_ACTOR, fromValue: null, toValue: code.provider, note});
    });
  } catch (error: unknown) {
    if (!(error instanceof NotFoundError || error instanceof ValidationError)) {
      throw error;
    }
  }
}

/** [143] An application's Code link as stored, read before a save so the save can tell whether it changed; null for none. */
export async function codeLinkOf(db: AppDatabase, workspaceId: string, appId: string): Promise<string | null> {
  const [app] = isUuid(appId) ? await db.select({codeUrl: apps.repositoryUrl}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId))) : [];
  return app?.codeUrl ?? null;
}

/**
 * [143] After an application is saved: links its Code link's repository when a connected token can read it, for at most
 * CODE_LINK_ON_SAVE_DEADLINE_MS. Only when the save can change something: the Code link is not `codeLinkBefore` (what it
 * was before the save; null for a new application), or no repository is linked yet. The routes start it without waiting,
 * so a save answers as fast as before; it never fails, and an error is logged by name only.
 */
export async function linkCodeLinkAfterSave(db: AppDatabase, workspaceId: string, appId: string, codeLinkBefore: string | null, send: typeof fetch = fetch): Promise<void> {
  try {
    const [app] = await db
      .select({codeUrl: apps.repositoryUrl, linkedAppId: appRepositories.appId})
      .from(apps)
      .leftJoin(appRepositories, and(eq(appRepositories.workspaceId, apps.workspaceId), eq(appRepositories.appId, apps.id)))
      .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)));
    if (!app?.codeUrl || (app.linkedAppId !== null && app.codeUrl === codeLinkBefore)) {
      return;
    }
    await linkSavedCodeLinks(db, workspaceId, [appId], send);
  } catch (error: unknown) {
    console.error('Code link follow-up failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
}

/**
 * [143] After applications are saved (by hand, or by a CSV import): links those of their Code links a connected token can
 * read, all within one CODE_LINK_ON_SAVE_DEADLINE_MS. The routes start it without waiting; any it does not reach, the
 * daily read links. It never fails.
 */
export async function linkSavedCodeLinks(db: AppDatabase, workspaceId: string, appIds: string[], send: typeof fetch = fetch): Promise<void> {
  await linkFromCodeLinks(db, workspaceId, sendBefore(new Date(Date.now() + CODE_LINK_ON_SAVE_DEADLINE_MS), send), appIds);
}

/** Unlinks the repository; the dependencies it brought stay until the next import or edit. */
export async function unlinkRepository(db: AppDatabase, workspaceId: string, appId: string): Promise<void> {
  await assertAppInWorkspace(db, workspaceId, appId);
  await db.delete(appRepositories).where(and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.appId, appId)));
}

/** Reads the linked repository now: metadata, then the manifest's dependencies (imported as from the import API). */
export async function syncRepository(db: AppDatabase, workspaceId: string, appId: string, send: typeof fetch = fetch, now = new Date()): Promise<SyncResult> {
  const {isOk, manifestFile, error} = await syncRepositoryReporting(db, workspaceId, appId, send, now);
  return {appId, isOk, manifestFile, error};
}

/** [131] The same read, answering what it did (`SyncReport`). */
export async function syncRepositoryReporting(db: AppDatabase, workspaceId: string, appId: string, send: typeof fetch = fetch, now = new Date()): Promise<SyncReport> {
  const [row] = isUuid(appId)
    ? await db
        .select({repo: appRepositories, credential: sourceCredentials})
        .from(appRepositories)
        .innerJoin(sourceCredentials, and(eq(sourceCredentials.id, appRepositories.credentialId), eq(sourceCredentials.workspaceId, appRepositories.workspaceId)))
        .where(and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.appId, appId)))
    : [];
  if (!row) {
    throw new NotFoundError('No repository is linked to this app');
  }
  const fail = async (message: string): Promise<SyncReport> => {
    await db.update(appRepositories).set({syncError: message.slice(0, DELIVERY_ERROR_MAX_LENGTH)}).where(eq(appRepositories.id, row.repo.id));
    return {appId, isOk: false, manifestFile: null, error: message, repository: toView(row.repo), ...NOTHING_APPLIED};
  };
  if (row.credential.revokedAt) {
    return fail("The token for this repository was revoked: connect a token that can read the Code link's repository, and the next read links it");
  }
  const [app] = await db.select({archivedAt: apps.archivedAt}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)));
  if (!app || app.archivedAt) {
    // An archived application is not read from GitHub, even on demand (the daily job skips it too).
    return fail('The application is archived: unarchive it to read its repository again');
  }
  try {
    const token = open({ciphertext: row.credential.secretCiphertext, iv: row.credential.secretIv, tag: row.credential.secretTag});
    const read = await readLinked(row.repo, token, send);
    const message = read.manifest ? null : read.isArchived ? ARCHIVED_REPOSITORY : NO_MANIFEST;
    // The link may have changed while the code host was being read: then this read belongs to nothing, and nothing is written.
    let applied: Pick<SyncReport, 'packages' | 'changes' | 'notApplied' | 'isDeploysTruth'> = NOTHING_APPLIED;
    const isStillLinked = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(appRepositories).where(eq(appRepositories.id, row.repo.id)).for('update');
      const isSame =
        current !== undefined &&
        current.provider === row.repo.provider &&
        current.owner === row.repo.owner &&
        current.project === row.repo.project &&
        current.name === row.repo.name &&
        current.credentialId === row.repo.credentialId;
      if (!isSame) {
        return false;
      }
      if (read.manifest) {
        // [85] What the re-read changed is recorded as facts, compared with what the app had. While production deploys
        // report what runs, the re-read only adds packages the app lacks: it never changes a version or removes one.
        // [131] Worked out under the app's lock first, so it is what the import applies, whatever else writes meanwhile.
        await lockActiveApp(tx, workspaceId, appId);
        const packages = parsePackageFile(read.manifest.text);
        const isNewPackagesOnly = await hasRecentProductionDeploy(tx, workspaceId, appId, now);
        // Only another version is a difference to show: a package the file lacks may be another deploy component's.
        applied = {
          packages,
          changes: await comparePackages(tx, workspaceId, appId, packages, {isNewPackagesOnly}),
          notApplied: isNewPackagesOnly ? (await comparePackages(tx, workspaceId, appId, packages)).filter((change) => change.kind === CHANGE_KIND.packageChanged) : [],
          isDeploysTruth: isNewPackagesOnly,
        };
        await importDependencies(tx, workspaceId, appId, read.manifest.text, {
          isNewPackagesOnly,
          otherLockfiles: read.manifest.otherLockfiles,
          changeSource: {source: SYNC_SOURCE_OF_PROVIDER[row.repo.provider], occurredAt: now},
        });
      }
      await tx
        .update(appRepositories)
        .set({
          defaultBranch: read.defaultBranch,
          ...(read.pushedAt === undefined ? {} : {lastPushAt: read.pushedAt ? new Date(read.pushedAt) : null}),
          isArchived: read.isArchived,
          ...(read.manifest ? {manifestFile: read.manifest.file, syncedAt: now} : {}),
          syncError: message,
        })
        .where(eq(appRepositories.id, row.repo.id));
      return true;
    });
    if (!isStillLinked) {
      return {appId, isOk: false, manifestFile: null, error: LINK_CHANGED, repository: toView(row.repo), ...NOTHING_APPLIED, isLinkChanged: true};
    }
    return {appId, isOk: true, manifestFile: read.manifest?.file ?? null, error: message, repository: toView(row.repo), ...applied, branch: read.defaultBranch, isLinkChanged: false};
  } catch (error: unknown) {
    // [110] Stopped by the daily job call's deadline: nothing is written, and the caller counts it as not read.
    if (error instanceof DeadlinePassedError) {
      throw error;
    }
    if (error instanceof SourceReadError || error instanceof ValidationError) {
      return fail(error.message);
    }
    // Anything else (the key, the database): only its name and database code, so nothing secret can reach the log or the row.
    const name = error instanceof Error ? error.name : 'Error';
    const code = errorCode(error);
    console.error('repository sync failed', {appId, name, code});
    return fail(`The sync failed (${code ? `database error ${code}` : name})`);
  }
}

/**
 * [110] When a repository was last read, null when never: its row is written on every read, so once it has a result (a
 * sync time or an error) its updated_at is its last read.
 */
const repositoryLastRead = sql`case when ${appRepositories.syncedAt} is null and ${appRepositories.syncError} is null then null else ${appRepositories.updatedAt} end`;

/**
 * [110] The order the daily job's sources sync takes the workspaces in: least recently read source first, over the
 * repositories of active apps, the Azure connection and a connected Entra ID, and [143] each active app with a Code
 * link never tried and no linked repository, as never read (first). A Code link tried before does not count: no token
 * may ever read it, and it is tried again in its turn. A workspace with none has nothing to do in this call, so it goes
 * last.
 */
export function listWorkspaceIdsBySourceStaleness(db: AppDatabase): Promise<string[]> {
  return listWorkspaceIdsStalestFirst(
    db,
    sql`select ${appRepositories.workspaceId} as workspace_id, ${repositoryLastRead} as done_at
        from ${appRepositories} join ${apps} on ${apps.id} = ${appRepositories.appId} and ${apps.archivedAt} is null
        union all
        select ${azureConnections.workspaceId}, ${azureConnections.lastAttemptAt} from ${azureConnections}
        union all
        select ${entraConnections.workspaceId}, ${entraConnections.lastAttemptAt} from ${entraConnections} where ${entraConnections.disconnectedAt} is null
        union all
        select ${apps.workspaceId}, ${apps.codeLinkLastAttemptAt}
        from ${apps} left join ${appRepositories} on ${appRepositories.appId} = ${apps.id}
        where ${apps.archivedAt} is null and ${apps.repositoryUrl} is not null and ${appRepositories.id} is null and ${apps.codeLinkLastAttemptAt} is null`,
    {isEmptyFirst: false},
  );
}

/**
 * The daily job: [143] first links each Code link a connected token can read, for at most DAILY_JOB_CODE_LINK_SHARE_MS
 * (so Code links no token can read never use a call other workspaces need, and a workspace the call reaches always tries
 * its Code links never tried); then syncs every linked repository of an active application, those just linked included,
 * one after another. [110] With a `send` bound to the call's deadline (`sendBefore`), a repository whose read it stopped
 * keeps what it had and counts as not read, as does each Code link never tried that it left. Never read first, then
 * least recently read, so a call the deadline cut short continues where it stopped.
 */
export async function syncAllRepositories(db: AppDatabase, workspaceId: string, send: typeof fetch = fetch): Promise<{synced: number; failed: number; notRead: number}> {
  const codeLinksLeft = await linkFromCodeLinks(db, workspaceId, sendBefore(new Date(Date.now() + DAILY_JOB_CODE_LINK_SHARE_MS), send));
  const linked = await db
    .select({appId: appRepositories.appId})
    .from(appRepositories)
    .innerJoin(apps, and(eq(apps.id, appRepositories.appId), eq(apps.workspaceId, appRepositories.workspaceId)))
    .where(and(eq(appRepositories.workspaceId, workspaceId), isNull(apps.archivedAt)))
    .orderBy(sql`${repositoryLastRead} asc nulls first`, asc(appRepositories.createdAt), asc(appRepositories.id));
  const result = {synced: 0, failed: 0, notRead: codeLinksLeft};
  for (const {appId} of linked) {
    const outcome = await unlessOutOfTime(() => syncRepository(db, workspaceId, appId, send));
    if (outcome === SOURCE_NOT_READ) {
      result.notRead += 1;
    } else {
      result[outcome.isOk ? 'synced' : 'failed'] += 1;
    }
  }
  return result;
}
