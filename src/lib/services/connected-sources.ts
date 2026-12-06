import {and, asc, count, countDistinct, eq, gt, isNotNull, isNull, max} from 'drizzle-orm';
import {
  BOUGHT_APP_KINDS,
  CODE_LINK_APPS_NAMED,
  CONNECTED_SOURCE_KIND,
  CONNECTED_SOURCE_KINDS,
  DAILY_JOB_UTC,
  MS_PER_DAY,
  NO_CODE_APP_KINDS,
  SOURCE_SYNC_STATUS,
  type ConnectedSourceKind,
  type SourceProvider,
  type SourceSyncStatus,
} from '@/lib/constants';
import {codeLinkRepository, isCodeLinkRepository} from '@/lib/code-link';
import type {AppDatabase} from '@/lib/db/client';
import {appRepositories, apps, azureConnections, azureResources, deployReports, entraApps, entraConnections, sourceCredentials, userSessions} from '@/lib/db/schema';
import {activeAppsIn} from './app-scope';
import {isReadFailure} from './source-sync';

/**
 * [88] Settings › Sources and syncing: every connected source (each code-host token, Azure, Microsoft Entra ID, deploy
 * reports and AI assistants over MCP) with how its last read went, when it last answered, when it runs next and how many
 * active applications it feeds. The counts come from real links only: repositories read, Azure resources linked, Entra ID
 * apps linked and deploy reports, by application. A read that failed, or a revoked token applications still use, is
 * failing, never fine; a source not read since it was connected or its secret replaced says so. Read-only: it reuses
 * what each connector stored and changes nothing.
 */

export type ConnectedSourceView = {
  /** A code-host token's id; the kind for the sources a workspace has one of. */
  id: string;
  kind: ConnectedSourceKind;
  /** What it is connected to: a token's label, or the tenant id of Azure or Entra ID; null for deploy reports and assistants. */
  scope: string | null;
  status: SourceSyncStatus;
  /** When it last answered: the last good read, the last deploy report, or the last assistant that connected. */
  lastSyncAt: Date | null;
  /** When the failing read was tried; null unless failing. */
  lastFailedAt: Date | null;
  /** What went wrong (failing) or what could not be read (partial), as the connector stored it; never a secret. */
  error: string | null;
  /** The daily job's next run; null for a source that sends by itself (deploy reports) or asks (assistants). */
  nextRunAt: Date | null;
  /** Active applications it feeds through real links; null for assistants, which are not linked to applications. */
  appsFed: number | null;
  /** Active applications not being updated from it while it fails. */
  appsNotUpdated: number;
  /** Assistants connected now; null for every other source. */
  connectedNow: number | null;
  /** A token's repositories of active applications; null for every other source. */
  repositories: number | null;
  /** Of those, the ones not read yet: never read, or not since the token was replaced; null for every other source. */
  repositoriesNotRead: number | null;
  /** A revoked token that active applications still use: it is fixed on each application, not with a new secret. */
  isRevoked: boolean;
  /** [143] A token's code host: active applications whose Code link there no connected token reads; null for every other source. */
  codeLinksNotRead: AppsNamed | null;
  /** [143] A token's code host: active applications with code but no Code link; null for every other source. */
  codeLinksMissing: AppsNamed | null;
};

/** [143] How many active applications, and the first CODE_LINK_APPS_NAMED of their names, by name. */
export type AppsNamed = {total: number; names: string[]};

const NOT_A_TOKEN = {repositories: null, repositoriesNotRead: null, isRevoked: false, codeLinksNotRead: null, codeLinksMissing: null};
const QUIET = {lastFailedAt: null, error: null, appsNotUpdated: 0, connectedNow: null, ...NOT_A_TOKEN};

/** The daily job's next start after `now` (DAILY_JOB_UTC, the schedule in infra/main.bicep): from the minute it starts, the next day's. */
export function nextDailyRun(now: Date): Date {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), DAILY_JOB_UTC.hour, DAILY_JOB_UTC.minute);
  return new Date(today > now.getTime() ? today : today + MS_PER_DAY);
}

export async function listConnectedSources(db: AppDatabase, workspaceId: string, now = new Date()): Promise<ConnectedSourceView[]> {
  const nextRunAt = nextDailyRun(now);
  const sources = [
    ...(await codeHostSources(db, workspaceId, nextRunAt)),
    ...(await azureSource(db, workspaceId, nextRunAt)),
    ...(await entraSource(db, workspaceId, nextRunAt)),
    await deployReportSource(db, workspaceId),
    await assistantSource(db, workspaceId, now),
  ];
  // Failing first, then in the order of CONNECTED_SOURCE_KINDS (the sort keeps tokens in the order they were added).
  const rank = (source: ConnectedSourceView) => (source.status === SOURCE_SYNC_STATUS.failing ? 0 : 1) * CONNECTED_SOURCE_KINDS.length + CONNECTED_SOURCE_KINDS.indexOf(source.kind);
  return sources.sort((a, b) => rank(a) - rank(b));
}

