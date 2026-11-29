import {eq} from 'drizzle-orm';
import {AUDIT_ACTION, AUDIT_SUBJECT, SETTING_STATE} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, workspaces} from '@/lib/db/schema';
import {actorColumns, type Actor} from './actor';
import {ValidationError} from './errors';

/**
 * [46] Whether long notices show a generated summary (spec §3 P2; off by default). The summary is worked out when a
 * notice is read and never stored, so turning it on or off changes no notice, match or score.
 */
export async function areNoticeSummariesEnabled(db: AppDatabase, workspaceId: string): Promise<boolean> {
  const [row] = await db.select({isEnabled: workspaces.noticeSummariesEnabled}).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row?.isEnabled ?? false;
}

const stateOf = (isEnabled: boolean) => (isEnabled ? SETTING_STATE.on : SETTING_STATE.off);

/** Turns them on or off, with an audit event. Choosing what is already set changes nothing, so a repeat is harmless. */
export async function setNoticeSummaries(db: AppDatabase, workspaceId: string, input: {isEnabled?: unknown}, actor: Actor, now = new Date()): Promise<boolean> {
  if (typeof input.isEnabled !== 'boolean') {
    throw new ValidationError('isEnabled: true or false');
  }
  const isEnabled = input.isEnabled;
  return db.transaction(async (tx) => {
    // Two changes at once wait for each other, so the second sees the first and records nothing.
    await tx.select({id: workspaces.id}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
    const current = await areNoticeSummariesEnabled(tx, workspaceId);
    if (current === isEnabled) {
      return isEnabled;
    }
    await tx.update(workspaces).set({noticeSummariesEnabled: isEnabled}).where(eq(workspaces.id, workspaceId));
    await tx.insert(auditEvents).values({
      id: newId(),
      workspaceId,
      occurredAt: now,
      ...actorColumns(actor),
      action: AUDIT_ACTION.noticeSummariesChanged,
      subjectKind: AUDIT_SUBJECT.workspace,
      subjectId: workspaceId,
      fromValue: stateOf(current),
      toValue: stateOf(isEnabled),
    });
    return isEnabled;
  });
}
