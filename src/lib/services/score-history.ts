import {and, asc, desc, eq, inArray} from 'drizzle-orm';
import {AUDIT_ACTION, AUDIT_SUBJECT, SCORE_CAUSE, SCORE_CHANGE_NOTE_ITEMS, type ScoreCause} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {apps, auditEvents, scoreSnapshotDeductions, scoreSnapshots} from '@/lib/db/schema';
import {SYSTEM_ACTOR} from './actor';
import {activeAppsIn} from './app-scope';
import {getApp} from './apps';
import type {AppHealth, Deduction} from './health';

/**
 * [33] Score history (spec §8 check 24, §9 ScoreSnapshot). After a check or an edit, an
 * app's health is worked out again; when its score, status, coverage or scoring version
 * changed, a snapshot is stored with the deductions behind it, and an audit event names
 * the cause and the deductions that came or went. No change stores nothing. Snapshots
 * are never rewritten, so a finding that is handled or goes away keeps its rationale.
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
};

type SnapshotRow = typeof scoreSnapshots.$inferSelect;

const deductionsOf = (health: AppHealth): Deduction[] =>
  Object.values(health.dimensions)
    .flatMap((dimension) => dimension?.deductions ?? [])
    .sort((a, b) => b.points - a.points || a.label.localeCompare(b.label));

const isSame = (last: SnapshotRow, health: AppHealth) =>
  last.score === health.score &&
  last.status === health.status &&
  last.coverageChecked === health.coverage.checked &&
  last.coverageTotal === health.coverage.total &&
  last.scoringVersion === health.scoringVersion;

const keyOf = (deduction: Pick<Deduction, 'dimension' | 'label'>) => `${deduction.dimension}:${deduction.label}`;

/** "Hosting check: new: X (−25); gone: Y (+3)", naming a few of the deductions that came or went. */
function changeNote(cause: ScoreCause, before: Deduction[], after: Deduction[]): string {
  const had = new Set(before.map(keyOf));
  const has = new Set(after.map(keyOf));
  const came = after.filter((deduction) => !had.has(keyOf(deduction))).slice(0, SCORE_CHANGE_NOTE_ITEMS);
  const went = before.filter((deduction) => !has.has(keyOf(deduction))).slice(0, SCORE_CHANGE_NOTE_ITEMS);
  const parts = [
    ...(came.length ? [`new: ${came.map((deduction) => `${deduction.label} (−${deduction.points})`).join(', ')}`] : []),
    ...(went.length ? [`gone: ${went.map((deduction) => `${deduction.label} (+${deduction.points})`).join(', ')}`] : []),
  ];
  return parts.length ? `${CAUSE_LABEL[cause]}: ${parts.join('; ')}` : CAUSE_LABEL[cause];
}

async function latestSnapshot(db: AppDatabase, workspaceId: string, appId: string): Promise<SnapshotRow | undefined> {
  const [row] = await db
    .select()
    .from(scoreSnapshots)
    .where(and(eq(scoreSnapshots.workspaceId, workspaceId), eq(scoreSnapshots.appId, appId)))
    .orderBy(desc(scoreSnapshots.computedAt), desc(scoreSnapshots.createdAt))
    .limit(1);
  return row;
}

/** Stores a snapshot and an audit event when an active app's score changed; returns whether it did. */
export async function recordScoreChange(db: AppDatabase, workspaceId: string, appId: string, cause: ScoreCause, now = new Date()): Promise<boolean> {
  const app = await getApp(db, workspaceId, appId);
  if (app.archivedAt) {
    return false;
  }
  const {health} = app;
  return db.transaction(async (tx) => {
    const last = await latestSnapshot(tx, workspaceId, appId);
    if (last && isSame(last, health)) {
      return false;
    }
    const before = last
      ? (await tx.select().from(scoreSnapshotDeductions).where(eq(scoreSnapshotDeductions.snapshotId, last.id))).map(({dimension, label, detail, points}) => ({dimension, label, detail, points}))
      : [];
    const deductions = deductionsOf(health);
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
    // The first reading of an app with nothing to score is not news: stored, but no event in the history.
    if (!last && health.score === null) {
      return true;
    }
    await tx.insert(auditEvents).values({
      id: newId(),
      workspaceId,
      occurredAt: now,
      actor: SYSTEM_ACTOR.name,
      actorKeyId: null,
      action: AUDIT_ACTION.scoreChanged,
      subjectKind: AUDIT_SUBJECT.app,
      subjectId: appId,
      appId,
      fromValue: last ? (last.score === null ? null : String(last.score)) : null,
      toValue: health.score === null ? null : String(health.score),
      note: changeNote(cause, before, deductions),
    });
    return true;
  });
}

/** The follow-up form: a failure is logged by name and never fails the write or check that triggered it. */
export async function recordScoreChangeSafely(db: AppDatabase, workspaceId: string, appId: string, cause: ScoreCause, now = new Date()): Promise<void> {
  try {
    await recordScoreChange(db, workspaceId, appId, cause, now);
  } catch (error) {
    console.error('Score history failed', {name: (error as Error | undefined)?.name});
  }
}

/** Every active app's score, after something that changes them all (the scoring version, the daily check). */
export async function recordWorkspaceScores(db: AppDatabase, workspaceId: string, cause: ScoreCause, now = new Date()): Promise<void> {
  const rows = await db.select({id: apps.id}).from(apps).where(activeAppsIn(workspaceId));
  for (const row of rows) {
    await recordScoreChangeSafely(db, workspaceId, row.id, cause, now);
  }
}

/** An app's snapshots, oldest first, each with its deductions. */
export async function scoreHistory(db: AppDatabase, workspaceId: string, appId: string): Promise<SnapshotView[]> {
  const snapshots = await db
    .select()
    .from(scoreSnapshots)
    .where(and(eq(scoreSnapshots.workspaceId, workspaceId), eq(scoreSnapshots.appId, appId)))
    .orderBy(asc(scoreSnapshots.computedAt), asc(scoreSnapshots.createdAt));
  const ids = snapshots.map((row) => row.id);
  const deductions = ids.length
    ? await db.select().from(scoreSnapshotDeductions).where(and(eq(scoreSnapshotDeductions.workspaceId, workspaceId), inArray(scoreSnapshotDeductions.snapshotId, ids))).orderBy(asc(scoreSnapshotDeductions.position))
    : [];
  return snapshots.map((row) => ({
    id: row.id,
    score: row.score,
    status: row.status,
    coverage: {checked: row.coverageChecked, total: row.coverageTotal},
    scoringVersion: row.scoringVersion,
    cause: row.cause,
    computedAt: row.computedAt,
    deductions: deductions.filter((deduction) => deduction.snapshotId === row.id).map(({dimension, label, detail, points}) => ({dimension, label, detail, points})),
  }));
}
