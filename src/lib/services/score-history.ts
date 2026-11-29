import {and, asc, desc, eq, inArray, notExists, sql} from 'drizzle-orm';
import {AUDIT_ACTION, AUDIT_SUBJECT, HEALTH_STATUS, SCORE_CAUSE, SCORE_CHANGE_NOTE_ITEMS, type HealthStatus, type ScoreCause} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {apps, auditEvents, scoreSnapshotDeductions, scoreSnapshots} from '@/lib/db/schema';
import {SYSTEM_ACTOR, actorColumns} from './actor';
import {activeAppsIn} from './app-scope';
import {getAppHealth} from './apps';
import type {AppHealth, Deduction} from './health';
import {errorCode} from './errors';

/**
 * [33] Score history (spec §8 check 24, §9 ScoreSnapshot). After a check or an edit, an
 * app's health is worked out again under a lock on the app, so two follow-ups at once never
 * store the same change twice. When anything about it changed (score, status, coverage,
 * scoring version or the deductions behind it), a snapshot is stored with those deductions.
 * When the score, the status or the deductions changed, an audit event names the cause and
 * what came or went. An app's first snapshot is its baseline: stored, but not news.
 * Snapshots are never rewritten, so a finding that is handled or goes away keeps its rationale.
 */

const CAUSE_LABEL: Record<ScoreCause, string> = {
  [SCORE_CAUSE.dependencyCheck]: 'Dependency check',
  [SCORE_CAUSE.hostingCheck]: 'Hosting check',
  [SCORE_CAUSE.dailyCheck]: 'Daily check',
  [SCORE_CAUSE.appEdit]: 'Application edited',
  [SCORE_CAUSE.dependencyEdit]: 'Dependencies edited',
  [SCORE_CAUSE.hostingEdit]: 'Hosting edited',
  [SCORE_CAUSE.contractEdit]: 'Contract edited',
  [SCORE_CAUSE.scoringChange]: 'Scoring version switched',
  [SCORE_CAUSE.timePassed]: 'Dates passed since the last reading',
  [SCORE_CAUSE.noticeEntered]: 'Notice entered',
  [SCORE_CAUSE.noticeAction]: 'Notice status changed',
  [SCORE_CAUSE.startUp]: 'Re-scored at start-up (a new release can change the rules)',
};

const BASELINE_REASON = 'First score recorded';

const STATUS_WORD: Record<HealthStatus, string> = {
  [HEALTH_STATUS.ok]: 'healthy',
  [HEALTH_STATUS.attention]: 'needs attention',
  [HEALTH_STATUS.critical]: 'critical',
  [HEALTH_STATUS.na]: 'no score',
  [HEALTH_STATUS.stale]: 'stale',
};

export type SnapshotView = {
  id: string;
  score: number | null;
  status: AppHealth['status'];
  coverage: AppHealth['coverage'];
  scoringVersion: AppHealth['scoringVersion'];
  cause: ScoreCause;
  computedAt: Date;
  deductions: Deduction[];
  /** [45] Why it changed from the snapshot before: the cause and what came, went or moved. The first one is the baseline. */
  reason: string;
};

type SnapshotRow = typeof scoreSnapshots.$inferSelect;

const deductionsOf = (health: AppHealth): Deduction[] =>
  Object.values(health.dimensions)
    .flatMap((dimension) => dimension?.deductions ?? [])
    .sort((a, b) => b.points - a.points || a.label.localeCompare(b.label) || a.detail.localeCompare(b.detail));

/** A deduction in full: two findings with the same label (two advisories on one package) stay apart. */
const keyOf = ({dimension, label, detail, points}: Deduction) => [dimension, label, detail, points].join('\u0000');

/** The deductions in `from` that `minus` does not have, counting repeats. */
function without(from: Deduction[], minus: Deduction[]): Deduction[] {
  const left = new Map<string, number>();
  for (const deduction of minus) {
    left.set(keyOf(deduction), (left.get(keyOf(deduction)) ?? 0) + 1);
  }
  return from.filter((deduction) => {
    const count = left.get(keyOf(deduction)) ?? 0;
    left.set(keyOf(deduction), count - 1);
    return count <= 0;
  });
}

type ScoreReading = {score: number | null; status: HealthStatus};

/**
 * "Hosting check: new: X (−25); gone: Y (+3)". When the score stayed the same, a status change
 * is the reason and is named ("status healthy → stale"). A label shared by two findings gets
 * its detail too, so the note always says which one it was.
 */
