import {eq} from 'drizzle-orm';
import {AUDIT_ACTION, AUDIT_SUBJECT, DEFAULT_SCORING_VERSION, SCORING_APPROVAL_NOTE_MAX_LENGTH, SCORING_VERSION, SCORING_VERSIONS, type ScoringVersion} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, workspaces} from '@/lib/db/schema';
import {actorColumns, type Actor} from './actor';
import {ValidationError} from './errors';
import {atMost, optionalText} from './validation';

/**
 * [32] Which health scoring a workspace shows (docs/product/scoring.md). v1 is the
 * default; v2 needs a stakeholder's approval before it is turned on in UAT or PROD, so
 * switching to it takes a note saying who approved it, kept in the audit history.
 */
export async function getScoringVersion(db: AppDatabase, workspaceId: string): Promise<ScoringVersion> {
  const [row] = await db.select({version: workspaces.scoringVersion}).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row?.version ?? DEFAULT_SCORING_VERSION;
}

/**
 * Switches the workspace's scoring and records who did it, from what to what, with the
 * note. Choosing the version already in use changes nothing (so a repeat is harmless).
 * Every score is worked out again when it is next read; nothing stored changes.
 */
export async function setScoringVersion(db: AppDatabase, workspaceId: string, input: {version?: unknown; note?: unknown}, actor: Actor, now = new Date()): Promise<ScoringVersion> {
  const version = SCORING_VERSIONS.find((candidate) => candidate === input.version);
  if (!version) {
    throw new ValidationError(`version: choose ${SCORING_VERSIONS.join(' or ')}`);
  }
  const text = optionalText(input.note, 'note');
  const note = text ? atMost(text, SCORING_APPROVAL_NOTE_MAX_LENGTH, 'note') : null;
  if (version === SCORING_VERSION.v2 && !note) {
    throw new ValidationError('Approval: say who approved scoring v2, and when (spec: it needs a stakeholder approval first)');
  }
  return db.transaction(async (tx) => {
    // [46] Two switches at once wait for each other, so the second sees the first and records nothing.
    await tx.select({id: workspaces.id}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
    const current = await getScoringVersion(tx, workspaceId);
    if (current === version) {
      return version;
    }
    await tx.update(workspaces).set({scoringVersion: version}).where(eq(workspaces.id, workspaceId));
    await tx.insert(auditEvents).values({
      id: newId(),
      workspaceId,
      occurredAt: now,
      ...actorColumns(actor),
      action: AUDIT_ACTION.scoringChanged,
      subjectKind: AUDIT_SUBJECT.workspace,
      subjectId: workspaceId,
      fromValue: current,
      toValue: version,
      note,
    });
    return version;
  });
}
