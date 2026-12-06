import {and, asc, count, eq, inArray, isNull, ne, sql} from 'drizzle-orm';
import {
  APP_KIND,
  AZURE_RESOURCE_KIND,
  AZURE_RESOURCE_KIND_LABEL,
  AZURE_RESOURCE_KINDS,
  CANDIDATE_KINDS,
  CANDIDATE_LEFT_OUT_REASON,
  DELIVERY_ERROR_MAX_LENGTH,
  DISCOVERY_MAX_ADD,
  DISCOVERY_SOURCE,
  LEFT_OUT_REASON,
  LINKING_CANDIDATE_KINDS,
  PERSON_STATUS,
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
  type CandidateLeftOutReason,
  type DiscoverySource,
  type LeftOutReason,
  type ProposalKind,
  type SourceProvider,
  type SyncSource,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appRepositories, apps, azureConnections, azureResources, discoveredRepositories, entraApps, entraConnections, people, proposals, sourceCredentials} from '@/lib/db/schema';
import {nameKey, resourceBaseName, resourceNameKey} from '@/lib/azure';
import {isAzureRepositoryName, latestPusherEmail, listAzureRepositories, readAzureRepository} from '@/lib/azure-devops';
import {isRepositoryName, latestCommitEmail, listOrganizationRepositories, readRepository} from '@/lib/github';
import {cleanText} from '@/lib/monitoring/feed-values';
import {CredentialsKeyError, open} from '@/lib/secret-box';
import {SourceReadError, type ListedRepository, type RepositoryList} from '@/lib/source-read';
import type {Actor} from './actor';
import {activeAppsIn} from './app-scope';
import {candidateNameKey, groupAzureCandidates, isCandidateApp, openAzureCandidates, type AzureCandidate} from './azure-resources';
import {recordAzureLink, syncAzure} from './azure-sync';
import {assertNotInRegister, candidateAppName, decideLocked, linkLocked, lockCandidates, propose, registerApps, type NamedCandidate, type RegisterApp} from './change-log';
import {parsePackageFile, type ImportSummary} from './dependency-import';
import {syncEntra} from './entra-sync';
import {ConflictError, errorCode, NotFoundError, SourceUnavailableError, ValidationError} from './errors';
import {syncAppNoticesSafely} from './notices';
import {mapWithLimit} from './package-sources';
import {assertRoomForApps} from './plans';
import {findCredential, syncRepository, validScope} from './source-sync';

/**
 * [84] "Where are your apps?": the workspace's connected sources find its applications, and a person adds the ones they
 * tick in one go. Each source adds candidates through one function in DISCOVERERS; a candidate is a proposal about no
 * application yet ([85], as [87] made it), so the review, adding and ignoring are the sync engine's. Azure subscriptions
 * ([86]) add each unlinked resource that matches no application, grouped by [86]'s name key. Adding goes through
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
  /** The organisation (and project) it was found in, for a repository; the subscription and resource group, for Azure. */
  location: string | null;
  description: string | null;
  /** Why it starts unticked; null: it looks like an application. */
  leftOutReason: CandidateLeftOutReason | null;
  /** The active person whose email matched the latest commit or push; null: no owner yet. */
  guessedOwner: {id: string; name: string} | null;
  /** Packages its manifest declares (null: no manifest, or it could not be read: see `readError`). */
  packageCount: number | null;
  /** A SaaS app's detail from its source, such as how many people signed in. */
  detail: string | null;
  readError: string | null;
  /** [84] An Azure candidate's resources (one application for the group); empty for any other. */
  resources: {name: string; kind: string; environment: string | null}[];
  /**
   * [84] The active application a repository or Azure row already is (`isCandidateApp`): it starts unticked, and "Link to
   * ‹App›" links it there, unless that app holds another repository already (`appHasRepository`). Null for any other.
   */
  registerApp: {id: string; name: string} | null;
  foundAt: Date;
};

/** [84] An application an add created from a found repository that is not linked to it (its token was revoked meanwhile). */
export type AddedWithoutRepository = {appId: string; app: string; repository: string};

export type DiscoveryView = {sources: DiscoverySourceView[]; candidates: CandidateView[]};

export type AddInput = {items?: unknown};

