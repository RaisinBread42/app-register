import {and, asc, desc, eq, gte, inArray, isNull, notInArray, or, sql} from 'drizzle-orm';
import {resourceBaseName} from '@/lib/azure';
import {
  APP_KIND,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CHANGE_KIND,
  CHANGES_WINDOW_DAYS,
  PACKAGE_ECOSYSTEM,
  PROPOSAL_DECISION,
  PROPOSAL_DECISIONS,
  PROPOSAL_KIND,
  PROPOSAL_STATUS,
  LINKING_CANDIDATE_KINDS,
  RELATIONSHIP_TARGET,
  RELATIONSHIP_VERIFICATION,
  SYNC_SOURCE_LABEL,
  type ChangeKind,
  type NoticeSeverity,
  type PackageEcosystem,
  type ProposalDecision,
  type ProposalKind,
  type ProposalStatus,
  type SyncSource,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appRepositories, apps, auditEvents, azureResources, changeLogEntries, deployReports, discoveredRepositories, entraApps, entraConnections, notices, people, proposals, sourceCredentials, users} from '@/lib/db/schema';
import {vendorOfPackage} from '@/lib/package-vendors';
import {actorColumns, type Actor} from './actor';
import {activeAppsIn} from './app-scope';
import {createApp} from './apps';
import {acceptAzureProposal, candidateNameKey, isCandidateApp, linkAzureCandidate} from './azure-resources';
import type {PackageChange} from './dependency-import';
import {ConflictError, NotFoundError, ValidationError} from './errors';
import {addRelationship, listRelationships} from './relationships';

/**
 * [85] The sync engine's record of what sources saw, in two kinds of rows:
 * - facts (`change_log_entries`): what changed, applied for you, nothing to decide (a package added, a version moved,
 *   a notice closed by a deploy);
 * - proposals (`proposals`): judgements no source makes for you (a new third-party service), open until a person
 *   accepts or ignores them.
 * Any source plugs in with three calls: `recordFacts`, `propose` and, for a person's answer, `decideProposal`. A new kind
 * of proposal adds its constant and one line in `ACCEPT`.
 */

/** Who said so, for the facts a write records: a source, and the build and its report when a deploy did. */
export type ChangeSource = {source: SyncSource; buildId?: string | null; deployReportId?: string | null; occurredAt: Date};

export type FactInput = {
  appId: string;
  source: SyncSource;
  kind: ChangeKind;
  subject: string;
  ecosystem?: PackageEcosystem | null;
  fromValue?: string | null;
  toValue?: string | null;
  buildId?: string | null;
  deployReportId?: string | null;
  noticeId?: string | null;
  occurredAt: Date;
};

export type ProposalInput = {
  /** [87] Null for a proposal about no application yet (a new SaaS app). */
  appId: string | null;
  source: SyncSource;
  kind: ProposalKind;
  subjectKey: string;
  subjectName: string;
  subjectDetail?: string | null;
  evidence: string;
  buildId?: string | null;
  proposedAt: Date;
};

export type ProposalView = {
  id: string;
  /** [87] Null for a new SaaS app not accepted yet; once accepted, the app it became. */
  app: {id: string; name: string} | null;
  source: SyncSource;
  sourceLabel: string;
  kind: ProposalKind;
  subjectName: string;
  subjectDetail: string | null;
  evidence: string;
  buildId: string | null;
  status: ProposalStatus;
  decidedBy: string | null;
  decidedAt: Date | null;
  proposedAt: Date;
};

export type FactView = {
  id: string;
  app: {id: string; name: string};
  source: SyncSource;
  sourceLabel: string;
  kind: ChangeKind;
  subject: string;
  fromValue: string | null;
  toValue: string | null;
  buildId: string | null;
  environment: string | null;
  occurredAt: Date;
};

export type ResolvedView = FactView & {notice: {id: string; title: string; severity: NoticeSeverity; externalId: string | null; sourceName: string}};

/** New this week: open proposals first, then the facts recorded and the notices a deploy resolved, newest first. */
export type ChangesView = {
  since: Date;
  proposals: ProposalView[];
  facts: FactView[];
  /** Every fact of the window, though `facts` holds at most CHANGES_MAX_FACTS. */
  factCount: number;
  resolved: ResolvedView[];
  lastChangeAt: Date | null;
};

const DAY_MS = 86_400_000;
/** Most facts one answer lists; a big deploy can record thousands. */
export const CHANGES_MAX_FACTS = 200;

