import {and, asc, count, eq, inArray, isNull, sql} from 'drizzle-orm';
import {
  APP_KIND,
  AZURE_RESOURCE_KIND_LABEL,
  CANDIDATE_KINDS,
  DELIVERY_ERROR_MAX_LENGTH,
  DISCOVERY_MAX_ADD,
  DISCOVERY_SOURCE,
  LEFT_OUT_REASON,
  PERSON_STATUS,
  PROPOSAL_DECISION,
  PROPOSAL_KIND,
  PROPOSAL_STATUS,
  REPOSITORY_DESCRIPTION_MAX_LENGTH,
  SCORE_CAUSE,
  SOURCE_PROVIDER,
  SYNC_SOURCE,
  SYNC_SOURCE_LABEL,
  SYNC_SOURCE_OF_PROVIDER,
  TEST_REPOSITORY_PATTERN,
  type AppKind,
  type DiscoverySource,
  type LeftOutReason,
  type ProposalKind,
  type SourceProvider,
  type SyncSource,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appRepositories, apps, azureConnections, azureResources, discoveredRepositories, entraApps, entraConnections, people, proposals, sourceCredentials} from '@/lib/db/schema';
import {isAzureRepositoryName, latestPusherEmail, listAzureRepositories, readAzureRepository} from '@/lib/azure-devops';
import {isRepositoryName, latestCommitEmail, listOrganizationRepositories, readRepository} from '@/lib/github';
import {cleanText} from '@/lib/monitoring/feed-values';
import {open} from '@/lib/secret-box';
import {SourceReadError, type ListedRepository, type RepositoryList} from '@/lib/source-read';
import type {Actor} from './actor';
import {activeAppsIn} from './app-scope';
import {syncAzure} from './azure-sync';
import {decideProposal, propose} from './change-log';
import {parsePackageFile, type ImportSummary} from './dependency-import';
import {syncEntra} from './entra-sync';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {syncAppNoticesSafely} from './notices';
import {mapWithLimit} from './package-sources';
import {assertRoomForApps} from './plans';
import {syncRepository} from './source-sync';

/**
 * [84] "Where are your apps?": the workspace's connected sources find its applications, and a person adds the ones they
 * tick in one go. Each source adds candidates through one function in DISCOVERERS; a candidate is a proposal about no
 * application yet ([85], as [87] made it), so the review, adding and ignoring are the sync engine's. Azure subscriptions
 * ([86]) add each unlinked resource that matches no application. Adding goes through
 * `createApp` (the free plan's limit, [83]) and is all or nothing, as a CSV import is.
 */

/** What one connection of a source found when it was read, or why it could not be read (never "nothing found"). */
/** `isCapped`: it read the first DISCOVERY_MAX_REPOSITORIES and left the rest; `total`: how many in all, when the host says. */
export type DiscoveryOutcome = {source: SyncSource; name: string | null; isOk: boolean; found: number; proposed: number; isCapped: boolean; total: number | null; error: string | null};

/**
 * A source as "Where are your apps?" shows it: its connections (an organisation, how many repositories its last read
 * listed, and whether that read stopped at the cap with more left unread).
 */
export type DiscoverySourceView = {source: DiscoverySource; connections: {name: string | null; found: number | null; isCapped: boolean; total: number | null}[]};

export type CandidateView = {
  /** The proposal's id: what "Add" sends. */
  id: string;
  name: string;
  kind: AppKind;
  source: SyncSource;
  sourceLabel: string;
  /** The organisation (and project) it was found in, for a repository. */
  location: string | null;
  description: string | null;
  /** Why it starts unticked; null: it looks like an application. */
  leftOutReason: LeftOutReason | null;
  /** The active person whose email matched the latest commit or push; null: no owner yet. */
  guessedOwner: {id: string; name: string} | null;
  /** Packages its manifest declares (null: no manifest, or it could not be read: see `readError`). */
  packageCount: number | null;
  /** A SaaS app's detail from its source, such as how many people signed in. */
  detail: string | null;
  readError: string | null;
  foundAt: Date;
};