/** [113] One repository a token can see, as the Dependencies tab's Repository field offers it: what linking it takes. */
export type RepositoryChoice = {owner: string; project: string | null; name: string; isArchived: boolean};

/** [113] The repositories a token can see (at most DISCOVERY_MAX_REPOSITORIES), and whether more were left unread. */
export type RepositoryChoices = {repositories: RepositoryChoice[]} & Pick<RepositoryList, 'isCapped' | 'total'>;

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
    read: (connection: Connection, name: string, token: string, send: typeof fetch) => Promise<{manifest: {text: string; packageJson: string | null} | null}>;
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
    const packageCount = read.manifest ? parsePackageFile(read.manifest.text, read.manifest.packageJson).length : null;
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
 * Keeps each repository found and proposes it as an application, unless an app is linked to it already or it was ever
 * proposed (open, ignored or accepted, with or without an app: asked once,
 * ever). That last check runs after the found row is written, so under the row lock an add of it also takes: a find
 * during an add waits for it, then sees its decision. The guessed owner is only an active person whose email is exactly
 * the author's. The connection keeps how many it read, and whether the read stopped at the cap, for the review to say so.
 * The rows are written in subject-key order by UTF-8 bytes, as Postgres's `collate "C"` sorts: the order an add locks
 * them in (LOCK ORDER in change-log.ts).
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
  const linked = await tx.select().from(appRepositories).where(and(eq(appRepositories.workspaceId, workspaceId), eq(appRepositories.provider, connection.provider)));
  const linkedKeys = new Set(linked.map((repo) => subjectKeyOf({...connection, organization: repo.owner, project: repo.project}, repo.name)));
  const inKeyOrder = found.map((repo, index) => ({repo, detail: details[index], subjectKey: subjectKeyOf(connection, repo.name)})).sort((a, b) => Buffer.compare(Buffer.from(a.subjectKey), Buffer.from(b.subjectKey)));
  let proposed = 0;
  for (const {repo, detail, subjectKey} of inKeyOrder) {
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
    if (linkedKeys.has(subjectKey) || (await wasProposed(tx, workspaceId, PROPOSAL_KIND.repositoryApp, subjectKey))) {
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
  try {
    const proposed = await db.transaction((tx) => proposeAzureCandidates(tx, workspaceId, now));
    return [{source: SYNC_SOURCE.azure, name: null, isOk: true, found: read.resources, proposed, isCapped: false, total: null, error: null}];
  } catch (error: unknown) {
    // The other sources' outcomes are kept: this one says it could not be read.
    return [{source: SYNC_SOURCE.azure, name: null, isOk: false, found: read.resources, proposed: 0, isCapped: false, total: null, error: safeMessage(error)}];
  }
};

async function proposeAzureCandidates(tx: AppDatabase, workspaceId: string, now: Date): Promise<number> {
  // By id, the row locks an accept or an add also takes (LOCK ORDER in change-log.ts): a find during an add waits, then
  // sees its decision.
  const unlinked = await tx
    .select()
    .from(azureResources)
    .where(and(eq(azureResources.workspaceId, workspaceId), isNull(azureResources.appId)))
    .orderBy(asc(azureResources.id))
    .for('no key update');
  const asked = await tx.select({subjectKey: proposals.subjectKey}).from(proposals).where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.source, SYNC_SOURCE.azure)));
  const askedAbout = new Set(asked.map((proposal) => proposal.subjectKey));
  // [86]'s name key: a resource whose group already has an app is [86]'s to propose linking, not a new application.
  const registerKeys = new Set((await tx.select({name: apps.name}).from(apps).where(activeAppsIn(workspaceId))).map((app) => nameKey(app.name)));
  let proposed = 0;
  for (const resource of unlinked) {
    if (askedAbout.has(resource.resourceId) || registerKeys.has(resourceNameKey(resource.name))) {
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

/** The same code host, organisation, project and name as the found repository (a link of any app, or of `appId`'s). */
function sameRepository(appId?: typeof discoveredRepositories.appId) {
  return sql`exists (select 1 from ${appRepositories} where ${appRepositories.workspaceId} = ${discoveredRepositories.workspaceId}${appId ? sql` and ${appRepositories.appId} = ${appId}` : sql``} and ${appRepositories.provider} = ${discoveredRepositories.provider} and lower(${appRepositories.owner}) = lower(${discoveredRepositories.owner}) and lower(coalesce(${appRepositories.project}, '')) = lower(coalesce(${discoveredRepositories.project}, '')) and lower(${appRepositories.name}) = lower(${discoveredRepositories.name}))`;
}

/**
 * [113] The repositories a token can see, for the Repository field on an application's Dependencies tab: [84]'s list of
 * the token's organisation (or Azure DevOps project), or of the one the Admin names for a token that names none, checked
 * as [84] checks it. A token that names its own lists only that one: any organisation or project in the query is refused
 * before any call. Only the list is read (nothing per repository), and nothing is stored. A list that cannot be read is
 * a SourceUnavailableError with the code host's reason, never an empty list; past the cap, the first
 * DISCOVERY_MAX_REPOSITORIES come with `isCapped`. Names the code host could not have are left out, the rest by name.
 */
export async function listRepositoryChoices(
  db: AppDatabase,
  workspaceId: string,
  credentialId: string,
  input: {organization?: unknown; project?: unknown},
  send: typeof fetch = fetch,
): Promise<RepositoryChoices> {
  const credential = await findCredential(db, workspaceId, credentialId);
  if (credential.revokedAt) {
    throw new ValidationError('That token is revoked: choose another');
  }
  const named = validScope(credential.provider, input);
  if (credential.organization && named.organization) {
    throw new ValidationError('organization: this token names its own organisation and lists only that one, so leave organization and project out');
  }
  const connection = named.organization ? {...credential, ...named} : credential;
  const {organization, project} = connection;
  if (!organization) {
    throw new ValidationError('organization: this token names no organisation, so name the one whose repositories to list (and its project, for Azure DevOps)');
  }
  try {
    const token = open({ciphertext: connection.secretCiphertext, iv: connection.secretIv, tag: connection.secretTag});
    const listed = await CODE_HOST[connection.provider].list(connection, token, send);
    const repositories = checkedRepositories(connection, listed.repositories)
      .map((repo) => ({owner: organization, project, name: repo.name, isArchived: repo.isArchived}))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {repositories, isCapped: listed.isCapped, total: listed.total};
  } catch (error: unknown) {
    if (error instanceof SourceReadError) {
      throw new SourceUnavailableError(error.message);
    }
    if (error instanceof CredentialsKeyError) {
      throw new ValidationError(error.message);
    }
    throw error;
  }
}

/** "Contoso Production / rg-fleet": where an Azure resource is. */
function resourceLocation(resource: AzureCandidate['resource']): string {
  return resource.subscriptionName ? locationOf(resource.subscriptionName, resource.resourceGroup) : resource.resourceGroup;
}

/**
 * One review row per Azure group: named for the group, its resources listed, unticked when it is only databases. The
 * group comes in proposal-id order (random), so every list shown is put in a fixed order: kinds in [86]'s order
 * (AZURE_RESOURCE_KINDS), resources and locations by name.
 */
function azureCandidateView(group: AzureCandidate[]): CandidateView {
  const [first] = group;
  const kinds = new Set(group.map(({resource}) => resource.kind));
  const labels = AZURE_RESOURCE_KINDS.filter((kind) => kinds.has(kind)).map((kind) => AZURE_RESOURCE_KIND_LABEL[kind]);
  const byName = [...group].sort((a, b) => a.resource.name.localeCompare(b.resource.name));
  return {
    id: first.proposal.id,
    name: resourceBaseName(first.resource.name),
    kind: APP_KIND.inHouse,
    source: SYNC_SOURCE.azure,
    sourceLabel: CANDIDATE_SOURCE_LABEL[SYNC_SOURCE.azure] ?? SYNC_SOURCE_LABEL[SYNC_SOURCE.azure],
    location: [...new Set(group.map(({resource}) => resourceLocation(resource)))].sort((a, b) => a.localeCompare(b)).join(', '),
    description: null,
    leftOutReason: group.every(({resource}) => resource.kind === AZURE_RESOURCE_KIND.database) ? CANDIDATE_LEFT_OUT_REASON.onlyDatabases : null,
    guessedOwner: null,
    packageCount: null,
    detail: labels.join(', '),
    readError: null,
    resources: byName.map(({resource}) => ({name: resource.name, kind: AZURE_RESOURCE_KIND_LABEL[resource.kind], environment: resource.environment})),
    registerApp: null,
    foundAt: group.reduce((latest, {resource}) => (resource.lastSeenAt > latest ? resource.lastSeenAt : latest), first.resource.lastSeenAt),
  };
}

/** What looks like an application first, then what starts unticked, each by name. */
function reviewOrder(row: CandidateView): string {
  return `${row.leftOutReason === null ? 0 : 1}${row.name.toLowerCase()}`;
}

/**
 * The open candidates, in review order. One whose repository or Azure resource is linked to an app already is not shown:
 * it is in the register. One that an active app has the name of is shown too: the add refuses it and says what links it
 * to that app.
 */
async function listCandidates(db: AppDatabase, workspaceId: string): Promise<CandidateView[]> {
  const rows = await db
    .select({proposal: proposals, found: discoveredRepositories, owner: {id: people.id, name: people.name}})
    .from(proposals)
    .leftJoin(discoveredRepositories, and(eq(discoveredRepositories.workspaceId, proposals.workspaceId), eq(discoveredRepositories.subjectKey, proposals.subjectKey), eq(proposals.kind, PROPOSAL_KIND.repositoryApp)))
    .leftJoin(people, and(eq(people.workspaceId, proposals.workspaceId), eq(people.id, discoveredRepositories.guessedOwnerId), eq(people.status, PERSON_STATUS.active)))
    .where(
      and(
        eq(proposals.workspaceId, workspaceId),
        eq(proposals.status, PROPOSAL_STATUS.open),
        isNull(proposals.appId),
        inArray(proposals.kind, [...CANDIDATE_KINDS]),
        ne(proposals.kind, PROPOSAL_KIND.azureApp),
        sql`not ${sameRepository()}`,
      ),
    );
  const others: CandidateView[] = rows.map(({proposal, found, owner}) => ({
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
    resources: [],
    registerApp: null,
    foundAt: found?.lastSeenAt ?? proposal.proposedAt,
  }));
  const groups = groupAzureCandidates(await openAzureCandidates(db, workspaceId));
  const azure = groups.map(azureCandidateView);
  const register = await registerApps(db, workspaceId);
  const proposalOf = new Map([...rows.map(({proposal}) => [proposal.id, proposal] as const), ...groups.map(([first]) => [first.proposal.id, first.proposal] as const)]);
  return [...others, ...azure].map((row) => inRegister(row, proposalOf.get(row.id)!, register)).sort((a, b) => reviewOrder(a).localeCompare(reviewOrder(b)));
}

/**
 * A repository or Azure row an active application already has starts unticked, to Link to that app: before any other
 * reason, since adding it is refused. A repository whose app holds another one already cannot be linked there.
 */
function inRegister(row: CandidateView, proposal: typeof proposals.$inferSelect, register: RegisterApp[]): CandidateView {
  const app = LINKING_CANDIDATE_KINDS.includes(proposal.kind) ? register.find((active) => isCandidateApp(proposal, active.name)) : undefined;
  if (!app) {
    return row;
  }
  const hasRepository = proposal.kind === PROPOSAL_KIND.repositoryApp && app.hasRepository;
  return {...row, leftOutReason: hasRepository ? CANDIDATE_LEFT_OUT_REASON.appHasRepository : CANDIDATE_LEFT_OUT_REASON.inRegister, registerApp: {id: app.id, name: app.name}};
}

/** The sources and the candidates waiting to be added. Never another workspace's. */
export async function getDiscovery(db: AppDatabase, workspaceId: string): Promise<DiscoveryView> {
  return {sources: await listSources(db, workspaceId), candidates: await listCandidates(db, workspaceId)};
}

/**
 * Of these applications (an add's own), the ones added from a found repository that are not linked to it: never silent,
 * the add's answer says which, so a person links it from the app. Without `appIds` (a repeat of an add, which does not
 * keep its own), every active app added from a found repository that is not linked to it.
 */
export async function addedWithoutRepository(db: AppDatabase, workspaceId: string, appIds?: string[]): Promise<AddedWithoutRepository[]> {
  if (appIds?.length === 0) {
    return [];
  }
  const rows = await db
    .select({appId: apps.id, app: apps.name, owner: discoveredRepositories.owner, project: discoveredRepositories.project, name: discoveredRepositories.name})
    .from(discoveredRepositories)
    .innerJoin(apps, and(eq(apps.id, discoveredRepositories.appId), eq(apps.workspaceId, discoveredRepositories.workspaceId)))
    .where(and(eq(discoveredRepositories.workspaceId, workspaceId), activeAppsIn(workspaceId), appIds ? inArray(apps.id, appIds) : undefined, sql`not ${sameRepository(discoveredRepositories.appId)}`))
    .orderBy(sql`lower(${apps.name})`);
  return rows.map((row) => ({appId: row.appId, app: row.app, repository: `${locationOf(row.owner, row.project)}/${row.name}`}));
}

/** "'portal'", or "'Fleet Telemetry' and 'fleet-telemetry'" when the names of one application are written differently. */
function namesOf(rows: NamedCandidate[]): string {
  const names = [...new Set(rows.map((row) => row.name))];
  return names.map((name) => `'${name}'`).join(' and ');
}

/** Whether one of two ticked rows would join the other's new application (`isCandidateApp`, either way round). */
function isSameApplication(a: NamedCandidate, b: NamedCandidate): boolean {
  return isCandidateApp(a.proposal, b.name) || isCandidateApp(b.proposal, a.name);
}

/**
 * "Two ticked rows are both named 'portal'": two rows that would be one application (an [86] name key, or two SaaS apps
 * of one exact name) are refused before anything is added, as adding them one after the other would refuse the second.
 */
function assertDistinctNames(rows: NamedCandidate[]): void {
  const groups: NamedCandidate[][] = [];
  for (const row of rows) {
    const same = groups.find((group) => group.some((other) => isSameApplication(other, row)));
    if (same) {
      same.push(row);
    } else {
      groups.push([row]);
    }
  }
  const clashes = groups.filter((same) => same.length > 1);
  if (clashes.length > 0) {
    const named = clashes.map((same) => `${same.length === 2 ? 'Two ticked rows are both' : `${same.length} ticked rows are`} named ${namesOf(same)}`).join('; ');
    throw new ValidationError(`${named}. Untick one of them.`);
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

/** The guessed owner of each found repository's candidate, while that person is active (as the review shows it). */
async function guessedOwners(tx: AppDatabase, workspaceId: string, subjectKeys: string[]): Promise<Map<string, string>> {
  if (subjectKeys.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({subjectKey: discoveredRepositories.subjectKey, ownerId: people.id})
    .from(discoveredRepositories)
    .innerJoin(people, and(eq(people.workspaceId, discoveredRepositories.workspaceId), eq(people.id, discoveredRepositories.guessedOwnerId), eq(people.status, PERSON_STATUS.active)))
    .where(and(eq(discoveredRepositories.workspaceId, workspaceId), inArray(discoveredRepositories.subjectKey, subjectKeys)));
  return new Map(rows.map((row) => [row.subjectKey, row.ownerId]));
}

/**
 * "Add N applications": accepts the ticked candidates in one transaction, each through `decideProposal` (so `createApp`
 * and its checks), owned by the person picked, else the guessed owner. Everything it will touch is locked first (LOCK
 * ORDER in change-log.ts). All or nothing: a row with no owner, two ticked rows of one name, a row named like an active
 * application, or more new applications than the free plan has room for ([83], as the CSV import), adds none and says
 * why. An Azure group is one application, ticked once. An app this add could not link to its repository is never
 * silent: the answer lists it (`withoutRepository`).
 */
export async function addCandidates(
  db: AppDatabase,
  workspaceId: string,
  input: AddInput,
  actor: Actor,
): Promise<{counts: ImportSummary; appIds: string[]; withoutRepository: AddedWithoutRepository[]}> {
  const items = validItems(input.items);
  return db.transaction(async (tx) => {
    const locked = await lockCandidates(tx, workspaceId, items.map((item) => item.id));
    const byId = new Map(locked.map((row) => [row.id, row]));
    const rows = items.map((item) => ({...item, proposal: byId.get(item.id)}));
    if (rows.some(({proposal}) => !proposal || !CANDIDATE_KINDS.includes(proposal.kind))) {
      throw new NotFoundError('Candidate not found');
    }
    // One application per Azure group, however many of its rows were sent.
    const groups = new Set<string>();
    const toAdd = rows
      .map((row) => ({...row, proposal: row.proposal!, name: candidateAppName(row.proposal!)}))
      .filter(({proposal}) => proposal.status !== PROPOSAL_STATUS.accepted)
      .filter(({proposal}) => {
        const group = proposal.kind === PROPOSAL_KIND.azureApp ? candidateNameKey(proposal) : proposal.id;
        return !groups.has(group) && Boolean(groups.add(group));
      });
    const guesses = await guessedOwners(
      tx,
      workspaceId,
      toAdd.filter(({proposal}) => proposal.kind === PROPOSAL_KIND.repositoryApp).map(({proposal}) => proposal.subjectKey),
    );
    const owned = toAdd.map((row) => ({...row, ownerId: row.ownerId ?? guesses.get(row.proposal.subjectKey) ?? null}));
    const ownerless = owned.filter(({ownerId}) => !ownerId).map(({name}) => name);
    if (ownerless.length > 0) {
      throw new ValidationError(`Choose an owner for ${ownerless.join(', ')}`);
    }
    assertDistinctNames(owned);
    // The name check reads the register under the workspace lock the plan check takes (LOCK ORDER in change-log.ts).
    await assertRoomForApps(tx, workspaceId, owned.length);
    await assertNotInRegister(tx, workspaceId, owned);
    const appIds: string[] = [];
    for (const {id, ownerId} of owned) {
      await decideLocked(tx, workspaceId, id, locked, PROPOSAL_STATUS.accepted, actor, {ownerId});
      const [decided] = await tx.select({appId: proposals.appId}).from(proposals).where(eq(proposals.id, id));
      appIds.push(decided.appId!);
    }
    return {counts: {added: owned.length, updated: 0, unchanged: items.length - owned.length, removed: 0}, appIds, withoutRepository: await addedWithoutRepository(tx, workspaceId, appIds)};
  });
}

/**
 * [84] "Link to ‹App›" (Admin only): links a repository or Azure candidate to `appId`, the active application of its name
 * already in the register, and accepts it, so it leaves the review. Everything is locked in the LOCK ORDER of
 * change-log.ts, the application last, so a rename meanwhile is waited for and the name is checked again after it: a row
 * is never linked to an app no longer of its name (409). An app of another workspace, or archived, is not found (404). A
 * repository is never linked to an app that holds another (409). Each Azure resource linked leaves the audit event Link to…
 * in Settings leaves; a repository leaves none, as the Dependencies tab's link leaves none.
 */
export async function linkCandidate(db: AppDatabase, workspaceId: string, candidateId: string, input: {appId?: unknown}, actor: Actor): Promise<{appId: string}> {
  const appId = typeof input.appId === 'string' ? input.appId.toLowerCase() : '';
  if (!isUuid(appId)) {
    throw new ValidationError('appId: the id of the application the row is named like');
  }
  const id = candidateId.toLowerCase();
  if (!isUuid(id)) {
    throw new NotFoundError('Candidate not found');
  }
  return db.transaction(async (tx) => {
    const locked = await lockCandidates(tx, workspaceId, [id]);
    const row = locked.find((proposal) => proposal.id === id);
    if (!row || !LINKING_CANDIDATE_KINDS.includes(row.kind)) {
      throw new NotFoundError('Candidate not found');
    }
    const [app] = await tx.select({id: apps.id, name: apps.name}).from(apps).where(and(activeAppsIn(workspaceId), eq(apps.id, appId))).for('no key update');
    if (!app) {
      throw new NotFoundError('Application not found');
    }
    if (!isCandidateApp(row, app.name)) {
      throw new ConflictError(`This row is not named like ${app.name} any more. Refresh the page to see what is still waiting.`);
    }
    const linked = await linkLocked(tx, workspaceId, id, locked, app, actor);
    for (const member of linked.filter((proposal) => proposal.kind === PROPOSAL_KIND.azureApp)) {
      await recordAzureLink(tx, workspaceId, actor, member.subjectName, app.name);
    }
    return {appId: app.id};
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