/** Records facts in the change log. Nothing is ever updated or deleted here. */
export async function recordFacts(db: AppDatabase, workspaceId: string, facts: FactInput[]): Promise<void> {
  if (facts.length === 0) {
    return;
  }
  await db.insert(changeLogEntries).values(
    facts.map((fact) => ({
      id: newId(),
      workspaceId,
      appId: fact.appId,
      source: fact.source,
      kind: fact.kind,
      subject: fact.subject,
      ecosystem: fact.ecosystem ?? null,
      fromValue: fact.fromValue ?? null,
      toValue: fact.toValue ?? null,
      buildId: fact.buildId ?? null,
      deployReportId: fact.deployReportId ?? null,
      noticeId: fact.noticeId ?? null,
      occurredAt: fact.occurredAt,
    })),
  );
}

/**
 * Proposes a judgement for a person to make. One per application, kind and subject, ever: one already open, accepted
 * or ignored is not proposed again. Answers whether it is new.
 */
export async function propose(db: AppDatabase, workspaceId: string, input: ProposalInput): Promise<boolean> {
  const created = await db
    .insert(proposals)
    .values({id: newId(), workspaceId, ...input, subjectDetail: input.subjectDetail ?? null, buildId: input.buildId ?? null})
    .onConflictDoNothing()
    .returning({id: proposals.id});
  return created.length > 0;
}

/** The subjects of every proposal of this kind ever made in the workspace, whatever was decided: each is asked once. */
export async function proposedSubjects(db: AppDatabase, workspaceId: string, kind: ProposalKind): Promise<Set<string>> {
  const rows = await db.select({subjectKey: proposals.subjectKey}).from(proposals).where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.kind, kind)));
  return new Set(rows.map((row) => row.subjectKey));
}

/** Brings the detail of a still-open proposal up to date (what the source saw last); a decided one keeps what was decided on. */
export async function updateOpenProposalDetail(db: AppDatabase, workspaceId: string, kind: ProposalKind, subjectKey: string, subjectDetail: string): Promise<void> {
  await db
    .update(proposals)
    .set({subjectDetail})
    .where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.kind, kind), eq(proposals.subjectKey, subjectKey), eq(proposals.status, PROPOSAL_STATUS.open)));
}

/**
 * Ignores open proposals a source no longer needs answered (the app was added by hand, or the source now reads somewhere
 * else), as `actor`, so New this week stops asking. One subject, or with `subjectKey` left out every one of that source.
 */
export async function ignoreOpenProposals(db: AppDatabase, workspaceId: string, actor: Actor, match: {source: SyncSource; kind: ProposalKind; subjectKey?: string}): Promise<void> {
  await db
    .update(proposals)
    .set({status: PROPOSAL_STATUS.ignored, decidedBy: actor.name, decidedByUserId: actor.userId ?? null, decidedByKeyId: actor.keyId, decidedAt: new Date()})
    .where(
      and(
        eq(proposals.workspaceId, workspaceId),
        eq(proposals.source, match.source),
        eq(proposals.kind, match.kind),
        eq(proposals.status, PROPOSAL_STATUS.open),
        match.subjectKey === undefined ? undefined : eq(proposals.subjectKey, match.subjectKey),
      ),
    );
}

/** The facts of what an import or a deploy changed. */
export function recordPackageFacts(db: AppDatabase, workspaceId: string, appId: string, changes: PackageChange[], from: ChangeSource): Promise<void> {
  return recordFacts(
    db,
    workspaceId,
    changes.map((change) => ({
      appId,
      source: from.source,
      kind: change.kind,
      subject: change.name,
      ecosystem: PACKAGE_ECOSYSTEM.npm,
      fromValue: change.from,
      toValue: change.to,
      buildId: from.buildId,
      deployReportId: from.deployReportId,
      occurredAt: from.occurredAt,
    })),
  );
}

/** The facts of what an import or a deploy changed, and a proposal for each new package of a known vendor. */
export async function recordPackageChanges(db: AppDatabase, workspaceId: string, appId: string, changes: PackageChange[], from: ChangeSource): Promise<void> {
  await recordPackageFacts(db, workspaceId, appId, changes, from);
  const relationships = await listRelationships(db, workspaceId, appId);
  const recorded = new Set(relationships.dependsOn.map((row) => row.targetName.toLowerCase()));
  for (const change of changes.filter((row) => row.kind === CHANGE_KIND.packageAdded)) {
    const vendor = vendorOfPackage(change.name);
    // A service the app already depends on needs no proposal.
    if (vendor && !recorded.has(vendor.name.toLowerCase())) {
      await propose(db, workspaceId, {
        appId,
        source: from.source,
        kind: PROPOSAL_KIND.thirdPartyService,
        subjectKey: vendor.key,
        subjectName: vendor.name,
        subjectDetail: vendor.detail,
        evidence: change.name,
        buildId: from.buildId,
        proposedAt: from.occurredAt,
      });
    }
  }
}

/** [87] What a person may add to an answer: who owns a new SaaS app (else the person with the decider's email). */
export type DecisionInput = {ownerId?: unknown};

