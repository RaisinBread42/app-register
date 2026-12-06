'use server';

import {revalidatePath} from 'next/cache';
import {ROUTES} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {apiClient, type ContinuityPlanInput, type ExerciseInput, type ExerciseResultInput, type ExitTaskDoneInput, type ExitTaskInput, type PlanProviderInput} from '@/lib/ui/api-client';

/** [104] Server actions of the Continuity tab: each calls the API as the signed-in person, then refreshes the CIMA pages. */

async function afterward(result: ActionResult): Promise<ActionResult> {
  revalidatePath(ROUTES.governanceCima, 'layout');
  return result;
}

export async function addPlanAction(idempotencyKey: string, entityId: string, input: ContinuityPlanInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().createContinuityPlan(idempotencyKey, entityId, input)));
}

export async function updatePlanAction(idempotencyKey: string, entityId: string, planId: string, input: ContinuityPlanInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().updateContinuityPlan(idempotencyKey, entityId, planId, input)));
}

export async function updatePlanProviderAction(idempotencyKey: string, entityId: string, planId: string, providerId: string, input: PlanProviderInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().updatePlanProvider(idempotencyKey, entityId, planId, providerId, input)));
}

export async function scheduleExerciseAction(idempotencyKey: string, entityId: string, planId: string, input: ExerciseInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().scheduleExercise(idempotencyKey, entityId, planId, input)));
}

export async function recordResultAction(idempotencyKey: string, entityId: string, exerciseId: string, input: ExerciseResultInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().recordExerciseResult(idempotencyKey, entityId, exerciseId, input)));
}

export async function addExitTaskAction(idempotencyKey: string, entityId: string, arrangementId: string, input: ExitTaskInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().addExitTask(idempotencyKey, entityId, arrangementId, input)));
}

export async function completeExitTaskAction(idempotencyKey: string, entityId: string, taskId: string, input: ExitTaskDoneInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().completeExitTask(idempotencyKey, entityId, taskId, input)));
}
