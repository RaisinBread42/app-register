import {and, desc, eq} from 'drizzle-orm';
import {ASSESSMENT_STATUS, type AssessmentCycleState} from '@/lib/constants';
import {cycleState, nextDueOn} from '@/lib/cima/assessment-cycle';
import type {AppDatabase} from '@/lib/db/client';
import {cimaAssessmentSchedules, cimaAssessments} from '@/lib/db/schema';

export type ScheduleRow = typeof cimaAssessmentSchedules.$inferSelect;
export type AssessmentCycle = {state: AssessmentCycleState; dueOn: string | null; schedule: ScheduleRow | null};

/**
 * [101] T06: where a legal entity stands against its approved assessment schedule on `today` (its own time zone): when
 * the next assessment is due and whether it is overdue. Without an approved schedule the due date is unknown: a gap.
 * The readiness rules ([94] `controlStatus`) read an overdue cycle as overdue annual controls.
 */
export async function assessmentCycle(db: AppDatabase, workspaceId: string, entityId: string, today: string): Promise<AssessmentCycle> {
  const [[schedule], [latest]] = await Promise.all([
    db.select().from(cimaAssessmentSchedules).where(and(eq(cimaAssessmentSchedules.workspaceId, workspaceId), eq(cimaAssessmentSchedules.entityId, entityId))),
    db
      .select({dueOn: cimaAssessments.dueOn})
      .from(cimaAssessments)
      .where(and(eq(cimaAssessments.workspaceId, workspaceId), eq(cimaAssessments.entityId, entityId), eq(cimaAssessments.status, ASSESSMENT_STATUS.approved)))
      .orderBy(desc(cimaAssessments.dueOn))
      .limit(1),
  ]);
  const dueOn = schedule ? nextDueOn(schedule.firstDueOn, latest?.dueOn ?? null) : null;
  return {state: cycleState(dueOn, today), dueOn, schedule: schedule ?? null};
}