function latest(dates: (Date | null)[]): Date | null {
  return dates.reduce<Date | null>((last, date) => (date && (!last || date > last) ? date : last), null);
}

type Token = {id: string; provider: SourceProvider; label: string; revokedAt: Date | null; createdAt: Date; updatedAt: Date};
/** A repository of an active application: its last write is its last read (linking it again clears what was read). */
type LinkedRepository = {credentialId: string; syncedAt: Date | null; syncError: string | null; updatedAt: Date};

/** What a revoked token's row says: nothing reads its repositories until [143] a token that can read each Code link is connected, which links it. */
const REVOKED_TOKEN = 'The token was revoked: add a token that can read these repositories, and each application with a Code link is linked to it once it is connected';

/**
 * One per code-host token not revoked, and one per revoked token that active applications still use (never fail open):
 * its repositories of active applications, and how each one's last read went.
 */
async function codeHostSources(db: AppDatabase, workspaceId: string, nextRunAt: Date): Promise<ConnectedSourceView[]> {
  const tokens = await db
    .select({id: sourceCredentials.id, provider: sourceCredentials.provider, label: sourceCredentials.label, revokedAt: sourceCredentials.revokedAt, createdAt: sourceCredentials.createdAt, updatedAt: sourceCredentials.updatedAt})
    .from(sourceCredentials)
    .where(eq(sourceCredentials.workspaceId, workspaceId))
    .orderBy(asc(sourceCredentials.createdAt));
  const repositories = await db
    .select({credentialId: appRepositories.credentialId, syncedAt: appRepositories.syncedAt, syncError: appRepositories.syncError, updatedAt: appRepositories.updatedAt})
    .from(appRepositories)
    .innerJoin(apps, eq(apps.id, appRepositories.appId))
    .where(and(eq(appRepositories.workspaceId, workspaceId), activeAppsIn(workspaceId)));
  const gaps = await codeLinkGaps(db, workspaceId);
  return tokens.flatMap((token) => {
    const linked = repositories.filter((repository) => repository.credentialId === token.id);
    if (token.revokedAt) {
      return linked.length > 0 ? [revokedTokenSource(token, token.revokedAt, linked, gaps(token.provider))] : [];
    }
    return [tokenSource(token, linked, nextRunAt, gaps(token.provider))];
  });
}

type CodeLinkGaps = Pick<ConnectedSourceView, 'codeLinksNotRead' | 'codeLinksMissing'>;

const appsNamed = (names: string[]): AppsNamed => ({total: names.length, names: names.slice(0, CODE_LINK_APPS_NAMED)});

/**
 * [143] What keeps a code host's tokens from reading active applications, in one query: the applications whose Code link
 * on that host is not what they are linked to with a token not revoked (no token could read it yet), and the ones with
 * code (not bought, not infrastructure or a physical asset) that have no Code link at all.
 */
async function codeLinkGaps(db: AppDatabase, workspaceId: string): Promise<(provider: SourceProvider) => CodeLinkGaps> {
  const rows = await db
    .select({
      name: apps.name,
      kind: apps.kind,
      codeUrl: apps.repositoryUrl,
      provider: appRepositories.provider,
      owner: appRepositories.owner,
      project: appRepositories.project,
      repository: appRepositories.name,
      revokedAt: sourceCredentials.revokedAt,
    })
    .from(apps)
    .leftJoin(appRepositories, and(eq(appRepositories.workspaceId, apps.workspaceId), eq(appRepositories.appId, apps.id)))
    .leftJoin(sourceCredentials, and(eq(sourceCredentials.workspaceId, apps.workspaceId), eq(sourceCredentials.id, appRepositories.credentialId)))
    .where(activeAppsIn(workspaceId))
    .orderBy(asc(apps.name), asc(apps.id));
  const missing = rows.filter((row) => !row.codeUrl?.trim() && !BOUGHT_APP_KINDS.includes(row.kind) && !NO_CODE_APP_KINDS.includes(row.kind)).map((row) => row.name);
  return (provider) => ({
    codeLinksNotRead: appsNamed(
      rows
        .filter((row) => {
          const code = codeLinkRepository(row.codeUrl);
          const isRead = row.provider !== null && row.owner !== null && row.repository !== null && row.revokedAt === null && code !== null && isCodeLinkRepository(code, {provider: row.provider, owner: row.owner, project: row.project, name: row.repository});
          return code?.provider === provider && !isRead;
        })
        .map((row) => row.name),
    ),
    codeLinksMissing: appsNamed(missing),
  });
}