/** [84] An application added from a found repository that is not linked to it (its token was revoked, or the app had one). */
export type AddedWithoutRepository = {appId: string; app: string; repository: string};

export type DiscoveryView = {sources: DiscoverySourceView[]; candidates: CandidateView[]; addedWithoutRepository: AddedWithoutRepository[]};

export type AddInput = {items?: unknown};

type Discover = (db: AppDatabase, workspaceId: string, send: typeof fetch, now: Date) => Promise<DiscoveryOutcome[]>;
type Connection = typeof sourceCredentials.$inferSelect;
type FoundRepository = {name: string; description: string | null; isArchived: boolean; isFork: boolean};
type RepositoryDetail = {packageCount: number | null; ownerEmail: string | null; readError: string | null};

/** Each code host: how it lists a connection's repositories, checks a name, reads the manifest and the latest author. */
const CODE_HOST: Record<
  SourceProvider,
  {
    list: (connection: Connection, token: string, send: typeof fetch) => Promise<RepositoryList>;
    isName: (connection: Connection, name: string) => boolean;
    read: (connection: Connection, name: string, token: string, send: typeof fetch) => Promise<{manifest: {text: string} | null}>;
    author: (connection: Connection, name: string, token: string, send: typeof fetch) => Promise<string | null>;
  }
> = {
  [SOURCE_PROVIDER.github]: {
    list: (connection, token, send) => listOrganizationRepositories(connection.organization ?? '', token, send),
    isName: (connection, name) => isRepositoryName(connection.organization ?? '', name),
    read: (connection, name, token, send) => readRepository(connection.organization ?? '', name, token, send),
    author: (connection, name, token, send) => latestCommitEmail(connection.organization ?? '', name, token, send),
  },
  [SOURCE_PROVIDER.azureDevOps]: {
    list: (connection, token, send) => listAzureRepositories(connection.organization ?? '', connection.project ?? '', token, send),
    isName: (connection, name) => isAzureRepositoryName(connection.organization ?? '', connection.project ?? '', name),
    read: (connection, name, token, send) => readAzureRepository(connection.organization ?? '', connection.project ?? '', name, token, send),
    author: (connection, name, token, send) => latestPusherEmail(connection.organization ?? '', connection.project ?? '', name, token, send),
  },
};

/** Where the review says a candidate was found, when it is not the source's own name. */
const CANDIDATE_SOURCE_LABEL: Partial<Record<SyncSource, string>> = {[SYNC_SOURCE.azure]: 'Azure subscriptions'};

/** "harbour-digital", or "contoso / Portal" for an Azure DevOps project. */
function locationOf(organization: string, project: string | null): string {
  return project ? `${organization} / ${project}` : organization;
}

/** Why a read failed, safe to store and show: a source's own message, else only the error's name and database code. */
function safeMessage(error: unknown): string {
  if (error instanceof SourceReadError || error instanceof ValidationError) {
    return error.message;
  }
  const name = error instanceof Error ? error.name : 'Error';
  const code = errorCode(error);
  console.error('discovery failed', {name, code});
  return `The read failed (${code ? `database error ${code}` : name})`;
}

/**
 * Outside data is checked before it is kept or shown: a name the code host could not have (control characters, too
 * long, path tricks) leaves the repository out; a description loses its control characters and is cut.
 */
function checkedRepositories(connection: Connection, listed: ListedRepository[]): FoundRepository[] {
  return listed.flatMap((repo) => {
    if (typeof repo.name !== 'string' || !CODE_HOST[connection.provider].isName(connection, repo.name)) {
      return [];
    }
    const description = typeof repo.description === 'string' ? cleanText(repo.description, REPOSITORY_DESCRIPTION_MAX_LENGTH) : '';
    return [{name: repo.name, description: description || null, isArchived: repo.isArchived, isFork: repo.isFork}];
  });
}