function changeNote(cause: ScoreCause, last: ScoreReading, next: ScoreReading, came: Deduction[], went: Deduction[], moved: string[] = []): string {
  const all = [...came, ...went];
  const name = (deduction: Deduction) =>
    all.some((other) => other !== deduction && other.label === deduction.label && other.detail !== deduction.detail) ? `${deduction.label} · ${deduction.detail}` : deduction.label;
  // [45] Past the first few, the rest are counted, so the note never reads as the whole story when it is not.
  const list = (items: Deduction[], sign: string) =>
    [
      ...items.slice(0, SCORE_CHANGE_NOTE_ITEMS).map((deduction) => `${name(deduction)} (${sign}${deduction.points})`),
      ...(items.length > SCORE_CHANGE_NOTE_ITEMS ? [`and ${items.length - SCORE_CHANGE_NOTE_ITEMS} more`] : []),
    ].join(', ');
  const parts = [
    ...(last.status !== next.status && last.score === next.score ? [`status ${STATUS_WORD[last.status]} → ${STATUS_WORD[next.status]}`] : []),
    ...(came.length ? [`new: ${list(came, '−')}`] : []),
    ...(went.length ? [`gone: ${list(went, '+')}`] : []),
    ...moved,
  ];
  return parts.length ? `${CAUSE_LABEL[cause]}: ${parts.join('; ')}` : CAUSE_LABEL[cause];
}

async function latestSnapshot(db: AppDatabase, workspaceId: string, appId: string): Promise<SnapshotRow | undefined> {
  const [row] = await db
    .select()
    .from(scoreSnapshots)
    .where(and(eq(scoreSnapshots.workspaceId, workspaceId), eq(scoreSnapshots.appId, appId)))
    // Insert order: the transaction time, then the time recorded within one transaction (never a time a caller passed alone).
    .orderBy(desc(scoreSnapshots.createdAt), desc(scoreSnapshots.computedAt))
    .limit(1);
  return row;
}

async function deductionsAt(db: AppDatabase, snapshotId: string): Promise<Deduction[]> {
  const rows = await db.select().from(scoreSnapshotDeductions).where(eq(scoreSnapshotDeductions.snapshotId, snapshotId)).orderBy(asc(scoreSnapshotDeductions.position));
  return rows.map(({dimension, label, detail, points}) => ({dimension, label, detail, points}));
}

/**
 * Stores a snapshot (and, when the score, status or deductions changed, an audit event) for an
 * active app whose health changed since its last snapshot; returns whether it stored one.
 * Everything happens under a lock on the app, reading the health inside it.
 */