/** Whether the code host ever answered for it: its package file was read, or it answered that it has none. */
const hasBeenRead = (repository: LinkedRepository) => repository.syncedAt !== null || (repository.syncError !== null && !isReadFailure(repository.syncError));

/** When it last answered: its last read if that one answered, else its last good read (a failed read keeps that). */
const lastAnswer = (repository: LinkedRepository) => (isReadFailure(repository.syncError) ? repository.syncedAt : hasBeenRead(repository) ? repository.updatedAt : null);

/**
 * A token not revoked: failing when a read with its current secret failed; not read yet until every repository has been
 * read with it; up to date only then. A read from before its secret was replaced, failed or not, is not read yet.
 */
function tokenSource(token: Token, linked: LinkedRepository[], nextRunAt: Date, gaps: CodeLinkGaps): ConnectedSourceView {
  // Replacing the secret is the only change to a token not revoked, so a later updatedAt is when it was replaced.
  const replacedAt = token.updatedAt > token.createdAt ? token.updatedAt : null;
  const isCurrent = (repository: LinkedRepository) => replacedAt === null || repository.updatedAt > replacedAt;
  const failed = linked.filter((repository) => isCurrent(repository) && isReadFailure(repository.syncError));
  const notRead = linked.filter((repository) => !isCurrent(repository) || (repository.syncedAt === null && repository.syncError === null));
  // The newest failure says what is wrong.
  const newestFailure = failed.reduce<LinkedRepository | null>((newest, repository) => (!newest || repository.updatedAt > newest.updatedAt ? repository : newest), null);
  const status = newestFailure ? SOURCE_SYNC_STATUS.failing : notRead.length > 0 || linked.length === 0 ? SOURCE_SYNC_STATUS.notReadYet : SOURCE_SYNC_STATUS.upToDate;
  return {
    id: token.id,
    kind: token.provider,
    scope: token.label,
    status,
    lastSyncAt: latest(linked.map(lastAnswer)),
    lastFailedAt: newestFailure?.updatedAt ?? null,
    error: newestFailure?.syncError ?? null,
    nextRunAt,
    appsFed: linked.filter(hasBeenRead).length,
    appsNotUpdated: failed.length,
    connectedNow: null,
    repositories: linked.length,
    repositoriesNotRead: notRead.length,
    isRevoked: false,
    ...gaps,
  };
}

/** A revoked token that active applications still use: failing from when it was revoked, and no daily run can fix it. */
function revokedTokenSource(token: Token, revokedAt: Date, linked: LinkedRepository[], gaps: CodeLinkGaps): ConnectedSourceView {
  return {
    id: token.id,
    kind: token.provider,
    scope: token.label,
    status: SOURCE_SYNC_STATUS.failing,
    lastSyncAt: latest(linked.map(lastAnswer)),
    lastFailedAt: revokedAt,
    error: REVOKED_TOKEN,
    nextRunAt: null,
    appsFed: linked.filter(hasBeenRead).length,
    appsNotUpdated: linked.length,
    connectedNow: null,
    repositories: linked.length,
    repositoriesNotRead: linked.length,
    isRevoked: true,
    ...gaps,
  };
}

/** How a connection with a stored last read stands: failing when the last read failed, not read yet until one answered. */
function readStatus(connection: {lastError: string | null; lastSuccessAt: Date | null}, isUnchecked: boolean): SourceSyncStatus {
  if (connection.lastError !== null) {
    return SOURCE_SYNC_STATUS.failing;
  }
  return connection.lastSuccessAt === null || isUnchecked ? SOURCE_SYNC_STATUS.notReadYet : SOURCE_SYNC_STATUS.upToDate;
}