type Proposal = typeof proposals.$inferSelect;

/**
 * What accepting each kind of proposal records, with the closest existing model. `group`: the proposals decided with it,
 * itself among them (an Azure candidate's locked group; only itself for any other kind).
 */
const ACCEPT: Record<ProposalKind, (tx: AppDatabase, workspaceId: string, proposal: Proposal, actor: Actor, input: DecisionInput, group: Proposal[]) => Promise<void>> = {
  /** [44] A relationship to a named service; one already recorded (by hand, since) is kept as it is. */
  [PROPOSAL_KIND.thirdPartyService]: async (tx, workspaceId, proposal, actor) => {
    if (!proposal.appId) {
      throw new ValidationError('This proposal names no application');
    }
    const {dependsOn} = await listRelationships(tx, workspaceId, proposal.appId);
    if (dependsOn.some((row) => row.targetName.toLowerCase() === proposal.subjectName.toLowerCase())) {
      return;
    }
    const isPerson = actor.keyId === null;
    await addRelationship(
      tx,
      workspaceId,
      proposal.appId,
      {
        targetKind: RELATIONSHIP_TARGET.service,
        targetName: proposal.subjectName,
        description: proposal.subjectDetail,
        verification: isPerson ? RELATIONSHIP_VERIFICATION.person : RELATIONSHIP_VERIFICATION.source,
        sourceName: SYNC_SOURCE_LABEL[proposal.source],
      },
      actor,
    );
  },
  /**
   * [87] A SaaS app in the register (or the active one already there by that name), owned by `ownerId` or by the person
   * whose email is the decider's; Entra ID's app is linked to it, so its sign-in counts become facts from then on.
   */
  [PROPOSAL_KIND.saasApp]: async (tx, workspaceId, proposal, actor, input) => {
    const appId = await appForCandidate(tx, workspaceId, proposal, {kind: APP_KIND.saas}, actor, input);
    await tx.update(entraApps).set({appId}).where(and(eq(entraApps.workspaceId, workspaceId), eq(entraApps.entraAppId, proposal.subjectKey), isNull(entraApps.appId)));
  },
  /**
   * [84] An in-house app (or the active one already there by that name) linked to the repository, with the token of the
   * organisation that found it, unless the app already has a repository or the token was revoked since.
   */
  [PROPOSAL_KIND.repositoryApp]: async (tx, workspaceId, proposal, actor, input) => {
    const repo = await foundRepositoryOf(tx, workspaceId, proposal);
    const appId = await appForCandidate(tx, workspaceId, proposal, {kind: APP_KIND.inHouse, description: repo.found.description}, actor, input);
    await linkFoundRepository(tx, workspaceId, repo, appId);
  },
  /** [86] The Azure resource is linked to the app; for an environment, the app lists it too. */
  [PROPOSAL_KIND.azureLink]: (tx, workspaceId, proposal) => acceptAzureProposal(tx, workspaceId, proposal, false),
  [PROPOSAL_KIND.azureEnvironment]: (tx, workspaceId, proposal) => acceptAzureProposal(tx, workspaceId, proposal, true),
  /**
   * [84] An in-house app named for the group (or the active one already there with its name key) with every resource of
   * the locked group linked to it, and their environments listed.
   */
  [PROPOSAL_KIND.azureApp]: async (tx, workspaceId, proposal, actor, input, group) => {
    const appId = await appForCandidate(tx, workspaceId, proposal, {kind: APP_KIND.inHouse}, actor, input);
    await linkAzureGroup(tx, workspaceId, group, appId);
  },
};

type FoundRepository = {found: typeof discoveredRepositories.$inferSelect; revokedAt: Date | null};

/** The found repository a candidate names, and whether the token that found it was revoked since. */
async function foundRepositoryOf(tx: AppDatabase, workspaceId: string, proposal: Proposal): Promise<FoundRepository> {
  const [repo] = await tx
    .select({found: discoveredRepositories, revokedAt: sourceCredentials.revokedAt})
    .from(discoveredRepositories)
    .innerJoin(sourceCredentials, and(eq(sourceCredentials.id, discoveredRepositories.credentialId), eq(sourceCredentials.workspaceId, discoveredRepositories.workspaceId)))
    // Locked by `lockCandidates` (see LOCK ORDER): a find waits for this decision, then sees it.
    .where(and(eq(discoveredRepositories.workspaceId, workspaceId), eq(discoveredRepositories.subjectKey, proposal.subjectKey)));
  if (!repo) {
    throw new ValidationError('This proposal names no repository');
  }
  return repo;
}

/**
 * Links a found repository to the app, with the token of the organisation that found it, unless that token was revoked
 * since or the app holds a repository already (never replaced). True when it was linked.
 */