/** Archived (or disabled), a fork, or named like tests or a sandbox: it starts unticked, and says why. */
function leftOutReasonOf(repo: FoundRepository): LeftOutReason | null {
  if (repo.isArchived) {
    return LEFT_OUT_REASON.archived;
  }
  if (repo.isFork) {
    return LEFT_OUT_REASON.fork;
  }
  return TEST_REPOSITORY_PATTERN.test(repo.name) ? LEFT_OUT_REASON.test : null;
}

/** How many packages the manifest declares, and who committed or pushed last; a failed read says why, per repository. */
async function readDetail(connection: Connection, repo: FoundRepository, token: string, send: typeof fetch): Promise<RepositoryDetail> {
  const host = CODE_HOST[connection.provider];
  try {
    const read = await host.read(connection, repo.name, token, send);
    const packageCount = read.manifest ? parsePackageFile(read.manifest.text).length : null;
    return {packageCount, ownerEmail: await host.author(connection, repo.name, token, send), readError: null};
  } catch (error: unknown) {
    return {packageCount: null, ownerEmail: null, readError: cleanText(safeMessage(error), DELIVERY_ERROR_MAX_LENGTH)};
  }
}

/** The key a repository's proposal and row share: one per code host, organisation, project and name, ever. */
function subjectKeyOf(connection: Connection, name: string): string {
  return `${connection.provider}:${connection.organization}/${connection.project ? `${connection.project}/` : ''}${name}`.toLowerCase();
}

/** Reads one connected organisation or project, then writes what it found, unless the token was revoked meanwhile. */
async function discoverConnection(db: AppDatabase, workspaceId: string, connection: Connection, send: typeof fetch, now: Date): Promise<DiscoveryOutcome> {
  const source = SYNC_SOURCE_OF_PROVIDER[connection.provider];
  const name = locationOf(connection.organization ?? '', connection.project);
  try {
    const token = open({ciphertext: connection.secretCiphertext, iv: connection.secretIv, tag: connection.secretTag});
    const listed = await CODE_HOST[connection.provider].list(connection, token, send);
    const found = checkedRepositories(connection, listed.repositories);
    const details = await mapWithLimit(found, (repo) => readDetail(connection, repo, token, send));
    const proposed = await db.transaction((tx) => writeFound(tx, workspaceId, connection, found, details, listed, now));
    return proposed === null
      ? {source, name, isOk: false, found: 0, proposed: 0, isCapped: false, total: null, error: 'The token was revoked while it was being read: nothing was written'}
      : {source, name, isOk: true, found: found.length, proposed, isCapped: listed.isCapped, total: listed.total, error: null};
  } catch (error: unknown) {
    return {source, name, isOk: false, found: 0, proposed: 0, isCapped: false, total: null, error: safeMessage(error)};
  }
}

/**
 * Keeps each repository found and proposes it as an application, unless the register already has it (an active app by
 * that name, or one linked to it) or it was ever proposed (open, ignored or accepted, with or without an app: asked once,
 * ever). That last check runs after the found row is written, so under the row lock an add of it also takes: a find
 * during an add waits for it, then sees its decision. The guessed owner is only an active person whose email is exactly
 * the author's. The connection keeps how many it read, and whether the read stopped at the cap, for the review to say so.
 */
