import {and, desc, eq, gte, inArray, sql} from 'drizzle-orm';
import {
  CHANGE_KIND,
  CHANGES_WINDOW_DAYS,
  PACKAGE_ECOSYSTEM,
  PROPOSAL_DECISION,
  PROPOSAL_DECISIONS,
  PROPOSAL_KIND,
  PROPOSAL_STATUS,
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
import {apps, changeLogEntries, deployReports, notices, proposals} from '@/lib/db/schema';
import {vendorOfPackage} from '@/lib/package-vendors';
import type {Actor} from './actor';
import {activeAppsIn} from './app-scope';
import {acceptAzureProposal} from './azure-resources';
import type {PackageChange} from './dependency-import';
import {NotFoundError, ValidationError} from './errors';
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
  appId: string;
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
  app: {id: string; name: string};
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

/** What accepting each kind of proposal records, with the closest existing model. */
const ACCEPT: Record<ProposalKind, (tx: AppDatabase, workspaceId: string, proposal: typeof proposals.$inferSelect, actor: Actor) => Promise<void>> = {
  /** [44] A relationship to a named service; one already recorded (by hand, since) is kept as it is. */
  [PROPOSAL_KIND.thirdPartyService]: async (tx, workspaceId, proposal, actor) => {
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
  /** [86] The Azure resource is linked to the app; for an environment, the app lists it too. */
  [PROPOSAL_KIND.azureLink]: (tx, workspaceId, proposal) => acceptAzureProposal(tx, workspaceId, proposal, false),
  [PROPOSAL_KIND.azureEnvironment]: (tx, workspaceId, proposal) => acceptAzureProposal(tx, workspaceId, proposal, true),
};

/**
 * A person's answer to an open proposal: accept records it (see `ACCEPT`), ignore records nothing; both keep who decided
 * and when. Answering the same again changes nothing; the other answer to a decided proposal is a 400.
 */
export async function decideProposal(db: AppDatabase, workspaceId: string, proposalId: string, decision: unknown, actor: Actor): Promise<ProposalView> {
  if (!(PROPOSAL_DECISIONS as readonly unknown[]).includes(decision)) {
    throw new ValidationError(`decision must be one of: ${PROPOSAL_DECISIONS.join(', ')}`);
  }
  const status = (decision as ProposalDecision) === PROPOSAL_DECISION.accept ? PROPOSAL_STATUS.accepted : PROPOSAL_STATUS.ignored;
  await db.transaction(async (tx) => {
    const [row] = isUuid(proposalId)
      ? await tx.select().from(proposals).where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.id, proposalId))).for('update')
      : [];
    if (!row) {
      throw new NotFoundError('Proposal not found');
    }
    if (row.status === status) {
      return;
    }
    if (row.status !== PROPOSAL_STATUS.open) {
      throw new ValidationError(`This proposal was already ${row.status} by ${row.decidedBy}`);
    }
    if (status === PROPOSAL_STATUS.accepted) {
      await ACCEPT[row.kind](tx, workspaceId, row, actor);
    }
    await tx
      .update(proposals)
      .set({status, decidedBy: actor.name, decidedByUserId: actor.userId ?? null, decidedByKeyId: actor.keyId, decidedAt: new Date()})
      .where(eq(proposals.id, row.id));
  });
  return getProposal(db, workspaceId, proposalId);
}

function proposalView(row: typeof proposals.$inferSelect, appName: string): ProposalView {
  return {
    id: row.id,
    app: {id: row.appId, name: appName},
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
        .innerJoin(apps, and(eq(apps.id, proposals.appId), eq(apps.workspaceId, proposals.workspaceId)))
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
    .innerJoin(apps, and(eq(apps.id, proposals.appId), eq(apps.workspaceId, proposals.workspaceId)))
    .where(and(activeAppsIn(workspaceId), eq(proposals.workspaceId, workspaceId), eq(proposals.status, PROPOSAL_STATUS.open)))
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
    .select({appId: proposals.appId, kind: proposals.kind, subjectName: proposals.subjectName, subjectDetail: proposals.subjectDetail, evidence: proposals.evidence, proposedAt: proposals.proposedAt})
    .from(proposals)
    .where(and(eq(proposals.workspaceId, workspaceId), inArray(proposals.appId, appIds), eq(proposals.status, PROPOSAL_STATUS.open)))
    .orderBy(proposals.proposedAt);
}