async function linkFoundRepository(tx: AppDatabase, workspaceId: string, {found, revokedAt}: FoundRepository, appId: string): Promise<boolean> {
  const linked = revokedAt
    ? []
    : await tx
        .insert(appRepositories)
        .values({id: newId(), workspaceId, appId, provider: found.provider, owner: found.owner, project: found.project, name: found.name, credentialId: found.credentialId})
        .onConflictDoNothing()
        .returning({id: appRepositories.id});
  await tx.update(discoveredRepositories).set({appId}).where(eq(discoveredRepositories.id, found.id));
  return linked.length > 0;
}

/** Every resource of a locked Azure group linked to the app, their environments listed; the group's proposals name it. */
async function linkAzureGroup(tx: AppDatabase, workspaceId: string, group: Proposal[], appId: string): Promise<void> {
  for (const member of group) {
    await linkAzureCandidate(tx, workspaceId, member, appId);
  }
  await tx.update(proposals).set({appId}).where(inArray(proposals.id, group.map((member) => member.id)));
}

/** [84] An active application as a candidate row is matched against it; `hasRepository`: it holds a linked repository. */
export type RegisterApp = {id: string; name: string; hasRepository: boolean};

/** [84] The workspace's active applications, by name: the first a row matches (`isCandidateApp`) is the one it names. */
export async function registerApps(db: AppDatabase, workspaceId: string): Promise<RegisterApp[]> {
  const rows = await db
    .select({id: apps.id, name: apps.name, repositoryId: appRepositories.id})
    .from(apps)
    .leftJoin(appRepositories, and(eq(appRepositories.workspaceId, apps.workspaceId), eq(appRepositories.appId, apps.id)))
    .where(activeAppsIn(workspaceId))
    .orderBy(asc(apps.name), asc(apps.id));
  return rows.map((row) => ({id: row.id, name: row.name, hasRepository: row.repositoryId !== null}));
}

/** A candidate row as the name checks read it: the name it shows, and its proposal. */
export type NamedCandidate = {name: string; proposal: Pick<Proposal, 'kind' | 'subjectName'>};

/**
 * [84] Why a row an active application already has is refused, and what to do instead, naming that application. A
 * repository or Azure group: Link to it (the review's action), unless the app holds a repository already (never unlinked
 * for this one). A SaaS app: Entra ID's next read links it, while Entra ID is connected.
 */
function inRegisterAdvice(proposal: NamedCandidate['proposal'], app: RegisterApp, isEntraConnected: boolean): string {
  if (proposal.kind === PROPOSAL_KIND.saasApp) {
    return isEntraConnected ? `${app.name} already has this name: untick this row; the next Microsoft Entra ID read links it to ${app.name}.` : `${app.name} is already in the register: untick this row.`;
  }
  if (proposal.kind === PROPOSAL_KIND.repositoryApp && app.hasRepository) {
    return `${app.name} already has a repository linked: untick this row.`;
  }
  return `${app.name} already has this name: untick this row and use Link to ${app.name}.`;
}

/**
 * [84] A row that an active application already has (`isCandidateApp`: its [86] name key, or a SaaS app's exact name) is
 * refused: adding it would join that app, which keeps its own repository, so this one would never be read. One sentence
 * per row. The add runs it under the workspace lock (after the plan check), so two adds at once cannot both pass it; a
 * single accept of a repository or Azure group runs it too.
 */
export async function assertNotInRegister(tx: AppDatabase, workspaceId: string, rows: NamedCandidate[]): Promise<void> {
  const register = await registerApps(tx, workspaceId);
  const taken = rows.flatMap((row) => {
    const app = register.find((active) => isCandidateApp(row.proposal, active.name));
    return app === undefined ? [] : [{row, app}];
  });
  if (taken.length === 0) {
    return;
  }
  const isEntraConnected = taken.some(({row}) => row.proposal.kind === PROPOSAL_KIND.saasApp) && (await tx.select({id: entraConnections.id}).from(entraConnections).where(and(eq(entraConnections.workspaceId, workspaceId), isNull(entraConnections.disconnectedAt)))).length > 0;
  throw new ValidationError(
    taken.map(({row, app}) => `${app.name.toLowerCase() === row.name.toLowerCase() ? '' : `'${row.name}': `}${inRegisterAdvice(row.proposal, app, isEntraConnected)}`).join(' '),
  );
}

/** [84] The name of the application a candidate becomes: an Azure group's base name ("fleet-telemetry"), else its own. */
export function candidateAppName(proposal: Pick<Proposal, 'kind' | 'subjectName'>): string {
  return proposal.kind === PROPOSAL_KIND.azureApp ? resourceBaseName(proposal.subjectName) : proposal.subjectName;
}