async function writeFound(
  tx: AppDatabase,
  workspaceId: string,
  connection: Connection,
  found: FoundRepository[],
  details: RepositoryDetail[],
  listed: Pick<RepositoryList, 'isCapped' | 'total'>,
  now: Date,
): Promise<number | null> {
  const [current] = await tx.select({revokedAt: sourceCredentials.revokedAt}).from(sourceCredentials).where(eq(sourceCredentials.id, connection.id)).for('no key update');
  if (!current || current.revokedAt) {
    return null;
  }
  await tx.update(sourceCredentials).set({discoveryReadCount: found.length, isDiscoveryCapped: listed.isCapped, discoveryTotalCount: listed.total}).where(eq(sourceCredentials.id, connection.id));
  const active = await tx.select({id: people.id, email: people.email}).from(people).where(and(eq(people.workspaceId, workspaceId), eq(people.status, PERSON_STATUS.active)));
  const personByEmail = new Map(active.map((person) => [person.email, person.id]));
  const registerNames = new Set((await tx.select({name: apps.name}).from(apps).where(activeAppsIn(workspaceId))).map((app) => app.name.toLowerCase()));
  const linked = await tx.select().from(appRepositories).where(and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.provider, connection.provider)));
  const linkedKeys = new Set(linked.map((repo) => subjectKeyOf({...connection, organization: repo.owner, project: repo.project}, repo.name)));
  let proposed = 0;
  for (const [index, repo] of found.entries()) {
    const detail = details[index];
    const subjectKey = subjectKeyOf(connection, repo.name);
    const values = {
      credentialId: connection.id,
      description: repo.description,
      isArchived: repo.isArchived,
      isFork: repo.isFork,
      leftOutReason: leftOutReasonOf(repo),
      packageCount: detail.packageCount,
      readError: detail.readError,
      guessedOwnerId: (detail.ownerEmail && personByEmail.get(detail.ownerEmail.trim().toLowerCase())) || null,
      lastSeenAt: now,
    };
    await tx
      .insert(discoveredRepositories)
      .values({id: newId(), workspaceId, provider: connection.provider, subjectKey, owner: connection.organization ?? '', project: connection.project, name: repo.name, firstSeenAt: now, ...values})
      .onConflictDoUpdate({target: [discoveredRepositories.workspaceId, discoveredRepositories.subjectKey], set: values});
    if (registerNames.has(repo.name.toLowerCase()) || linkedKeys.has(subjectKey) || (await wasProposed(tx, workspaceId, PROPOSAL_KIND.repositoryApp, subjectKey))) {
      continue;
    }
    const isNew = await propose(tx, workspaceId, {
      appId: null,
      source: SYNC_SOURCE_OF_PROVIDER[connection.provider],
      kind: PROPOSAL_KIND.repositoryApp,
      subjectKey,
      subjectName: repo.name,
      subjectDetail: repo.description,
      evidence: `repository ${locationOf(connection.organization ?? '', connection.project)}/${repo.name}`,
      proposedAt: now,
    });
    proposed += isNew ? 1 : 0;
  }
  return proposed;
}

/** Whether any proposal of this kind was ever made about the subject: open, ignored or accepted, with or without an app. */
async function wasProposed(tx: AppDatabase, workspaceId: string, kind: ProposalKind, subjectKey: string): Promise<boolean> {
  const [asked] = await tx
    .select({id: proposals.id})
    .from(proposals)
    .where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.kind, kind), eq(proposals.subjectKey, subjectKey)))
    .limit(1);
  return asked !== undefined;
}

/** The code host's connected organisations (or projects): tokens not revoked that name one. */
async function connectionsOf(db: AppDatabase, workspaceId: string, provider: SourceProvider): Promise<Connection[]> {
  return db
    .select()
    .from(sourceCredentials)
    .where(and(eq(sourceCredentials.workspaceId, workspaceId), eq(sourceCredentials.provider, provider), isNull(sourceCredentials.revokedAt), sql`${sourceCredentials.organization} is not null`))
    .orderBy(asc(sourceCredentials.createdAt));
}

/** One small function per source. */
const discoverGitHub: Discover = async (db, workspaceId, send, now) => {
  const outcomes: DiscoveryOutcome[] = [];
  for (const connection of await connectionsOf(db, workspaceId, SOURCE_PROVIDER.github)) {
    outcomes.push(await discoverConnection(db, workspaceId, connection, send, now));
  }
  return outcomes;
};