async function azureSource(db: AppDatabase, workspaceId: string, nextRunAt: Date): Promise<ConnectedSourceView[]> {
  const [connection] = await db.select().from(azureConnections).where(eq(azureConnections.workspaceId, workspaceId));
  if (!connection) {
    return [];
  }
  const [linked] = await db
    .select({apps: countDistinct(azureResources.appId)})
    .from(azureResources)
    .innerJoin(apps, eq(apps.id, azureResources.appId))
    .where(and(eq(azureResources.workspaceId, workspaceId), activeAppsIn(workspaceId)));
  // Connecting or replacing the secret clears the last attempt: the reads before were made with other credentials.
  const status = readStatus(connection, connection.lastAttemptAt === null);
  return [failingOrQuiet({id: CONNECTED_SOURCE_KIND.azure, kind: CONNECTED_SOURCE_KIND.azure, scope: connection.tenantId, status, lastSyncAt: connection.lastSuccessAt, nextRunAt, appsFed: linked.apps}, connection)];
}

async function entraSource(db: AppDatabase, workspaceId: string, nextRunAt: Date): Promise<ConnectedSourceView[]> {
  const [connection] = await db.select().from(entraConnections).where(and(eq(entraConnections.workspaceId, workspaceId), isNull(entraConnections.disconnectedAt)));
  if (!connection) {
    return [];
  }
  const [linked] = await db
    .select({apps: countDistinct(entraApps.appId)})
    .from(entraApps)
    .innerJoin(apps, eq(apps.id, entraApps.appId))
    .where(and(eq(entraApps.workspaceId, workspaceId), activeAppsIn(workspaceId)));
  const status = readStatus(connection, connection.credentialsChangedAt !== null);
  const source = failingOrQuiet({id: CONNECTED_SOURCE_KIND.entra, kind: CONNECTED_SOURCE_KIND.entra, scope: connection.tenantId, status, lastSyncAt: connection.lastSuccessAt, nextRunAt, appsFed: linked.apps}, connection);
  // The apps were listed but the sign-ins could not be counted: partly read, so the counts shown are older.
  if (status === SOURCE_SYNC_STATUS.upToDate && connection.signInsError !== null) {
    return [{...source, status: SOURCE_SYNC_STATUS.partial, error: connection.signInsError}];
  }
  return [source];
}

type ReadSource = Pick<ConnectedSourceView, 'id' | 'kind' | 'scope' | 'status' | 'lastSyncAt' | 'nextRunAt' | 'appsFed'>;

/** A connection's source: when it is failing, when that read was tried, why, and that none of its applications is being updated. */
function failingOrQuiet(source: ReadSource, connection: {lastAttemptAt: Date | null; lastError: string | null}): ConnectedSourceView {
  if (source.status !== SOURCE_SYNC_STATUS.failing) {
    return {...source, ...QUIET};
  }
  return {...source, lastFailedAt: connection.lastAttemptAt, error: connection.lastError, appsNotUpdated: source.appsFed ?? 0, connectedNow: null, ...NOT_A_TOKEN};
}

/** Deploy reports: sent by each build, so there is no next run; the applications that reported and the last report. */
async function deployReportSource(db: AppDatabase, workspaceId: string): Promise<ConnectedSourceView> {
  const [reports] = await db
    .select({apps: countDistinct(deployReports.appId), last: max(deployReports.receivedAt)})
    .from(deployReports)
    .innerJoin(apps, eq(apps.id, deployReports.appId))
    .where(and(eq(deployReports.workspaceId, workspaceId), activeAppsIn(workspaceId)));
  const status = reports.last ? SOURCE_SYNC_STATUS.upToDate : SOURCE_SYNC_STATUS.notReadYet;
  return {id: CONNECTED_SOURCE_KIND.deployReports, kind: CONNECTED_SOURCE_KIND.deployReports, scope: null, status, lastSyncAt: reports.last, nextRunAt: null, appsFed: reports.apps, ...QUIET};
}

/** AI assistants over MCP ([59], [89]): the agent sessions running now, and when one last connected. Not linked to applications. */
async function assistantSource(db: AppDatabase, workspaceId: string, now: Date): Promise<ConnectedSourceView> {
  const agentSessions = and(eq(userSessions.workspaceId, workspaceId), isNotNull(userSessions.agentName));
  const [running] = await db
    .select({n: count()})
    .from(userSessions)
    .where(and(agentSessions, isNull(userSessions.revokedAt), gt(userSessions.expiresAt, now)));
  const [last] = await db.select({at: max(userSessions.createdAt)}).from(userSessions).where(agentSessions);
  const status = running.n > 0 ? SOURCE_SYNC_STATUS.upToDate : SOURCE_SYNC_STATUS.notReadYet;
  return {id: CONNECTED_SOURCE_KIND.mcp, kind: CONNECTED_SOURCE_KIND.mcp, scope: null, status, lastSyncAt: last.at, nextRunAt: null, appsFed: null, ...QUIET, connectedNow: running.n};
}
