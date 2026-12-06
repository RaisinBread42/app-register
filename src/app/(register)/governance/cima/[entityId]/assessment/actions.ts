'use server';

import {revalidatePath} from 'next/cache';
import {API_SUB_ROUTE, ROUTES} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {apiClient, type AssessmentInput, type AssessmentScheduleInput, type AttestationInput, type BoardActionInput, type BoardDecisionInput} from '@/lib/ui/api-client';

/** [101] Server actions of the Assessment & board tab: each calls the API as the signed-in person, then refreshes the CIMA pages. */

async function afterward(result: ActionResult): Promise<ActionResult> {
  revalidatePath(ROUTES.governanceCima, 'layout');
  return result;
}

export async function setScheduleAction(idempotencyKey: string, entityId: string, input: AssessmentScheduleInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().setAssessmentSchedule(idempotencyKey, entityId, input)));
}

export async function startAssessmentAction(idempotencyKey: string, entityId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().startAssessment(idempotencyKey, entityId)));
}

export async function updateAssessmentAction(idempotencyKey: string, entityId: string, assessmentId: string, input: AssessmentInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().updateAssessment(idempotencyKey, entityId, assessmentId, input)));
}

export async function attestControlAction(idempotencyKey: string, entityId: string, assessmentId: string, input: AttestationInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().attestControl(idempotencyKey, entityId, assessmentId, input)));
}

export async function submitAssessmentAction(idempotencyKey: string, entityId: string, assessmentId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().assessmentStep(idempotencyKey, entityId, assessmentId, API_SUB_ROUTE.submit)));
}

export async function returnAssessmentAction(idempotencyKey: string, entityId: string, assessmentId: string, note: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().assessmentStep(idempotencyKey, entityId, assessmentId, API_SUB_ROUTE.return, {note})));
}

export async function approveAssessmentAction(idempotencyKey: string, entityId: string, assessmentId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().assessmentStep(idempotencyKey, entityId, assessmentId, API_SUB_ROUTE.approve)));
}

export async function recordDecisionAction(idempotencyKey: string, entityId: string, input: BoardDecisionInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().recordBoardDecision(idempotencyKey, entityId, input)));
}

export async function addBoardActionAction(idempotencyKey: string, entityId: string, decisionId: string, input: BoardActionInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().addBoardAction(idempotencyKey, entityId, decisionId, input)));
}

export async function completeBoardActionAction(idempotencyKey: string, entityId: string, actionId: string, note: string | null): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().boardActionStep(idempotencyKey, entityId, actionId, API_SUB_ROUTE.complete, {note})));
}

export async function verifyBoardActionAction(idempotencyKey: string, entityId: string, actionId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().boardActionStep(idempotencyKey, entityId, actionId, API_SUB_ROUTE.verify)));
}
