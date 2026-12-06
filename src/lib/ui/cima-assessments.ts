import {
  ASSESSMENT_CYCLE_STATE,
  ASSESSMENT_DOCUMENT_PURPOSE,
  ASSESSMENT_DOCUMENT_PURPOSES,
  ASSESSMENT_GAP,
  ASSESSMENT_STATUS,
  ATTESTATION_RESULT,
  ATTESTATION_RESULTS,
  BOARD_ACTION_GAP,
  BOARD_ACTION_STATUS,
  CIMA_TAB,
  CONTROL_STATUS,
  READINESS_LEVEL,
  cimaEntityRoute,
  type AssessmentDocumentPurpose,
  type AssessmentGap,
  type AssessmentStatus,
  type AttestationResult,
  type BoardActionGap,
  type BoardActionStatus,
  type ReadinessLevel,
} from '@/lib/constants';
import type {AssessmentSignals} from '@/lib/cima/readiness';
import {daysBetween} from '@/lib/contract-dates';
import type {AssessmentRegister, BoardAction, ControlReadiness} from './api-client';
import {formatDate} from './register-view';

/** [101] Words for the Assessment & board tab and the Overview. They say what is recorded and what is missing; they never judge the entity. */

type Tone = 'success' | 'warning' | 'error' | 'accent' | 'neutral';
const NO_OWNER = 'No accountable owner';
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export const ASSESSMENT_STATUS_LABEL: Record<AssessmentStatus, string> = {
  [ASSESSMENT_STATUS.draft]: 'Draft',
  [ASSESSMENT_STATUS.submitted]: 'Submitted for approval',
  [ASSESSMENT_STATUS.approved]: 'Approved',
};
export const ASSESSMENT_STATUS_TONE: Record<AssessmentStatus, Tone> = {
  [ASSESSMENT_STATUS.draft]: 'warning',
  [ASSESSMENT_STATUS.submitted]: 'accent',
  [ASSESSMENT_STATUS.approved]: 'success',
};

export const ATTESTATION_RESULT_LABEL: Record<AttestationResult, string> = {
  [ATTESTATION_RESULT.satisfied]: 'Satisfied',
  [ATTESTATION_RESULT.partiallySatisfied]: 'Partly satisfied',
  [ATTESTATION_RESULT.notSatisfied]: 'Not satisfied',
};
export const ATTESTATION_RESULT_TONE: Record<AttestationResult, Tone> = {
  [ATTESTATION_RESULT.satisfied]: 'success',
  [ATTESTATION_RESULT.partiallySatisfied]: 'warning',
  [ATTESTATION_RESULT.notSatisfied]: 'error',
};
export const ATTESTATION_RESULT_OPTIONS = ATTESTATION_RESULTS.map((value) => ({value, label: ATTESTATION_RESULT_LABEL[value]}));

export const DOCUMENT_PURPOSE_LABEL: Record<AssessmentDocumentPurpose, string> = {
  [ASSESSMENT_DOCUMENT_PURPOSE.policy]: 'Policy document',
  [ASSESSMENT_DOCUMENT_PURPOSE.riskAppetite]: 'Risk appetite statement',
  [ASSESSMENT_DOCUMENT_PURPOSE.independentAssurance]: 'Independent assurance',
  [ASSESSMENT_DOCUMENT_PURPOSE.externalAssessment]: 'External assessment',
};
export const DOCUMENT_PURPOSE_OPTIONS = ASSESSMENT_DOCUMENT_PURPOSES.map((value) => ({value, label: DOCUMENT_PURPOSE_LABEL[value]}));

export const ASSESSMENT_GAP_LABEL: Record<AssessmentGap, string> = {
  [ASSESSMENT_GAP.pendingApplicability]: 'Controls still to decide whether they apply',
  [ASSESSMENT_GAP.unattested]: 'Applicable controls not attested',
  [ASSESSMENT_GAP.policyDocument]: 'No policy document',
  [ASSESSMENT_GAP.riskAppetite]: 'No risk appetite',
  [ASSESSMENT_GAP.personnel]: 'No responsible personnel',
  [ASSESSMENT_GAP.independentAssurance]: 'No independent assurance',
};

export const BOARD_ACTION_STATUS_LABEL: Record<BoardActionStatus, string> = {
  [BOARD_ACTION_STATUS.open]: 'Open',
  [BOARD_ACTION_STATUS.completed]: 'Completed, to verify',
  [BOARD_ACTION_STATUS.verified]: 'Verified',
};
export const BOARD_ACTION_GAP_LABEL: Record<BoardActionGap, string> = {
  [BOARD_ACTION_GAP.owner]: NO_OWNER,
  [BOARD_ACTION_GAP.dueDate]: 'No due date',
  [BOARD_ACTION_GAP.overdue]: 'Past its due date',
};

