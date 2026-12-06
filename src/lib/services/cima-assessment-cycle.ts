import {and, desc, eq, gte, ne} from 'drizzle-orm';
import {ASSESSMENT_STATUS, AUDIT_ACTION, AUDIT_SUBJECT, SCHEDULE_BOARD_PACK_FIELD, type AssessmentCycleState} from '@/lib/constants';
import {cycleState, monthEndOf, nextDueOn} from '@/lib/cima/assessment-cycle';
import {todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {auditEvents, cimaAssessmentSchedules, cimaAssessments, cimaBoardDecisions} from '@/lib/db/schema';
import {addDaysIso} from '@/lib/notice-alerts';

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

/** "2027-03" of "2027-03-31": the month a date falls in. */
const monthOf = (isoDate: string) => isoDate.slice(0, 7);

/**
 * When the monthly board pack was last switched on: the latest change of it to on in the schedule's history (which also
 * records the schedule's first approval), else when the schedule was first approved. Months before it are not owed.
 */
async function boardPackOnSince(db: AppDatabase, workspaceId: string, entityId: string, approvedAt: Date): Promise<Date> {
  const [switchedOn] = await db
    .select({occurredAt: auditEvents.occurredAt})
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        eq(auditEvents.subjectId, entityId),
        eq(auditEvents.subjectKind, AUDIT_SUBJECT.legalEntity),
        eq(auditEvents.action, AUDIT_ACTION.assessmentScheduleSet),
        eq(auditEvents.note, SCHEDULE_BOARD_PACK_FIELD),
        eq(auditEvents.toValue, String(true)),
      ),
    )
    .orderBy(desc(auditEvents.seq))
    .limit(1);
  return switchedOn?.occurredAt ?? approvedAt;
}

/**
 * [101] AC4, [102] T11: the monthly board pack's due date on `today`, one rule for the Assessment tab and the calendar so
 * they never disagree. It is the month end of the oldest month no board decision covers, counted from the month the pack
 * was last switched on (with no schedule yet, this month): an unreported month stays owed, so a date before `today` is
 * overdue, and months while the pack was switched off are not owed. Null while the schedule has the pack off.
 */
export async function boardPackDueOn(db: AppDatabase, workspaceId: string, entityId: string, schedule: ScheduleRow | null, timeZone: string, today: string): Promise<string | null> {
  if (schedule && !schedule.hasMonthlyBoardPack) {
    return null;
  }
  const since = schedule ? todayIn(timeZone, await boardPackOnSince(db, workspaceId, entityId, schedule.createdAt)) : today;
  const rows = await db
    .select({decidedOn: cimaBoardDecisions.decidedOn})
    .from(cimaBoardDecisions)
    .where(and(eq(cimaBoardDecisions.workspaceId, workspaceId), eq(cimaBoardDecisions.entityId, entityId), gte(cimaBoardDecisions.decidedOn, `${monthOf(since)}-01`)));
  const reported = new Set(rows.map((row) => monthOf(row.decidedOn)));
  let monthEnd = monthEndOf(since);
  while (reported.has(monthOf(monthEnd))) {
    monthEnd = monthEndOf(addDaysIso(monthEnd, 1));
  }
  return monthEnd;
}
