'use server';

import {revalidatePath} from 'next/cache';
import {API_SUB_ROUTE, ROUTES, type RetentionMeasure} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {apiClient, type EvidenceInput, type EvidenceVersionInput, type FindingInput, type RetestInput} from '@/lib/ui/api-client';

/** [95] Server actions of the Evidence & Findings tab: each calls the API as the signed-in person, then refreshes the CIMA pages. */

async function afterward(result: ActionResult): Promise<ActionResult> {
  revalidatePath(ROUTES.governanceCima, 'layout');
  return result;
}

export async function addEvidenceAction(idempotencyKey: string, entityId: string, input: EvidenceInput & EvidenceVersionInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().addEvidence(idempotencyKey, entityId, input)));
}

export async function updateEvidenceAction(idempotencyKey: string, entityId: string, evidenceId: string, input: EvidenceInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().updateEvidence(idempotencyKey, entityId, evidenceId, input)));
}

export async function replaceEvidenceAction(idempotencyKey: string, entityId: string, evidenceId: string, input: EvidenceVersionInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().evidenceStep(idempotencyKey, entityId, evidenceId, API_SUB_ROUTE.versions, input)));
}

export async function reviewEvidenceAction(idempotencyKey: string, entityId: string, evidenceId: string, version: number): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().evidenceStep(idempotencyKey, entityId, evidenceId, API_SUB_ROUTE.review, {version})));
}

export async function archiveEvidenceAction(idempotencyKey: string, entityId: string, evidenceId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().evidenceStep(idempotencyKey, entityId, evidenceId, API_SUB_ROUTE.archive)));
}

export async function setLegalHoldAction(idempotencyKey: string, entityId: string, evidenceId: string, input: {isOnHold: boolean; reason?: string}): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().evidenceStep(idempotencyKey, entityId, evidenceId, API_SUB_ROUTE.legalHold, input)));
}

export async function deleteEvidenceFilesAction(idempotencyKey: string, entityId: string, evidenceId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().evidenceStep(idempotencyKey, entityId, evidenceId, API_SUB_ROUTE.deleteFiles)));
}

export async function scanEvidenceAction(entityId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().scanEvidence(entityId)));
}

export async function setRetentionAction(idempotencyKey: string, entityId: string, input: {measure: RetentionMeasure; retentionMonths: number}): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().setEvidenceRetention(idempotencyKey, entityId, input)));
}

export async function openFindingAction(idempotencyKey: string, entityId: string, input: FindingInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().openFinding(idempotencyKey, entityId, input)));
}

export async function updateFindingAction(idempotencyKey: string, entityId: string, findingId: string, input: FindingInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().updateFinding(idempotencyKey, entityId, findingId, input)));
}

export async function recordRetestAction(idempotencyKey: string, entityId: string, findingId: string, input: RetestInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().findingStep(idempotencyKey, entityId, findingId, API_SUB_ROUTE.retests, input)));
}

export async function closeFindingAction(idempotencyKey: string, entityId: string, findingId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().findingStep(idempotencyKey, entityId, findingId, API_SUB_ROUTE.close)));
}
