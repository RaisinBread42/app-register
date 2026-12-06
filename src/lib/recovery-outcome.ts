import {EXERCISE_RESULT, MINUTES_PER_HOUR, type ExerciseResult} from '@/lib/constants';

/**
 * [104] T08: how a recovery exercise went against the app's objectives. Pure, so the result form previews exactly what
 * the server records. Not recovered fails its RTO. A recovery longer than the RTO, or a data loss beyond the RPO, fails;
 * exactly on the objective passes. A measure or an objective nobody recorded is unknown, and the exercise then passes
 * on neither: any failure fails it, else any unknown leaves it unknown.
 */

export type ExerciseMeasures = {isRecovered: boolean; recoveryMinutes: number | null; dataLossMinutes: number | null; targetRtoHours: number | null; targetRpoHours: number | null};

/** One measure in minutes against its objective in hours. */
export function againstObjective(minutes: number | null, hours: number | null): ExerciseResult {
  if (minutes === null || hours === null) {
    return EXERCISE_RESULT.unknown;
  }
  return minutes > hours * MINUTES_PER_HOUR ? EXERCISE_RESULT.fail : EXERCISE_RESULT.pass;
}

export function exerciseOutcome(exercise: ExerciseMeasures): {rto: ExerciseResult; rpo: ExerciseResult; result: ExerciseResult} {
  const rto = exercise.isRecovered ? againstObjective(exercise.recoveryMinutes, exercise.targetRtoHours) : EXERCISE_RESULT.fail;
  const rpo = againstObjective(exercise.dataLossMinutes, exercise.targetRpoHours);
  const outcomes = [rto, rpo];
  const result = outcomes.includes(EXERCISE_RESULT.fail) ? EXERCISE_RESULT.fail : outcomes.includes(EXERCISE_RESULT.unknown) ? EXERCISE_RESULT.unknown : EXERCISE_RESULT.pass;
  return {rto, rpo, result};
}