/** Whether a locked proposal is an open Azure candidate of this name key. */
function isOpenAzureCandidate(row: Proposal, key: string): boolean {
  return row.kind === PROPOSAL_KIND.azureApp && row.status === PROPOSAL_STATUS.open && row.appId === null && candidateNameKey(row) === key;
}

/** The proposals whose subject is an Azure resource (its resource id). */
const AZURE_SUBJECT_KINDS: readonly ProposalKind[] = [PROPOSAL_KIND.azureLink, PROPOSAL_KIND.azureEnvironment, PROPOSAL_KIND.azureApp];

/**
 * LOCK ORDER. Every request that decides proposals, links what a source found, or reads a source that writes those rows,
 * takes its row locks in this one order, so two of them wait for each other and never deadlock:
 *   1. the source's connection row (`azure_connections`, `entra_connections`), when it touches one;
 *   2. proposals, by id;
 *   3. the rows a proposal names: found repositories (`discovered_repositories`, by subject key in byte order, `collate
 *      "C"`: the unique key a find inserts them by) and Azure resources (`azure_resources`, by id);
 *   4. the application a "Link to ‹App›" joins (`apps`, by id: a rename meanwhile waits, so the name checked is the
 *      name linked; `linkCandidate` in `discovery.ts`);
 *   5. the workspace row (the plan checks, `assertRoomForApps` and `assertRoomForSource`).
 * A single accept, the bulk add and a Link take 2 and 3 here, up front, in one statement each. The others point here: a find
 * (`writeFound` and the Azure candidate step in `discovery.ts`), [86]'s Azure read, connect and "Link to…"
 * (`azure-sync.ts`), and [87]'s Entra ID read and connect (`entra-sync.ts`).
 *
 * Locks the proposals with these ids, and, when one of them is an Azure candidate, every open Azure candidate (one
 * statement, so a group is never read before it is locked), then the rows the decided ones name. Answers the decided ones by id: the asked ids found in the workspace, and
 * the open Azure candidates in an asked candidate's group. Only these are decided or linked.
 */
export async function lockCandidates(tx: AppDatabase, workspaceId: string, ids: string[]): Promise<Proposal[]> {
  // A proposal's kind never changes, so this unlocked read decides safely whether a group is locked too.
  const asked = await tx.select({kind: proposals.kind}).from(proposals).where(and(eq(proposals.workspaceId, workspaceId), inArray(proposals.id, ids)));
  const isAzureAsked = asked.some((row) => row.kind === PROPOSAL_KIND.azureApp);
  const openAzure = and(eq(proposals.kind, PROPOSAL_KIND.azureApp), eq(proposals.status, PROPOSAL_STATUS.open), isNull(proposals.appId));
  const all = await tx
    .select()
    .from(proposals)
    .where(and(eq(proposals.workspaceId, workspaceId), isAzureAsked ? or(inArray(proposals.id, ids), openAzure) : inArray(proposals.id, ids)))
    .orderBy(asc(proposals.id))
    .for('no key update');
  const groupKeys = new Set(all.filter((row) => ids.includes(row.id) && row.kind === PROPOSAL_KIND.azureApp).map((row) => candidateNameKey(row)));
  const locked = all.filter((row) => ids.includes(row.id) || [...groupKeys].some((key) => isOpenAzureCandidate(row, key)));
  const repositoryKeys = locked.filter((row) => row.kind === PROPOSAL_KIND.repositoryApp).map((row) => row.subjectKey);
  if (repositoryKeys.length > 0) {
    await tx
      .select({id: discoveredRepositories.id})
      .from(discoveredRepositories)
      .where(and(eq(discoveredRepositories.workspaceId, workspaceId), inArray(discoveredRepositories.subjectKey, repositoryKeys)))
      .orderBy(sql`${discoveredRepositories.subjectKey} collate "C"`)
      .for('no key update');
  }
  const resourceIds = locked.filter((row) => AZURE_SUBJECT_KINDS.includes(row.kind)).map((row) => row.subjectKey);
  if (resourceIds.length > 0) {
    await tx
      .select({id: azureResources.id})
      .from(azureResources)
      .where(and(eq(azureResources.workspaceId, workspaceId), inArray(azureResources.resourceId, resourceIds)))
      .orderBy(asc(azureResources.id))
      .for('no key update');
  }
  return locked;
}

/**
 * [87][84] The application a new-app proposal becomes: the active one already there (`isCandidateApp`, the first by name),
 * else a new one owned by `ownerId` (or the decider), with an audit event. The proposal then names it.
 */