export const READINESS_LEVEL_LABEL: Record<ReadinessLevel, string> = {
  [READINESS_LEVEL.red]: 'Red: overdue or failed',
  [READINESS_LEVEL.amber]: 'Amber: gaps to close',
  [READINESS_LEVEL.green]: 'Green: every applicable control verified',
};
export const READINESS_LEVEL_TONE: Record<ReadinessLevel, Tone> = {
  [READINESS_LEVEL.red]: 'error',
  [READINESS_LEVEL.amber]: 'warning',
  [READINESS_LEVEL.green]: 'success',
};

/** Where the entity stands against its schedule, in a sentence. No schedule is a gap, never "nothing due". */
export function cycleLine(register: AssessmentRegister): string {
  const {state, dueOn} = register.cycle;
  if (state === ASSESSMENT_CYCLE_STATE.notScheduled || dueOn === null) {
    return 'No assessment schedule yet: the compliance owner sets and approves one.';
  }
  if (state === ASSESSMENT_CYCLE_STATE.overdue) {
    return `The annual assessment due on ${formatDate(dueOn)} is overdue: ${plural(daysBetween(dueOn, register.today), 'day', 'days')} late.`;
  }
  return `The next annual assessment is due on ${formatDate(dueOn)}${state === ASSESSMENT_CYCLE_STATE.dueSoon ? `, in ${plural(daysBetween(register.today, dueOn), 'day', 'days')}` : ''}.`;
}

/** The board packs overdue (a month end passed with no board decision in that month): how many, from the earliest; null when none is. */
function packsOverdueLine({monthlyBoardPackDueOn: dueOn, monthlyBoardPacksOverdue: overdue}: AssessmentRegister): string | null {
  if (dueOn === null || overdue === 0) {
    return null;
  }
  return overdue > 1
    ? `Overdue: ${overdue} monthly packs have no board decision recorded in their month, the earliest due ${formatDate(dueOn)}`
    : `Overdue: the pack due ${formatDate(dueOn)} has no board decision recorded in its month`;
}

/** The monthly board pack on the schedule: off or on, and any overdue (switching it off never hides one), else when the next is due. */
export function boardPackLine(register: AssessmentRegister): {label: string; isOverdue: boolean} {
  const dueOn = register.monthlyBoardPackDueOn;
  const overdue = packsOverdueLine(register);
  if (register.schedule?.hasMonthlyBoardPack === false || dueOn === null) {
    return overdue ? {label: `Off. ${overdue}`, isOverdue: true} : {label: 'Off', isOverdue: false};
  }
  return overdue ? {label: overdue, isOverdue: true} : {label: `On (a product default, not a CIMA filing): next due ${formatDate(dueOn)}`, isOverdue: false};
}

/** Every board action still open (completed ones wait to be verified), the overdue first. */
export function openBoardActions(register: AssessmentRegister): (BoardAction & {decisionTitle: string})[] {
  const actions = register.decisions.flatMap((decision) => decision.actions.filter((action) => action.isOpen).map((action) => ({...action, decisionTitle: decision.title})));
  const isOverdue = (action: BoardAction) => action.gaps.includes(BOARD_ACTION_GAP.overdue);
  return [...actions.filter(isOverdue), ...actions.filter((action) => !isOverdue(action))];
}

/** T06: what the annual assessment and the board add to the readiness colour: the cycle, the latest approved assessment's results and any board action past due. */
export function assessmentSignals(register: AssessmentRegister): AssessmentSignals {
  const latest = register.assessments.find((assessment) => assessment.id === register.latestApproved?.id);
  return {
    cycle: register.cycle.state,
    latestResults: latest?.attestations.map((attestation) => attestation.result) ?? [],
    hasOverdueBoardAction: openBoardActions(register).some((action) => action.gaps.includes(BOARD_ACTION_GAP.overdue)),
  };
}

export type AssessmentStep = {label: string; href: string};

/** The next step on the annual assessment for someone who records it: continue the draft in hand, or start the cycle once it is due soon. None otherwise. */
export function nextAssessmentStep(entityId: string, register: AssessmentRegister): AssessmentStep | null {
  const href = cimaEntityRoute(entityId, CIMA_TAB.assessment);
  const open = register.assessments.find((assessment) => assessment.status !== ASSESSMENT_STATUS.approved);
  if (open) {
    return open.status === ASSESSMENT_STATUS.draft ? {label: 'Continue the assessment', href} : null;
  }
  const isDue = register.cycle.state === ASSESSMENT_CYCLE_STATE.dueSoon || register.cycle.state === ASSESSMENT_CYCLE_STATE.overdue;
  return isDue ? {label: 'Start the assessment', href} : null;
}

