import {and, desc, eq, ne} from 'drizzle-orm';
import {ASSESSMENT_STATUS, type AssessmentCycleState} from '@/lib/constants';
import {cycleState, nextDueOn} from '@/lib/cima/assessment-cycle';
import type {AppDatabase} from '@/lib/db/client';
import {cimaAssessmentSchedules, cimaAssessments} from '@/lib/db/schema';

export type ScheduleRow = typeof cimaAssessmentSchedules.$inferSelect;
export type AssessmentCycle = {state: AssessmentCycleState; dueOn: string | null; schedule: ScheduleRow | null};

/**
 * [101] T06: where a legal entity stands against its approved assessment schedule on `today` (its own time zone): when
 * the cycle in hand is due and whether it is overdue. Without an approved schedule the due date is unknown: a gap.
 * The cycle in hand is the open assessment's, else one the schedule held when it changed while due soon or overdue, else
 * the next on the schedule: a schedule change never moves an open, due-soon or overdue cycle, it applies from the next one.
 * The readiness rules ([94] `controlStatus`) read an overdue cycle as overdue annual controls.
 */
export async function assessmentCycle(db: AppDatabase, workspaceId: string, entityId: string, today: string): Promise<AssessmentCycle> {
  const [[schedule], [latest], [open]] = await Promise.all([
    db.select().from(cimaAssessmentSchedules).where(and(eq(cimaAssessmentSchedules.workspaceId, workspaceId), eq(cimaAssessmentSchedules.entityId, entityId))),
    db
      .select({dueOn: cimaAssessments.dueOn})
      .from(cimaAssessments)
      .where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId), eq(cimaAssessments.status, ASSESSMENT_STATUS.approved)))
      .orderBy(desc(cimaAssessments.dueOn))
      .limit(1),
    db
      .select({dueOn: cimaAssessments.dueOn})
      .from(cimaAssessments)
      .where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId), ne(cimaAssessments.status, ASSESSMENT_STATUS.approved))),
  ]);
  if (!schedule) {
    return {state: cycleState(null, today), dueOn: null, schedule: null};
  }
  const latestDueOn = latest?.dueOn ?? null;
  const isHeld = schedule.heldDueOn !== null && (latestDueOn === null || schedule.heldDueOn > latestDueOn);
  const dueOn = open?.dueOn ?? (isHeld ? schedule.heldDueOn : null) ?? nextDueOn(schedule.firstDueOn, latestDueOn);
  return {state: cycleState(dueOn, today), dueOn, schedule};
}