const discoverAzureDevOps: Discover = async (db, workspaceId, send, now) => {
  const outcomes: DiscoveryOutcome[] = [];
  for (const connection of await connectionsOf(db, workspaceId, SOURCE_PROVIDER.azureDevOps)) {
    outcomes.push(await discoverConnection(db, workspaceId, connection, send, now));
  }
  return outcomes;
};

/**
 * [86] Azure's read links what its tag names and asks about what matches an app. [84] Then each other unlinked resource
 * (no proposal about it ever, and no active app by its name) is a candidate: one proposal per resource, never asked again.
 */
const discoverAzure: Discover = async (db, workspaceId, send, now) => {
  const read = await syncAzure(db, workspaceId, send, now);
  if (!read) {
    return [];
  }
  if (!read.isOk) {
    return [{source: SYNC_SOURCE.azure, name: null, isOk: false, found: 0, proposed: 0, isCapped: false, total: null, error: read.error}];
  }
  const proposed = await db.transaction((tx) => proposeAzureCandidates(tx, workspaceId, now));
  return [{source: SYNC_SOURCE.azure, name: null, isOk: true, found: read.resources, proposed, isCapped: false, total: null, error: null}];
};

async function proposeAzureCandidates(tx: AppDatabase, workspaceId: string, now: Date): Promise<number> {
  // The row lock that accepting a resource's proposal also takes: a find during an add waits, then sees its decision.
  const unlinked = await tx
    .select()
    .from(azureResources)
    .where(and(eq(azureResources.workspaceId, workspaceId), isNull(azureResources.appId)))
    .orderBy(asc(azureResources.id))
    .for('no key update');
  const asked = await tx.select({subjectKey: proposals.subjectKey}).from(proposals).where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.source, SYNC_SOURCE.azure)));
  const askedAbout = new Set(asked.map((proposal) => proposal.subjectKey));
  const registerNames = new Set((await tx.select({name: apps.name}).from(apps).where(activeAppsIn(workspaceId))).map((app) => app.name.toLowerCase()));
  let proposed = 0;
  for (const resource of unlinked) {
    if (askedAbout.has(resource.resourceId) || registerNames.has(resource.name.toLowerCase())) {
      continue;
    }
    const label = AZURE_RESOURCE_KIND_LABEL[resource.kind];
    const isNew = await propose(tx, workspaceId, {
      appId: null,
      source: SYNC_SOURCE.azure,
      kind: PROPOSAL_KIND.azureApp,
      subjectKey: resource.resourceId,
      subjectName: resource.name,
      subjectDetail: label,
      evidence: `Azure ${label} in resource group ${resource.resourceGroup}${resource.subscriptionName ? `, subscription ${resource.subscriptionName}` : ''}`,
      proposedAt: now,
    });
    proposed += isNew ? 1 : 0;
  }
  return proposed;
}

/** [87] Entra ID's read already proposes each new SaaS app. */
const discoverEntra: Discover = async (db, workspaceId, send, now) => {
  const read = await syncEntra(db, workspaceId, send, now);
  return read ? [{source: SYNC_SOURCE.entraId, name: null, isOk: read.isOk, found: read.apps ?? 0, proposed: read.proposed, isCapped: false, total: null, error: read.isOk ? null : read.error}] : [];
};

const DISCOVERERS: Discover[] = [discoverGitHub, discoverAzureDevOps, discoverAzure, discoverEntra];

/** "Find my applications": reads every connected source, one after another. Each outcome says what it found or why not. */
export async function findApplications(db: AppDatabase, workspaceId: string, send: typeof fetch = fetch, now = new Date()): Promise<DiscoveryOutcome[]> {
  const outcomes: DiscoveryOutcome[] = [];
  for (const discover of DISCOVERERS) {
    outcomes.push(...(await discover(db, workspaceId, send, now)));
  }
  return outcomes;
}