async function appForCandidate(tx: AppDatabase, workspaceId: string, proposal: Proposal, values: {kind: string; description?: string | null}, actor: Actor, input: DecisionInput): Promise<string> {
  const active = await tx.select({id: apps.id, name: apps.name}).from(apps).where(activeAppsIn(workspaceId)).orderBy(asc(apps.name), asc(apps.id));
  const existing = active.find((app) => isCandidateApp(proposal, app.name));
  if (existing) {
    await tx.update(proposals).set({appId: existing.id}).where(eq(proposals.id, proposal.id));
    return existing.id;
  }
  const name = candidateAppName(proposal);
  const {id: appId} = await createApp(tx, workspaceId, {name, ...values, ownerId: await ownerFor(tx, workspaceId, name, actor, input)}, undefined, actor);
  await tx.update(proposals).set({appId}).where(eq(proposals.id, proposal.id));
  // [84] One audit event per application added from what a source found.
  await tx.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: new Date(),
    ...actorColumns(actor),
    action: AUDIT_ACTION.appAddedFromSource,
    subjectKind: AUDIT_SUBJECT.app,
    subjectId: appId,
    toValue: SYNC_SOURCE_LABEL[proposal.source],
    note: proposal.evidence,
  });
  return appId;
}

/** The owner a person named, else the active person in People with the decider's email; a 400 when there is neither. */
async function ownerFor(tx: AppDatabase, workspaceId: string, appName: string, actor: Actor, input: DecisionInput): Promise<string> {
  if (input.ownerId !== undefined && input.ownerId !== null) {
    return typeof input.ownerId === 'string' ? input.ownerId : '';
  }
  const [self] = actor.userId
    ? await tx
        .select({id: people.id})
        .from(people)
        .innerJoin(users, eq(users.email, people.email))
        .where(and(eq(people.workspaceId, workspaceId), eq(users.id, actor.userId)))
    : [];
  if (!self) {
    throw new ValidationError(`Say who owns ${appName}: send ownerId, or add yourself to People first`);
  }
  return self.id;
}

/**
 * A person's answer to an open proposal: accept records it (see `ACCEPT`), ignore records nothing; both keep who decided
 * and when. Answering the same again changes nothing; the other answer to a decided proposal is a 400.
 */
export async function decideProposal(db: AppDatabase, workspaceId: string, proposalId: string, decision: unknown, actor: Actor, input: DecisionInput = {}): Promise<ProposalView> {
  if (!(PROPOSAL_DECISIONS as readonly unknown[]).includes(decision)) {
    throw new ValidationError(`decision must be one of: ${PROPOSAL_DECISIONS.join(', ')}`);
  }
  const status = (decision as ProposalDecision) === PROPOSAL_DECISION.accept ? PROPOSAL_STATUS.accepted : PROPOSAL_STATUS.ignored;
  await db.transaction(async (tx) => {
    // Everything it will touch, locked up front (see LOCK ORDER).
    const locked = isUuid(proposalId) ? await lockCandidates(tx, workspaceId, [proposalId]) : [];
    // [84] A single accept of a repository or Azure group meets the add's register check: never joined to an app of its name.
    const row = locked.find((proposal) => proposal.id === proposalId);
    if (status === PROPOSAL_STATUS.accepted && row?.status === PROPOSAL_STATUS.open && LINKING_CANDIDATE_KINDS.includes(row.kind)) {
      await assertNotInRegister(tx, workspaceId, [{name: candidateAppName(row), proposal: row}]);
    }
    await decideLocked(tx, workspaceId, proposalId, locked, status, actor, input);
  });
  return getProposal(db, workspaceId, proposalId);
}

/**
 * Decides one proposal of those `lockCandidates` locked, in the caller's transaction. [84] An Azure candidate is decided
 * with its locked group: one application, accepted or ignored together.
 */
export async function decideLocked(tx: AppDatabase, workspaceId: string, proposalId: string, locked: Proposal[], status: ProposalStatus, actor: Actor, input: DecisionInput): Promise<void> {
  const row = locked.find((proposal) => proposal.id === proposalId);
  if (!row) {
    throw new NotFoundError('Proposal not found');
  }
  if (row.status === status) {
    return;
  }
  if (row.status !== PROPOSAL_STATUS.open) {
    throw new ValidationError(`This proposal was already ${row.status} by ${row.decidedBy}. Refresh the page to see what is still waiting.`);
  }
  const group = groupOf(row, locked);
  if (status === PROPOSAL_STATUS.accepted) {
    await ACCEPT[row.kind](tx, workspaceId, row, actor, input, group);
  }
  await markDecided(tx, workspaceId, group, status, actor);
}

/** The proposals decided with this one: its locked Azure group, or itself. */
function groupOf(row: Proposal, locked: Proposal[]): Proposal[] {
  return row.kind === PROPOSAL_KIND.azureApp ? locked.filter((other) => isOpenAzureCandidate(other, candidateNameKey(row))) : [row];
}

