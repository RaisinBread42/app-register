import {and, asc, desc, eq, gte, ne} from 'drizzle-orm';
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
/** The last day of the month after the one `monthEnd` ends. */
const nextMonthEnd = (monthEnd: string) => monthEndOf(addDaysIso(monthEnd, 1));

type BoardPackSwitch = {at: Date; isOn: boolean};

/**
 * Each time the monthly board pack was switched on or off, oldest first, from the schedule's history (which records the
 * schedule's first approval too); without any, it has stood as the schedule has it since the schedule was approved.
 */
async function boardPackSwitches(db: AppDatabase, workspaceId: string, entityId: string, schedule: ScheduleRow): Promise<BoardPackSwitch[]> {
  const rows = await db
    .select({at: auditEvents.occurredAt, toValue: auditEvents.toValue})
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        eq(auditEvents.subjectId, entityId),
        eq(auditEvents.subjectKind, AUDIT_SUBJECT.legalEntity),
        eq(auditEvents.action, AUDIT_ACTION.assessmentScheduleSet),
        eq(auditEvents.note, SCHEDULE_BOARD_PACK_FIELD),
      ),
    )
    .orderBy(asc(auditEvents.seq));
  return rows.length > 0 ? rows.map((row) => ({at: row.at, isOn: row.toValue === String(true)})) : [{at: schedule.createdAt, isOn: schedule.hasMonthlyBoardPack}];
}

/**
 * The months that ended before `today` with the pack on, oldest first: the switch's setting at a month's last moment, in
 * the entity's time zone, decides that month. Later switches never change a month already ended.
 */
function monthsEndedOn(switches: BoardPackSwitch[], timeZone: string, today: string): string[] {
  const changes = switches.map((change) => ({day: todayIn(timeZone, change.at), isOn: change.isOn}));
  const months: string[] = [];
  let isOn = false;
  let next = 0;
  for (let monthEnd = monthEndOf(changes[0]?.day ?? today); monthEnd < today; monthEnd = nextMonthEnd(monthEnd)) {
    while (next < changes.length && changes[next].day <= monthEnd) {
      isOn = changes[next].isOn;
      next += 1;
    }
    if (isOn) {
      months.push(monthOf(monthEnd));
    }
  }
  return months;
}

/**
 * [101] AC4, [102] T11: the monthly board packs due on `today`, as their month ends, oldest first: one rule for the
 * Assessment tab and the calendar, so they never disagree. A month is owed when the pack was on at its month end (in the
 * entity's time zone) and no board decision is recorded in it: it stays owed, overdue, whatever is switched later, until
 * a decision covers it. Switching off and on again within a month leaves it on at the month end, so the month is owed;
 * a month the pack is switched off in and stays off through its end is not. While the pack is on, the next pack not yet
 * due follows the owed months (this month's, or next month's once this month is reported); switching it off drops only
 * that one, so the owed months stay listed, overdue. With no schedule yet the product default is on from this month.
 */
export async function boardPacksDue(db: AppDatabase, workspaceId: string, entityId: string, schedule: ScheduleRow | null, timeZone: string, today: string): Promise<string[]> {
  const months = schedule ? monthsEndedOn(await boardPackSwitches(db, workspaceId, entityId, schedule), timeZone, today) : [];
  const rows = await db
    .select({decidedOn: cimaBoardDecisions.decidedOn})
    .from(cimaBoardDecisions)
    .where(and(eq(cimaBoardDecisions.workspaceId, workspaceId), eq(cimaBoardDecisions.entityId, entityId), gte(cimaBoardDecisions.decidedOn, `${months[0] ?? monthOf(today)}-01`)));
  const reported = new Set(rows.map((row) => monthOf(row.decidedOn)));
  const owed = months.filter((month) => !reported.has(month)).map((month) => monthEndOf(`${month}-01`));
  if (schedule && !schedule.hasMonthlyBoardPack) {
    return owed;
  }
  let upcoming = monthEndOf(today);
  while (reported.has(monthOf(upcoming))) {
    upcoming = nextMonthEnd(upcoming);
  }
  return [...owed, upcoming];
}