/** The sources "Where are your apps?" offers, and what each has connected. The spreadsheet and the AI agent connect nothing. */
async function listSources(db: AppDatabase, workspaceId: string): Promise<DiscoverySourceView[]> {
  const codeHost = async (provider: SourceProvider) => {
    const connections = await connectionsOf(db, workspaceId, provider);
    return connections.map((connection) => ({
      name: locationOf(connection.organization ?? '', connection.project),
      found: connection.discoveryReadCount,
      isCapped: connection.isDiscoveryCapped,
      total: connection.discoveryTotalCount,
    }));
  };
  const [azure] = await db.select({lastSuccessAt: azureConnections.lastSuccessAt}).from(azureConnections).where(eq(azureConnections.workspaceId, workspaceId));
  const [{azureFound}] = await db.select({azureFound: count()}).from(azureResources).where(eq(azureResources.workspaceId, workspaceId));
  const [entra] = await db.select({id: entraConnections.id}).from(entraConnections).where(and(eq(entraConnections.workspaceId, workspaceId), isNull(entraConnections.disconnectedAt)));
  const [{entraFound}] = await db.select({entraFound: count()}).from(entraApps).where(eq(entraApps.workspaceId, workspaceId));
  return [
    {source: DISCOVERY_SOURCE.github, connections: await codeHost(SOURCE_PROVIDER.github)},
    {source: DISCOVERY_SOURCE.azureDevOps, connections: await codeHost(SOURCE_PROVIDER.azureDevOps)},
    {source: DISCOVERY_SOURCE.azure, connections: azure ? [{name: null, found: azure.lastSuccessAt ? azureFound : null, isCapped: false, total: null}] : []},
    {source: DISCOVERY_SOURCE.entraId, connections: entra ? [{name: null, found: entraFound > 0 ? entraFound : null, isCapped: false, total: null}] : []},
    {source: DISCOVERY_SOURCE.csv, connections: []},
    {source: DISCOVERY_SOURCE.aiAgent, connections: []},
  ];
}

/** The open candidates: what looks like an application first, then what starts unticked, each by name. */
async function listCandidates(db: AppDatabase, workspaceId: string): Promise<CandidateView[]> {
  const rows = await db
    .select({proposal: proposals, found: discoveredRepositories, owner: {id: people.id, name: people.name}})
    .from(proposals)
    .leftJoin(discoveredRepositories, and(eq(discoveredRepositories.workspaceId, proposals.workspaceId), eq(discoveredRepositories.subjectKey, proposals.subjectKey), eq(proposals.kind, PROPOSAL_KIND.repositoryApp)))
    .leftJoin(people, and(eq(people.workspaceId, proposals.workspaceId), eq(people.id, discoveredRepositories.guessedOwnerId), eq(people.status, PERSON_STATUS.active)))
    .where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.status, PROPOSAL_STATUS.open), isNull(proposals.appId), inArray(proposals.kind, [...CANDIDATE_KINDS])))
    .orderBy(sql`${discoveredRepositories.leftOutReason} is not null`, sql`lower(${proposals.subjectName})`);
  return rows.map(({proposal, found, owner}) => ({
    id: proposal.id,
    name: proposal.subjectName,
    kind: proposal.kind === PROPOSAL_KIND.saasApp ? APP_KIND.saas : APP_KIND.inHouse,
    source: proposal.source,
    sourceLabel: CANDIDATE_SOURCE_LABEL[proposal.source] ?? SYNC_SOURCE_LABEL[proposal.source],
    location: found ? locationOf(found.owner, found.project) : null,
    description: found ? found.description : null,
    leftOutReason: found?.leftOutReason ?? null,
    guessedOwner: owner?.id ? {id: owner.id, name: owner.name} : null,
    packageCount: found?.packageCount ?? null,
    detail: found ? null : proposal.subjectDetail,
    readError: found?.readError ?? null,
    foundAt: found?.lastSeenAt ?? proposal.proposedAt,
  }));
}

