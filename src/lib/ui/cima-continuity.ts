import {
  CONTINUITY_GAP,
  DISPOSAL_METHOD,
  DISPOSAL_METHODS,
  EXERCISE_RESULT,
  EXIT_TASK_KIND,
  EXIT_TASK_KINDS,
  MINUTES_PER_HOUR,
  type ContinuityGap,
  type DisposalMethod,
  type ExerciseResult,
  type ExitTaskKind,
} from '@/lib/constants';
import type {ContinuityPlan, ExitTask} from './api-client';

/** [104] The Continuity tab's labels. Unknown is never a pass, and nothing here says a plan meets a rule. */

type Tone = 'success' | 'warning' | 'error' | 'neutral';

export const CONTINUITY_GAP_LABEL: Record<ContinuityGap, string> = {
  [CONTINUITY_GAP.owner]: 'No accountable owner',
  [CONTINUITY_GAP.planDocument]: 'No plan document',
  [CONTINUITY_GAP.noApps]: 'No critical apps linked',
  [CONTINUITY_GAP.objectives]: 'An app has no RTO or RPO',
  [CONTINUITY_GAP.backups]: 'Backups not described',
  [CONTINUITY_GAP.backupEvidence]: 'No backup evidence',
  [CONTINUITY_GAP.providerRecovery]: 'No recovery evidence from a provider',
  [CONTINUITY_GAP.alternative]: 'No alternative to a provider',
  [CONTINUITY_GAP.exitPlan]: 'No exit plan for a provider',
  [CONTINUITY_GAP.untested]: 'An app has never been tested',
  [CONTINUITY_GAP.testFailed]: 'A latest test failed',
  [CONTINUITY_GAP.testUnknown]: 'A latest test result is unknown',
  [CONTINUITY_GAP.exerciseOverdue]: 'An exercise is overdue',
};

/** A failed or overdue test is an error; anything else missing is a warning. */
export const continuityGapTone = (gap: ContinuityGap): Tone => (gap === CONTINUITY_GAP.testFailed || gap === CONTINUITY_GAP.exerciseOverdue ? 'error' : 'warning');

export const EXERCISE_RESULT_LABEL: Record<ExerciseResult, string> = {
  [EXERCISE_RESULT.pass]: 'Passed',
  [EXERCISE_RESULT.fail]: 'Failed',
  [EXERCISE_RESULT.unknown]: 'Unknown',
};
export const EXERCISE_RESULT_TONE: Record<ExerciseResult, Tone> = {
  [EXERCISE_RESULT.pass]: 'success',
  [EXERCISE_RESULT.fail]: 'error',
  [EXERCISE_RESULT.unknown]: 'warning',
};
/** An app nobody has tested: a gap, never a pass. */
export const NEVER_TESTED = 'Never tested';

export const EXIT_TASK_KIND_LABEL: Record<ExitTaskKind, string> = {
  [EXIT_TASK_KIND.exitStep]: 'Exit step',
  [EXIT_TASK_KIND.dataDisposal]: 'Data return or destruction',
};
export const EXIT_TASK_KIND_OPTIONS = EXIT_TASK_KINDS.map((value) => ({value, label: EXIT_TASK_KIND_LABEL[value]}));

export const DISPOSAL_METHOD_LABEL: Record<DisposalMethod, string> = {
  [DISPOSAL_METHOD.returned]: 'Returned to the entity',
  [DISPOSAL_METHOD.destroyed]: 'Destroyed by the provider',
};
export const DISPOSAL_METHOD_OPTIONS = DISPOSAL_METHODS.map((value) => ({value, label: DISPOSAL_METHOD_LABEL[value]}));

/** Whether the app was recovered, as the result form asks it. */
export const RECOVERED = {yes: 'yes', no: 'no'} as const;
export const RECOVERED_OPTIONS = [
  {value: RECOVERED.yes, label: 'Yes, it was recovered'},
  {value: RECOVERED.no, label: 'No, it was not recovered'},
];

/** Minutes as hours and minutes: "5 h 0 min", "45 min"; null is not measured, which is unknown. */
export function minutesLabel(minutes: number | null): string {
  if (minutes === null) {
    return 'Not measured';
  }
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return hours === 0 ? `${minutes} min` : `${hours} h ${minutes % MINUTES_PER_HOUR} min`;
}

export const hoursLabel = (hours: number | null, objective: string) => (hours === null ? `No ${objective}` : `${hours} h`);

/** One Idempotency-Key per step of a plan (and per provider of it), made when the page renders: a retry sends the same key. */
export type PlanKeys = {edit: string; schedule: string; providers: Record<string, string>};
export type ContinuityKeys = {add: string; addTask: string; plans: Record<string, PlanKeys>; exercises: Record<string, string>; tasks: Record<string, string>};

/** The tab's headline: what is uncovered or has gaps first, never "all clear" while anything is unknown. */
export function continuityHeadline(plans: ContinuityPlan[], uncoveredApps: number, openTasks: ExitTask[]): string {
  const withGaps = plans.filter((plan) => plan.gaps.length > 0).length;
  const parts = [
    uncoveredApps > 0 ? `${uncoveredApps} critical ${uncoveredApps === 1 ? 'app is' : 'apps are'} in no plan` : null,
    withGaps > 0 ? `${withGaps} ${withGaps === 1 ? 'plan has' : 'plans have'} gaps` : null,
    openTasks.length > 0 ? `${openTasks.length} open exit ${openTasks.length === 1 ? 'task' : 'tasks'}` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' · ') : 'No gaps recorded in its plans';
}
