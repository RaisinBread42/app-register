import {and, asc, count, eq, inArray, isNotNull, isNull, sql} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CHANGE_KIND,
  CODE_LINK_MAX_TOKENS,
  CODE_LINK_ON_CONNECT_DEADLINE_MS,
  CODE_LINK_ON_SAVE_DEADLINE_MS,
  DELIVERY_ERROR_MAX_LENGTH,
  DEPLOY_COMPONENT_DEFAULT,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  DEPLOY_REPORT_MAX_PACKAGES,
  GITHUB_DEPLOY_READ,
  GITHUB_DEPLOYMENT_BUILD_PREFIX,
  MANIFEST_FILE,
  PACKAGE_ECOSYSTEM,
  SOURCE_NAME_MAX_LENGTH,
  SOURCE_NOT_READ,
  SOURCE_PROVIDER,
  SOURCE_PROVIDERS,
  SYNC_SOURCE_LABEL,
  SYNC_SOURCE_OF_PROVIDER,
  type GithubDeployRead,
  type ManifestFile,
  type SourceProvider,
} from '@/lib/constants';
import {codeLinkRepository, isCodeLinkRepository, type CodeLinkRepository} from '@/lib/code-link';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appRepositories, apps, auditEvents, azureConnections, entraConnections, sourceCredentials} from '@/lib/db/schema';
import {isAzureProjectName, isAzureRepositoryName, readAzureRepository, readAzureRepositoryMetadata} from '@/lib/azure-devops';
import {isOrganizationName, isRepositoryName, readManifestAt, readProductionDeployment, readRepository, readRepositoryMetadata} from '@/lib/github';
import {DeadlinePassedError, SourceReadError, sendBefore, unlessOutOfTime, type RepositoryRead} from '@/lib/source-read';
import {CredentialsKeyError, open, seal} from '@/lib/secret-box';
import {SYSTEM_ACTOR, actorColumns, type Actor} from './actor';
import {lockActiveApp} from './app-scope';
import {comparePackages, importDependencies, readPackages, type ImportedPackage, type PackageChange} from './dependency-import';
import {hasProductionDeployReport, hasRecentProductionDeploy, receiveDeployReport, validDeployReport} from './deploy-reports';
import {assertRoomForSource} from './plans';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {recordAppEvent} from './notice-actions';
import {isLocalVersion} from './package-versions';
import {clearRepositoryPackages, replaceRepositoryPackages, repositoryPackagesOf} from './repository-packages';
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
/** [155] What a GitHub read found of the repository's production deploys, and the deploy's date and commit when it found one. */
export type GithubDeployView = {status: GithubDeployRead; deployedAt: Date | null; commit: string | null};
/**
 * [131] What one read did, for Check now's answer: the repository as linked when it began, the branch read, the packages
 * the file lists, the packages this read changed, and while production deploys say what runs (`isDeploysTruth`: it then
 * only adds packages), the versions it found that differ and left as they were. `isLinkChanged`: the link changed while
 * the code host was being read, so nothing was written. [155] `githubDeploy`: what it found of GitHub's production
 * deploys (null on Azure DevOps, or when the read failed).
 */
export type SyncReport = SyncResult & {
  repository: RepositoryView;
  branch: string | null;
  packages: ImportedPackage[];
  changes: PackageChange[];
  notApplied: PackageChange[];
  isDeploysTruth: boolean;
  isLinkChanged: boolean;
  githubDeploy: GithubDeployView | null;
};

const NOTHING_APPLIED = {branch: null, packages: [], changes: [], notApplied: [], isDeploysTruth: false, isLinkChanged: false, githubDeploy: null};

const HINT_LENGTH = 4;
const TOKEN_MIN_LENGTH = 20;
const TOKEN_MAX_LENGTH = 400;
const NO_MANIFEST = 'No package-lock.json or package.json at the repository root: no dependencies were read';
const ARCHIVED_REPOSITORY = 'The repository is disabled: its files cannot be read, so the dependencies read before are kept';
/** [143] A revoked token's link: connecting a token links the repository the Code link names, so with no such Code link, that is what to add. */
const REVOKED_RELINK = "The token for this repository was revoked: connect a token that can read the Code link's repository, and it is linked to it";
const REVOKED_ADD_CODE_LINK = "The token for this repository was revoked: add the repository's GitHub or Azure DevOps address as the Code link in Edit details, and it is linked once a connected token can read it";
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
  // [150] Versions read from the repository linked before are not this one's.
  await clearRepositoryPackages(db, workspaceId, appId);
  return (await getRepository(db, workspaceId, appId))!;
}