/** The sources and the candidates waiting to be added. Never another workspace's. */
export async function getDiscovery(db: AppDatabase, workspaceId: string): Promise<DiscoveryView> {
  return {sources: await listSources(db, workspaceId), candidates: await listCandidates(db, workspaceId), addedWithoutRepository: await addedWithoutRepository(db, workspaceId)};
}

/**
 * Applications added from a found repository that are still not linked to it: never silent, the add's answer and the
 * review say which, so a person links it from the app. Only active apps.
 */
export async function addedWithoutRepository(db: AppDatabase, workspaceId: string): Promise<AddedWithoutRepository[]> {
  const rows = await db
    .select({appId: apps.id, app: apps.name, owner: discoveredRepositories.owner, project: discoveredRepositories.project, name: discoveredRepositories.name})
    .from(discoveredRepositories)
    .innerJoin(apps, and(eq(apps.id, discoveredRepositories.appId), eq(apps.workspaceId, discoveredRepositories.workspaceId)))
    .where(
      and(
        eq(discoveredRepositories.workspaceId, workspaceId),
        activeAppsIn(workspaceId),
        sql`not exists (select 1 from ${appRepositories} where ${appRepositories.workspaceId} = ${discoveredRepositories.workspaceId} and ${appRepositories.appId} = ${discoveredRepositories.appId} and ${appRepositories.provider} = ${discoveredRepositories.provider} and lower(${appRepositories.owner}) = lower(${discoveredRepositories.owner}) and lower(${appRepositories.name}) = lower(${discoveredRepositories.name}))`,
      ),
    )
    .orderBy(sql`lower(${apps.name})`);
  return rows.map((row) => ({appId: row.appId, app: row.app, repository: `${locationOf(row.owner, row.project)}/${row.name}`}));
}

/** "Two ticked rows are both named 'portal'": one app per name, so a clash is refused before anything is added. */
function assertDistinctNames(names: string[]): void {
  const counts = new Map<string, {name: string; count: number}>();
  for (const name of names) {
    const key = name.toLowerCase();
    counts.set(key, {name: counts.get(key)?.name ?? name, count: (counts.get(key)?.count ?? 0) + 1});
  }
  const clashes = [...counts.values()].filter(({count}) => count > 1);
  if (clashes.length > 0) {
    const named = clashes.map(({name, count}) => (count === 2 ? `Two ticked rows are both named '${name}'` : `${count} ticked rows are named '${name}'`)).join('; ');
    throw new ValidationError(`${named}; untick one, add, then link the other repository from the app.`);
  }
}

/** `[{ id, ownerId? }]`: each candidate once, a known shape, and not too many for one transaction. */
function validItems(value: unknown): {id: string; ownerId: string | null}[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > DISCOVERY_MAX_ADD) {
    throw new ValidationError(`items: 1 to ${DISCOVERY_MAX_ADD} candidates, each { id, ownerId? }`);
  }
  const items = value.map((item: {id?: unknown; ownerId?: unknown} | null) => {
    const ownerId = item?.ownerId ?? null;
    if (typeof item?.id !== 'string' || (ownerId !== null && typeof ownerId !== 'string')) {
      throw new ValidationError('items: each { id, ownerId? } with text ids');
    }
    // Ids compare in lower case, as Postgres reads a UUID; anything that is not one is refused here.
    const id = item.id.toLowerCase();
    if (!isUuid(id)) {
      throw new ValidationError('items: each id is a candidate id from the review');
    }
    // An empty owner means "use the guess", as leaving it out does.
    return {id, ownerId: ownerId || null};
  });
  if (new Set(items.map((item) => item.id)).size !== items.length) {
    throw new ValidationError('items: each candidate once');
  }
  return items;
}

/**
 * "Add N applications": accepts the ticked candidates in one transaction, each through `decideProposal` (so `createApp`
 * and its checks), owned by the person picked, else the guessed owner. All or nothing: a row with no owner, or more new
 * applications than the free plan has room for ([83], as the CSV import), or two ticked rows of one name, adds none and
 * says why. An app whose repository could not be linked is never silent: the answer lists it (`withoutRepository`).
 */