async function markDecided(tx: AppDatabase, workspaceId: string, group: Proposal[], status: ProposalStatus, actor: Actor): Promise<void> {
  await tx
    .update(proposals)
    .set({status, decidedBy: actor.name, decidedByUserId: actor.userId ?? null, decidedByKeyId: actor.keyId, decidedAt: new Date()})
    .where(and(eq(proposals.workspaceId, workspaceId), inArray(proposals.id, group.map((member) => member.id))));
}

/**
 * [84] "Link to ‹App›": a repository or Azure candidate that `lockCandidates` locked, accepted into `app`, the active
 * application of its name (the caller checked the name under the app's row lock). A repository is linked only to an app
 * that holds none, with a token not revoked; an Azure group's every resource is linked, with its environments. Linking
 * the same again changes nothing. Answers the proposals it linked (none on a repeat), for the caller's audit events.
 */
export async function linkLocked(tx: AppDatabase, workspaceId: string, proposalId: string, locked: Proposal[], app: {id: string; name: string}, actor: Actor): Promise<Proposal[]> {
  const row = locked.find((proposal) => proposal.id === proposalId);
  if (!row || !LINKING_CANDIDATE_KINDS.includes(row.kind)) {
    throw new NotFoundError('Candidate not found');
  }
  if (row.status === PROPOSAL_STATUS.accepted && row.appId === app.id) {
    return [];
  }
  if (row.status !== PROPOSAL_STATUS.open) {
    throw new ValidationError(`This row was already ${row.status} by ${row.decidedBy}. Refresh the page to see what is still waiting.`);
  }
  const group = groupOf(row, locked);
  if (row.kind === PROPOSAL_KIND.repositoryApp) {
    const repo = await foundRepositoryOf(tx, workspaceId, row);
    if (repo.revokedAt) {
      throw new ValidationError('The token that found this repository was revoked: add a new one in Settings, then find your applications again.');
    }
    if (!(await linkFoundRepository(tx, workspaceId, repo, app.id))) {
      throw new ConflictError(`${app.name} already has a repository linked`);
    }
    await tx.update(proposals).set({appId: app.id}).where(eq(proposals.id, row.id));
  } else {
    await linkAzureGroup(tx, workspaceId, group, app.id);
  }
  await markDecided(tx, workspaceId, group, PROPOSAL_STATUS.accepted, actor);
  return group;
}

function proposalView(row: typeof proposals.$inferSelect, appName: string | null): ProposalView {
  return {
    id: row.id,
    app: row.appId && appName !== null ? {id: row.appId, name: appName} : null,
    source: row.source,
    sourceLabel: SYNC_SOURCE_LABEL[row.source],
    kind: row.kind,
    subjectName: row.subjectName,
    subjectDetail: row.subjectDetail,
    evidence: row.evidence,
    buildId: row.buildId,
    status: row.status,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    proposedAt: row.proposedAt,
  };
}

export async function getProposal(db: AppDatabase, workspaceId: string, proposalId: string): Promise<ProposalView> {
  const [row] = isUuid(proposalId)
    ? await db
        .select({row: proposals, appName: apps.name})
        .from(proposals)
        .leftJoin(apps, and(eq(apps.id, proposals.appId), eq(apps.workspaceId, proposals.workspaceId)))
        .where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.id, proposalId)))
    : [];
  if (!row) {
    throw new NotFoundError('Proposal not found');
  }
  return proposalView(row.row, row.appName);
}