export const ATTENTION_REASON = {
  assessmentOverdue: 'assessment_overdue',
  boardPackOverdue: 'board_pack_overdue',
  actionOverdue: 'action_overdue',
  missingEvidence: 'missing_evidence',
  noSchedule: 'no_schedule',
} as const;
export type AttentionReason = (typeof ATTENTION_REASON)[keyof typeof ATTENTION_REASON];
export const ATTENTION_REASON_LABEL: Record<AttentionReason, {label: string; tone: 'error' | 'warning'}> = {
  [ATTENTION_REASON.assessmentOverdue]: {label: 'Overdue', tone: 'error'},
  [ATTENTION_REASON.boardPackOverdue]: {label: 'Overdue', tone: 'error'},
  [ATTENTION_REASON.actionOverdue]: {label: 'Overdue', tone: 'error'},
  [ATTENTION_REASON.missingEvidence]: {label: 'Missing', tone: 'warning'},
  [ATTENTION_REASON.noSchedule]: {label: 'Not set', tone: 'warning'},
};
export type AttentionItem = {key: string; reason: AttentionReason; title: string; detail: string; step: string; href: string};

/**
 * AC3: what needs attention on the Overview after any urgent incident, loudest first: an overdue assessment, overdue
 * monthly board packs ([102], on or switched off), overdue board actions, controls missing evidence, then a missing schedule once a control pack is active. Each names the one
 * step that deals with it.
 */
export function attentionItems(entityId: string, register: AssessmentRegister, readiness: ControlReadiness, hasActivePack: boolean): AttentionItem[] {
  const assessmentTab = cimaEntityRoute(entityId, CIMA_TAB.assessment);
  const items: AttentionItem[] = [];
  if (register.cycle.state === ASSESSMENT_CYCLE_STATE.overdue) {
    items.push({key: 'assessment', reason: ATTENTION_REASON.assessmentOverdue, title: 'Annual assessment overdue', detail: cycleLine(register), step: 'Open the assessment', href: assessmentTab});
  }
  const boardPack = boardPackLine(register);
  if (boardPack.isOverdue) {
    items.push({key: 'board-pack', reason: ATTENTION_REASON.boardPackOverdue, title: 'Monthly board pack overdue', detail: boardPack.label, step: 'Review board decisions', href: assessmentTab});
  }
  for (const action of openBoardActions(register).filter((row) => row.gaps.includes(BOARD_ACTION_GAP.overdue))) {
    items.push({
      key: action.id,
      reason: ATTENTION_REASON.actionOverdue,
      title: `Board action overdue: ${action.title}`,
      detail: `Due ${formatDate(action.dueOn ?? '')} · ${action.owner?.name ?? NO_OWNER} · from “${action.decisionTitle}”`,
      step: 'Review board actions',
      href: assessmentTab,
    });
  }
  const missing = readiness.byStatus[CONTROL_STATUS.missingEvidence] + readiness.byStatus[CONTROL_STATUS.staleEvidence];
  if (missing > 0) {
    items.push({
      key: 'evidence',
      reason: ATTENTION_REASON.missingEvidence,
      title: `${plural(missing, 'applicable control has', 'applicable controls have')} missing or stale evidence`,
      detail: 'A control is verified only with current evidence a person has reviewed.',
      step: 'Review controls',
      href: cimaEntityRoute(entityId, CIMA_TAB.controls),
    });
  }
  if (hasActivePack && register.cycle.state === ASSESSMENT_CYCLE_STATE.notScheduled) {
    items.push({key: 'schedule', reason: ATTENTION_REASON.noSchedule, title: 'No annual assessment schedule', detail: cycleLine(register), step: 'Open the schedule', href: assessmentTab});
  }
  return items;
}

export type ComingUpItem = {key: string; date: string; title: string; detail: string};

/** AC3, AC4: the dates coming up, soonest first: the annual assessment, the monthly board pack (when on) and open board actions, none yet late. */
export function comingUp(register: AssessmentRegister): ComingUpItem[] {
  const items: ComingUpItem[] = [];
  if (register.cycle.dueOn && register.cycle.state !== ASSESSMENT_CYCLE_STATE.overdue) {
    items.push({key: 'assessment', date: register.cycle.dueOn, title: 'Annual cybersecurity assessment', detail: 'On the approved schedule'});
  }
  if (register.monthlyBoardPackDueOn && register.monthlyBoardPackDueOn >= register.today) {
    items.push({key: 'board-pack', date: register.monthlyBoardPackDueOn, title: 'Monthly board pack', detail: 'A product default, not a CIMA filing'});
  }
  for (const action of openBoardActions(register).filter((row) => row.dueOn && !row.gaps.includes(BOARD_ACTION_GAP.overdue))) {
    items.push({key: action.id, date: action.dueOn ?? '', title: `Board action: ${action.title}`, detail: action.owner?.name ?? NO_OWNER});
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/** One fresh Idempotency-Key per step of each row: a retry of a step sends the same key. */
export const ASSESSMENT_STEPS = ['edit', 'submit', 'return', 'approve'] as const;
export const BOARD_ACTION_STEPS = ['complete', 'verify'] as const;
export type AssessmentKeys = Record<(typeof ASSESSMENT_STEPS)[number], string>;
export type BoardActionKeys = Record<(typeof BOARD_ACTION_STEPS)[number], string>;