/** The read for the repository's code host: the same result, so one import path follows (spec: no second import path). */
function readLinked(repo: {provider: SourceProvider; owner: string; project: string | null; name: string}, token: string, send: typeof fetch): Promise<RepositoryRead> {
  return repo.provider === SOURCE_PROVIDER.azureDevOps ? readAzureRepository(repo.owner, repo.project ?? '', repo.name, token, send) : readRepository(repo.owner, repo.name, token, send);
}

/** [143] The repository's metadata only, from its code host: whether a token can read the repository at all. */
function readLinkedMetadata(repo: CodeLinkRepository, token: string, send: typeof fetch): Promise<unknown> {
  return repo.provider === SOURCE_PROVIDER.azureDevOps ? readAzureRepositoryMetadata(repo.owner, repo.project ?? '', repo.name, token, send) : readRepositoryMetadata(repo.owner, repo.name, token, send);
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
 * first, then the others, at most CODE_LINK_MAX_TOKENS. Only the repository's metadata decides it: a token the code host
 * refuses it to (refused, not found, write scopes) or that cannot be opened is passed over; one that reads it is chosen
 * even when its package files cannot be read (too large, refused), and the read that follows the link says why (AC4).
 * The deadline stops the search (DeadlinePassedError).
 */
async function readableToken(tokens: CodeLinkToken[], code: CodeLinkRepository, send: typeof fetch): Promise<CodeLinkToken | null> {
  const isOwners = (token: CodeLinkToken) => token.organization?.toLowerCase() === code.owner.toLowerCase();
  const ofHost = tokens.filter((token) => token.provider === code.provider);
  for (const token of [...ofHost.filter(isOwners), ...ofHost.filter((token) => !isOwners(token))].slice(0, CODE_LINK_MAX_TOKENS)) {
    const secret = openedSecret(token);
    if (secret === null) {
      continue;
    }
    try {
      await readLinkedMetadata(code, secret, send);
      return token;
    } catch (error: unknown) {
      if (!(error instanceof SourceReadError)) {
        throw error;
      }
    }
  }
  return null;
}

/** [143] Which Code links to link: these applications' (Check now, a save), or every one on this code host (a token connected). */
type CodeLinkScope = {appIds: string[]} | {provider: SourceProvider};

/**
 * [143] Links each active application whose Code link names a GitHub or Azure DevOps repository to that repository, with
 * a connected token that can read it, unless it is linked to it already with a token not revoked: on Check now, after
 * applications are saved and after a token is connected. The oldest application goes first. The Code link wins over an
 * older, different link once a token can read it; until then the old link stays. An application with no Code link keeps
 * any link it has. A link is made only while the Code link still names the repository and is not linked meanwhile. Each
 * link is in the application's history, by `actor`: who saved the application or asked for Check now; the System when a
 * token was connected. It never fails what follows it (Check now's read): the deadline
 * stops it, and any other error is logged by name and code only. The daily read does not link Code links ([146]).
 */
export async function linkFromCodeLinks(db: AppDatabase, workspaceId: string, send: typeof fetch, scope: CodeLinkScope, actor: Actor): Promise<void> {
  try {
    const toLink = await appsToLink(db, workspaceId, scope);
    const tokens = toLink.length > 0 ? await linkTokens(db, workspaceId) : [];
    for (const {appId, code} of toLink) {
      const token = await readableToken(tokens, code, send);
      if (token) {
        await linkUnlessChanged(db, workspaceId, appId, code, token.id, actor);
      }
    }
  } catch (error: unknown) {
    if (!(error instanceof DeadlinePassedError)) {
      console.error('Linking Code links failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
    }
  }
}

/**
 * [143] The active applications in scope whose Code link names a repository a token can be tried on (its code host, a
 * name that cannot steer its URL) and that are not linked to it with a token not revoked, the oldest first.
 */
async function appsToLink(db: AppDatabase, workspaceId: string, scope: CodeLinkScope): Promise<{appId: string; code: CodeLinkRepository}[]> {
  const ids = 'appIds' in scope ? scope.appIds.filter(isUuid) : undefined;
  if (ids?.length === 0) {
    return [];
  }
  const rows = await db
    .select({appId: apps.id, codeUrl: apps.repositoryUrl, linked: appRepositories, revokedAt: sourceCredentials.revokedAt})
    .from(apps)
    .leftJoin(appRepositories, and(eq(appRepositories.workspaceId, apps.workspaceId), eq(appRepositories.appId, apps.id)))
    .leftJoin(sourceCredentials, and(eq(sourceCredentials.workspaceId, apps.workspaceId), eq(sourceCredentials.id, appRepositories.credentialId)))
    .where(and(eq(apps.workspaceId, workspaceId), isNull(apps.archivedAt), isNotNull(apps.repositoryUrl), ids ? inArray(apps.id, ids) : undefined))
    .orderBy(asc(apps.createdAt), asc(apps.id));
  return rows.flatMap(({appId, codeUrl, linked, revokedAt}) => {
    const code = codeLinkRepository(codeUrl);
    if (!code || !isLinkableName(code) || ('provider' in scope && code.provider !== scope.provider)) {
      return [];
    }
    const isLinked = linked !== null && revokedAt === null && isCodeLinkRepository(code, linked);
    return isLinked ? [] : [{appId, code}];
  });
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
 * that link and what it read stay. Archived, or the token revoked, meanwhile: nothing is linked either, and Check now
 * tries again. History says what the link replaced: the same repository, whose token was revoked, or another one.
 */
async function linkUnlessChanged(db: AppDatabase, workspaceId: string, appId: string, code: CodeLinkRepository, credentialId: string, actor: Actor): Promise<void> {
  const host = SYNC_SOURCE_LABEL[SYNC_SOURCE_OF_PROVIDER[code.provider]];
  try {
    await db.transaction(async (tx) => {
      const ofApp = and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.appId, appId));
      // In the order a read locks them (the link, then the application), so a read and a link never wait on each other.
      await tx.select({id: appRepositories.id}).from(appRepositories).where(ofApp).for('update');
      await lockActiveApp(tx, workspaceId, appId);
      // Read again under the application's lock: a link another linker (Check now, a save) made while this one waited is seen and kept.
      const [current] = await tx.select().from(appRepositories).where(ofApp);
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
      await recordAppEvent(tx, workspaceId, appId, {action: AUDIT_ACTION.repositoryLinked, actor, fromValue: null, toValue: code.provider, note});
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
export async function linkCodeLinkAfterSave(db: AppDatabase, workspaceId: string, appId: string, codeLinkBefore: string | null, actor: Actor, send: typeof fetch = fetch): Promise<void> {
  try {
    const [app] = await db
      .select({codeUrl: apps.repositoryUrl, linkedAppId: appRepositories.appId})
      .from(apps)
      .leftJoin(appRepositories, and(eq(appRepositories.workspaceId, apps.workspaceId), eq(appRepositories.appId, apps.id)))
      .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)));
    if (!app?.codeUrl || (app.linkedAppId !== null && app.codeUrl === codeLinkBefore)) {
      return;
    }
    await linkSavedCodeLinks(db, workspaceId, [appId], actor, send);
  } catch (error: unknown) {
    console.error('Code link follow-up failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
}

/**
 * [143] After applications are saved (by hand, or by a CSV import): links those of their Code links a connected token can
 * read, all within one CODE_LINK_ON_SAVE_DEADLINE_MS. The routes start it without waiting; any it does not reach, Check
 * now links. It never fails.
 */
export async function linkSavedCodeLinks(db: AppDatabase, workspaceId: string, appIds: string[], actor: Actor, send: typeof fetch = fetch): Promise<void> {
  await linkFromCodeLinks(db, workspaceId, sendBefore(new Date(Date.now() + CODE_LINK_ON_SAVE_DEADLINE_MS), send), {appIds}, actor);
}

/**
 * [143] After a token is connected (added, or its secret replaced): links every active Code link of the workspace on its
 * code host that is not linked yet, the oldest application first, all within CODE_LINK_ON_CONNECT_DEADLINE_MS. The routes
 * start it without waiting; any it does not reach, Check now links. It never fails.
 */
export async function linkCodeLinksOnHost(db: AppDatabase, workspaceId: string, provider: SourceProvider, send: typeof fetch = fetch): Promise<void> {
  await linkFromCodeLinks(db, workspaceId, sendBefore(new Date(Date.now() + CODE_LINK_ON_CONNECT_DEADLINE_MS), send), {provider}, SYSTEM_ACTOR);
}

/** Unlinks the repository; the dependencies it brought stay until the next import or edit. */
export async function unlinkRepository(db: AppDatabase, workspaceId: string, appId: string): Promise<void> {
  await assertAppInWorkspace(db, workspaceId, appId);
  await db.delete(appRepositories).where(and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.appId, appId)));
  await clearRepositoryPackages(db, workspaceId, appId);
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
  const [app] = await db.select({archivedAt: apps.archivedAt, codeUrl: apps.repositoryUrl}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)));
  if (row.credential.revokedAt) {
    // Connecting a token links only the repository a Code link names: with none, the Code link is what to add.
    return fail(codeLinkRepository(app?.codeUrl ?? null) ? REVOKED_RELINK : REVOKED_ADD_CODE_LINK);
  }
  if (!app || app.archivedAt) {
    // An archived application is not read from GitHub, even on demand (the daily job skips it too).
    return fail('The application is archived: unarchive it to read its repository again');
  }
  try {
    const token = open({ciphertext: row.credential.secretCiphertext, iv: row.credential.secretIv, tag: row.credential.secretTag});
    const read = await readLinked(row.repo, token, send);
    // [155] Read now, recorded below before the read applies packages, so the read then only adds packages: the app shows what production runs.
    const githubDeploy = row.repo.provider === SOURCE_PROVIDER.github ? await readGithubDeploy(db, workspaceId, appId, row.repo, token, send) : null;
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
      if (githubDeploy?.report) {
        await receiveDeployReport(tx, workspaceId, appId, githubDeploy.report, {now});
      }
      if (read.manifest) {
        // [85] What the re-read changed is recorded as facts, compared with what the app had. While production deploys
        // report what runs, the re-read only adds packages the app lacks: it never changes a version or removes one.
        // [131] Worked out under the app's lock first, so it is what the import applies, whatever else writes meanwhile.
        await lockActiveApp(tx, workspaceId, appId);
        const file = readPackages(read.manifest.text, read.manifest.packageJson);
        const {packages} = file;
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
          packageJson: read.manifest.packageJson,
          changeSource: {source: SYNC_SOURCE_OF_PROVIDER[row.repo.provider], occurredAt: now},
        });
        // [150] What the repository has, kept apart from what production runs.
        await replaceRepositoryPackages(tx, workspaceId, appId, repositoryPackagesOf(file));
      } else if (!read.isArchived) {
        // No package file any more: the versions read before are not the repository's now.
        await clearRepositoryPackages(tx, workspaceId, appId);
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
    return {appId, isOk: true, manifestFile: read.manifest?.file ?? null, error: message, repository: toView(row.repo), ...applied, branch: read.defaultBranch, isLinkChanged: false, githubDeploy: githubDeploy?.view ?? null};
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
 * [155] Reads the repository's newest successful production deployment on GitHub and, unless it was recorded before, the
 * production deploy report to record from it, as the CI step would send it: build `github-deployment-<id>`, component
 * main, the deployment's commit and branch, and the direct and indirect runtime packages of the lockfile at that commit
 * (chosen as the repository read chooses it). No report when the token cannot read Deployments, [156] GitHub's rate
 * limit was reached, there is no successful production deployment, its commit has no lockfile, or GitHub's answer cannot
 * be used this time: the read goes on. Only calls: the caller records the report inside the read's transaction, once the
 * link is known to be unchanged. The deadline stops it (DeadlinePassedError).
 */
async function readGithubDeploy(db: AppDatabase, workspaceId: string, appId: string, repo: {owner: string; name: string}, token: string, send: typeof fetch): Promise<{view: GithubDeployView; report: unknown}> {
  try {
    const {isReadable, isRateLimited, deployment} = await readProductionDeployment(repo.owner, repo.name, token, send);
    if (isRateLimited) {
      return {view: {status: GITHUB_DEPLOY_READ.rateLimited, deployedAt: null, commit: null}, report: null};
    }
    if (!deployment) {
      return {view: {status: isReadable ? GITHUB_DEPLOY_READ.none : GITHUB_DEPLOY_READ.noAccess, deployedAt: null, commit: null}, report: null};
    }
    const found = {deployedAt: new Date(deployment.deployedAt), commit: deployment.commit};
    const buildId = `${GITHUB_DEPLOYMENT_BUILD_PREFIX}${deployment.id}`;
    if (await hasProductionDeployReport(db, workspaceId, appId, buildId)) {
      return {view: {status: GITHUB_DEPLOY_READ.read, ...found}, report: null};
    }
    const manifest = await readManifestAt(repo.owner, repo.name, deployment.commit, token, send);
    if (!manifest || manifest.file === MANIFEST_FILE.packageJson) {
      return {view: {status: GITHUB_DEPLOY_READ.noLockfile, ...found}, report: null};
    }
    const file = readPackages(manifest.text, manifest.packageJson);
    // What the CI step sends: the direct runtime packages a registry knows, and the indirect ones unless past the cap.
    const packages = file.packages.filter((item) => !item.isDev && !isLocalVersion(item.currentVersion)).map(({name, currentVersion}) => ({ecosystem: PACKAGE_ECOSYSTEM.npm, name, version: currentVersion}));
    if (packages.length === 0) {
      return {view: {status: GITHUB_DEPLOY_READ.read, ...found}, report: null};
    }
    const indirect = file.indirect !== null && file.indirect.length <= DEPLOY_REPORT_MAX_PACKAGES ? file.indirect.map((item) => ({ecosystem: PACKAGE_ECOSYSTEM.npm, ...item})) : undefined;
    const report = {buildId, environment: DEPLOY_ENVIRONMENT_PRODUCTION, component: DEPLOY_COMPONENT_DEFAULT, commit: deployment.commit, branch: deployment.branch ?? undefined, packages, indirectPackages: indirect};
    // Checked now, so a report the API would refuse never fails the repository read.
    validDeployReport(report);
    return {view: {status: GITHUB_DEPLOY_READ.read, ...found}, report};
  } catch (error: unknown) {
    if (error instanceof SourceReadError || error instanceof ValidationError) {
      return {view: {status: GITHUB_DEPLOY_READ.failed, deployedAt: null, commit: null}, report: null};
    }
    throw error;
  }
}

/**
 * [110] When a repository was last read, null when never: its row is written on every read, so once it has a result (a
 * sync time or an error) its updated_at is its last read.
 */
const repositoryLastRead = sql`case when ${appRepositories.syncedAt} is null and ${appRepositories.syncError} is null then null else ${appRepositories.updatedAt} end`;

/**
 * [110] The order the daily job's sources sync takes the workspaces in: least recently read source first, over the
 * repositories of active apps, the Azure connection and a connected Entra ID. A workspace with none has nothing to do
 * in this call, so it goes last.
 */
export function listWorkspaceIdsBySourceStaleness(db: AppDatabase): Promise<string[]> {
  return listWorkspaceIdsStalestFirst(
    db,
    sql`select ${appRepositories.workspaceId} as workspace_id, ${repositoryLastRead} as done_at
        from ${appRepositories} join ${apps} on ${apps.id} = ${appRepositories.appId} and ${apps.archivedAt} is null
        union all
        select ${azureConnections.workspaceId}, ${azureConnections.lastAttemptAt} from ${azureConnections}
        union all
        select ${entraConnections.workspaceId}, ${entraConnections.lastAttemptAt} from ${entraConnections} where ${entraConnections.disconnectedAt} is null`,
    {isEmptyFirst: false},
  );
}

/**
 * The daily job: syncs every linked repository of an active application, one after another. [110] With a `send` bound
 * to the call's deadline (`sendBefore`), a repository whose read it stopped keeps what it had and counts as not read.
 * Never read first, then least recently read, so a call the deadline cut short continues where it stopped.
 */
export async function syncAllRepositories(db: AppDatabase, workspaceId: string, send: typeof fetch = fetch): Promise<{synced: number; failed: number; notRead: number}> {
  const linked = await db
    .select({appId: appRepositories.appId})
    .from(appRepositories)
    .innerJoin(apps, and(eq(apps.id, appRepositories.appId), eq(apps.workspaceId, appRepositories.workspaceId)))
    .where(and(eq(appRepositories.workspaceId, workspaceId), isNull(apps.archivedAt)))
    .orderBy(sql`${repositoryLastRead} asc nulls first`, asc(appRepositories.createdAt), asc(appRepositories.id));
  const result = {synced: 0, failed: 0, notRead: 0};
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