export async function addCandidates(
  db: AppDatabase,
  workspaceId: string,
  input: AddInput,
  actor: Actor,
): Promise<{counts: ImportSummary; appIds: string[]; withoutRepository: AddedWithoutRepository[]}> {
  const items = validItems(input.items);
  return db.transaction(async (tx) => {
    const ids = items.map((item) => item.id);
    // The candidates are locked first, as a single accept locks its proposal before the plan check locks the workspace
    // row: the bulk add and an accept of the same candidate wait for each other, never deadlock.
    const rows = await tx
      .select({proposal: proposals, guessedOwnerId: people.id})
      .from(proposals)
      .leftJoin(discoveredRepositories, and(eq(discoveredRepositories.workspaceId, proposals.workspaceId), eq(discoveredRepositories.subjectKey, proposals.subjectKey), eq(proposals.kind, PROPOSAL_KIND.repositoryApp)))
      // A guess counts only while that person is active, as the review shows it.
      .leftJoin(people, and(eq(people.workspaceId, proposals.workspaceId), eq(people.id, discoveredRepositories.guessedOwnerId), eq(people.status, PERSON_STATUS.active)))
      .where(and(eq(proposals.workspaceId, workspaceId), inArray(proposals.id, ids), inArray(proposals.kind, [...CANDIDATE_KINDS])))
      .orderBy(asc(proposals.id))
      .for('no key update', {of: proposals});
    if (rows.length !== items.length) {
      throw new NotFoundError('Candidate not found');
    }
    const byId = new Map(rows.map((row) => [row.proposal.id, row]));
    const toAdd = items.map((item) => ({...item, row: byId.get(item.id)!})).filter(({row}) => row.proposal.status !== PROPOSAL_STATUS.accepted);
    const ownerless = toAdd.filter(({ownerId, row}) => !ownerId && !row.guessedOwnerId).map(({row}) => row.proposal.subjectName);
    if (ownerless.length > 0) {
      throw new ValidationError(`Choose an owner for ${ownerless.join(', ')}`);
    }
    assertDistinctNames(toAdd.map(({row}) => row.proposal.subjectName));
    const registerNames = new Set((await tx.select({name: apps.name}).from(apps).where(activeAppsIn(workspaceId))).map((app) => app.name.toLowerCase()));
    const newNames = new Set(toAdd.map(({row}) => row.proposal.subjectName.toLowerCase()).filter((name) => !registerNames.has(name)));
    await assertRoomForApps(tx, workspaceId, newNames.size);
    const appIds: string[] = [];
    for (const {id, ownerId, row} of toAdd) {
      const decided = await decideProposal(tx, workspaceId, id, PROPOSAL_DECISION.accept, actor, {ownerId: ownerId ?? row.guessedOwnerId});
      appIds.push(decided.app!.id);
    }
    // The workspace's whole list, as a repeat of the request answers it (as it is now): this add's are among them.
    const withoutRepository = await addedWithoutRepository(tx, workspaceId);
    return {counts: {added: toAdd.length, updated: 0, unchanged: items.length - toAdd.length, removed: 0}, appIds, withoutRepository};
  });
}

/** After adding: reads each new app's linked repository (its packages), six at a time, then gives each app its first score. */
export async function afterAdding(db: AppDatabase, workspaceId: string, appIds: string[], send: typeof fetch = fetch): Promise<void> {
  if (appIds.length === 0) {
    return;
  }
  const linked = await db.select({appId: appRepositories.appId}).from(appRepositories).where(and(eq(appRepositories.workspaceId, workspaceId), inArray(appRepositories.appId, appIds)));
  await mapWithLimit(linked, ({appId}) => syncRepository(db, workspaceId, appId, send));
  for (const appId of appIds) {
    await syncAppNoticesSafely(db, workspaceId, appId, SCORE_CAUSE.appEdit);
  }
}