export async function recordScoreChange(db: AppDatabase, workspaceId: string, appId: string, cause: ScoreCause, now = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`score:${appId}`}))`);
    const current = await getAppHealth(tx, workspaceId, appId);
    if (!current || current.isArchived) {
      return false;
    }
    const {health} = current;
    const deductions = deductionsOf(health);
    const last = await latestSnapshot(tx, workspaceId, appId);
    const before = last ? await deductionsAt(tx, last.id) : [];
    // [45] A scoring switch re-weighs the same findings: none of them came or went, so none is listed.
    const isSwitch = last !== undefined && last.scoringVersion !== health.scoringVersion;
    const came = isSwitch ? [] : without(deductions, before);
    const went = isSwitch ? [] : without(before, deductions);
    // [36] Findings that come or go under no score at all (a minor licence deadline on an app nothing checks) are kept in the snapshot, not news.
    const hasScore = last?.score != null || health.score !== null;
    const isNews = last !== undefined && (last.score !== health.score || last.status !== health.status || (hasScore && (came.length > 0 || went.length > 0)));
    const isChange =
      !last ||
      isNews ||
      last.coverageChecked !== health.coverage.checked ||
      last.coverageTotal !== health.coverage.total ||
      last.scoringVersion !== health.scoringVersion;
    if (!isChange) {
      return false;
    }
    const snapshotId = newId();
    await tx.insert(scoreSnapshots).values({
      id: snapshotId,
      workspaceId,
      appId,
      score: health.score,
      status: health.status,
      coverageChecked: health.coverage.checked,
      coverageTotal: health.coverage.total,
      scoringVersion: health.scoringVersion,
      cause,
      computedAt: now,
    });
    if (deductions.length) {
      await tx.insert(scoreSnapshotDeductions).values(deductions.map((deduction, position) => ({id: newId(), workspaceId, snapshotId, position, ...deduction})));
    }
    if (last && isNews) {
      await tx.insert(auditEvents).values({
        id: newId(),
        workspaceId,
        occurredAt: now,
        ...actorColumns(SYSTEM_ACTOR),
        action: AUDIT_ACTION.scoreChanged,
        subjectKind: AUDIT_SUBJECT.app,
        subjectId: appId,
        appId,
        fromValue: last.score === null ? null : String(last.score),
        toValue: health.score === null ? null : String(health.score),
        note: changeNote(cause, last, health, came, went),
      });
    }
    return true;
  });
}

/** The follow-up form: a failure is logged by name and never fails the write or check that triggered it. */
export async function recordScoreChangeSafely(db: AppDatabase, workspaceId: string, appId: string, cause: ScoreCause, now = new Date()): Promise<void> {
  try {
    await recordScoreChange(db, workspaceId, appId, cause, now);
  } catch (error) {
    console.error('Score history failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
}

/**
 * Called first by every edit that can move a score: whatever dates brought since the last
 * reading (an end of support that came overnight) is stored as such, so the edit's own
 * follow-up only names what the edit changed.
 */
export function recordDriftBeforeEdit(db: AppDatabase, workspaceId: string, appId: string): Promise<void> {
  return recordScoreChangeSafely(db, workspaceId, appId, SCORE_CAUSE.timePassed);
}

/**
 * [36] After a route that answers `{ notice }` or `{ match }`: the score of each app the notice
 * concerns, since a notice a person entered is its own finding.
 */
export async function recordNoticeScores(db: AppDatabase, workspaceId: string, body: unknown, cause: ScoreCause): Promise<void> {
  const {notice, match} = body as {notice?: {matches: {app: {id: string}}[]}; match?: {app: {id: string}}};
  const appIds = notice ? notice.matches.map((row) => row.app.id) : match ? [match.app.id] : [];
  for (const appId of appIds) {
    await recordScoreChangeSafely(db, workspaceId, appId, cause);
  }
}

/** Every active app's score, after something that changes them all (the scoring version, the daily check). */
export async function recordWorkspaceScores(db: AppDatabase, workspaceId: string, cause: ScoreCause): Promise<void> {
  const rows = await db.select({id: apps.id}).from(apps).where(activeAppsIn(workspaceId));
  for (const row of rows) {
    await recordScoreChangeSafely(db, workspaceId, row.id, cause, new Date());
  }
}

/**
 * A baseline snapshot for each active app that has none (start-up after a deploy, the demo
 * seed): the score as it already is, with no audit event, so the first real change is
 * explained against it.
 */
export async function recordScoreBaselines(db: AppDatabase, workspaceId: string): Promise<void> {
  const rows = await db
    .select({id: apps.id})
    .from(apps)
    .where(and(activeAppsIn(workspaceId), notExists(db.select({id: scoreSnapshots.id}).from(scoreSnapshots).where(eq(scoreSnapshots.appId, apps.id)))));
  for (const row of rows) {
    await recordScoreChangeSafely(db, workspaceId, row.id, SCORE_CAUSE.dailyCheck, new Date());
  }
}

/** An app's snapshots, oldest first, each with its deductions (`GET /api/apps/:id/score-history`). */
export async function scoreHistory(db: AppDatabase, workspaceId: string, appId: string): Promise<SnapshotView[]> {
  const snapshots = await db
    .select()
    .from(scoreSnapshots)
    .where(and(eq(scoreSnapshots.workspaceId, workspaceId), eq(scoreSnapshots.appId, appId)))
    .orderBy(asc(scoreSnapshots.createdAt), asc(scoreSnapshots.computedAt));
  const ids = snapshots.map((row) => row.id);
  const deductions = ids.length
    ? await db
        .select()
        .from(scoreSnapshotDeductions)
        .where(and(eq(scoreSnapshotDeductions.workspaceId, workspaceId), inArray(scoreSnapshotDeductions.snapshotId, ids)))
        .orderBy(asc(scoreSnapshotDeductions.position))
    : [];
  const views = snapshots.map((row) => ({
    id: row.id,
    score: row.score,
    status: row.status,
    coverage: {checked: row.coverageChecked, total: row.coverageTotal},
    scoringVersion: row.scoringVersion,
    cause: row.cause,
    computedAt: row.computedAt,
    deductions: deductions.filter((deduction) => deduction.snapshotId === row.id).map(({dimension, label, detail, points}) => ({dimension, label, detail, points})),
  }));
  return views.map((view, index) => ({...view, reason: index === 0 ? BASELINE_REASON : historyReason(views[index - 1], view)}));
}

/** The same note as the score change's audit event, plus what else made a snapshot: coverage or the scoring version moving. */
function historyReason(before: Omit<SnapshotView, 'reason'>, after: Omit<SnapshotView, 'reason'>): string {
  const coverage = ({checked, total}: SnapshotView['coverage']) => `${checked} of ${total}`;
  const moved = [
    ...(before.coverage.checked !== after.coverage.checked || before.coverage.total !== after.coverage.total ? [`coverage ${coverage(before.coverage)} → ${coverage(after.coverage)}`] : []),
    ...(before.scoringVersion !== after.scoringVersion ? [`scoring ${before.scoringVersion} → ${after.scoringVersion}`] : []),
  ];
  // A scoring switch re-weighs the same findings: none came or went (as in the audit note).
  const isSwitch = before.scoringVersion !== after.scoringVersion;
  return changeNote(after.cause, before, after, isSwitch ? [] : without(after.deductions, before.deductions), isSwitch ? [] : without(before.deductions, after.deductions), moved);
}