/** New this week, for active applications: open proposals, the facts recorded, and the notices a deploy resolved. */
export async function listChanges(db: AppDatabase, workspaceId: string, now = new Date()): Promise<ChangesView> {
  const since = new Date(now.getTime() - CHANGES_WINDOW_DAYS * DAY_MS);
  const open = await db
    .select({row: proposals, appName: apps.name})
    .from(proposals)
    .leftJoin(apps, and(eq(apps.id, proposals.appId), eq(apps.workspaceId, proposals.workspaceId)))
    // [87] A new SaaS app's proposal is about no application yet; any other is shown while its app is active.
    // [84] A repository or Azure resource found by "Find my applications" waits in that review instead: a source can list hundreds.
    .where(
      and(
        or(isNull(proposals.appId), activeAppsIn(workspaceId)),
        eq(proposals.workspaceId, workspaceId),
        eq(proposals.status, PROPOSAL_STATUS.open),
        notInArray(proposals.kind, [...LINKING_CANDIDATE_KINDS]),
      ),
    )
    .orderBy(desc(proposals.proposedAt), desc(proposals.createdAt));
  const inWindow = and(activeAppsIn(workspaceId), eq(changeLogEntries.workspaceId, workspaceId), gte(changeLogEntries.occurredAt, since));
  const packageFacts = and(inWindow, sql`${changeLogEntries.kind} <> ${CHANGE_KIND.noticeResolved}`);
  const factColumns = {row: changeLogEntries, appName: apps.name, environment: deployReports.environment};
  const facts = await db
    .select(factColumns)
    .from(changeLogEntries)
    .innerJoin(apps, and(eq(apps.id, changeLogEntries.appId), eq(apps.workspaceId, changeLogEntries.workspaceId)))
    .leftJoin(deployReports, and(eq(deployReports.id, changeLogEntries.deployReportId), eq(deployReports.workspaceId, changeLogEntries.workspaceId)))
    .where(packageFacts)
    .orderBy(desc(changeLogEntries.occurredAt), changeLogEntries.subject)
    .limit(CHANGES_MAX_FACTS);
  const [{factCount}] = await db
    .select({factCount: sql<number>`count(*)::int`})
    .from(changeLogEntries)
    .innerJoin(apps, and(eq(apps.id, changeLogEntries.appId), eq(apps.workspaceId, changeLogEntries.workspaceId)))
    .where(packageFacts);
  const resolved = await db
    .select({...factColumns, notice: notices})
    .from(changeLogEntries)
    .innerJoin(apps, and(eq(apps.id, changeLogEntries.appId), eq(apps.workspaceId, changeLogEntries.workspaceId)))
    .innerJoin(notices, and(eq(notices.id, changeLogEntries.noticeId), eq(notices.workspaceId, changeLogEntries.workspaceId)))
    .leftJoin(deployReports, and(eq(deployReports.id, changeLogEntries.deployReportId), eq(deployReports.workspaceId, changeLogEntries.workspaceId)))
    .where(and(inWindow, eq(changeLogEntries.kind, CHANGE_KIND.noticeResolved)))
    .orderBy(desc(changeLogEntries.occurredAt))
    .limit(CHANGES_MAX_FACTS);
  const latest = [open[0]?.row.proposedAt, facts[0]?.row.occurredAt, resolved[0]?.row.occurredAt].filter((at): at is Date => at instanceof Date);
  return {
    since,
    proposals: open.map(({row, appName}) => proposalView(row, appName)),
    facts: facts.map(factView),
    factCount,
    resolved: resolved.map((row) => ({
      ...factView(row),
      notice: {id: row.notice.id, title: row.notice.title, severity: row.notice.severity as NoticeSeverity, externalId: row.notice.externalId, sourceName: row.notice.sourceName},
    })),
    lastChangeAt: latest.length ? new Date(Math.max(...latest.map((at) => at.getTime()))) : null,
  };
}

function factView({row, appName, environment}: {row: typeof changeLogEntries.$inferSelect; appName: string; environment: string | null}): FactView {
  return {
    id: row.id,
    app: {id: row.appId, name: appName},
    source: row.source,
    sourceLabel: SYNC_SOURCE_LABEL[row.source],
    kind: row.kind,
    subject: row.subject,
    fromValue: row.fromValue,
    toValue: row.toValue,
    buildId: row.buildId,
    environment,
    occurredAt: row.occurredAt,
  };
}

/** [40] The facts of a period for some applications, for the weekly digest's "New this week". */
export async function factsBetween(db: AppDatabase, workspaceId: string, appIds: string[], from: Date, to: Date): Promise<{appId: string; kind: ChangeKind; subject: string; fromValue: string | null; toValue: string | null; buildId: string | null; occurredAt: Date}[]> {
  if (appIds.length === 0) {
    return [];
  }
  return db
    .select({appId: changeLogEntries.appId, kind: changeLogEntries.kind, subject: changeLogEntries.subject, fromValue: changeLogEntries.fromValue, toValue: changeLogEntries.toValue, buildId: changeLogEntries.buildId, occurredAt: changeLogEntries.occurredAt})
    .from(changeLogEntries)
    .where(and(eq(changeLogEntries.workspaceId, workspaceId), inArray(changeLogEntries.appId, appIds), gte(changeLogEntries.occurredAt, from), sql`${changeLogEntries.occurredAt} < ${to.toISOString()}::timestamptz`))
    .orderBy(changeLogEntries.occurredAt, changeLogEntries.subject);
}

/** [40] Open proposals for some applications, for the weekly digest. */
export async function openProposalsFor(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<{appId: string; kind: ProposalKind; subjectName: string; subjectDetail: string | null; evidence: string; proposedAt: Date}[]> {
  if (appIds.length === 0) {
    return [];
  }
  return db
    // `inArray` keeps only proposals of these applications, so app_id is never null here.
    .select({appId: sql<string>`${proposals.appId}`, kind: proposals.kind, subjectName: proposals.subjectName, subjectDetail: proposals.subjectDetail, evidence: proposals.evidence, proposedAt: proposals.proposedAt})
    .from(proposals)
    .where(and(eq(proposals.workspaceId, workspaceId), inArray(proposals.appId, appIds), eq(proposals.status, PROPOSAL_STATUS.open)))
    .orderBy(proposals.proposedAt);
}
