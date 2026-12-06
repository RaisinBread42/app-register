'use server';

import {revalidatePath} from 'next/cache';
import {CIMA_INCIDENT_SUB_ROUTE, ROUTES} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {apiClient, type CimaIncidentInput} from '@/lib/ui/api-client';

/** [100] Server actions of the Incidents tab: each calls the API as the signed-in person, then refreshes the CIMA pages. */

async function afterward(result: ActionResult): Promise<ActionResult> {
  revalidatePath(ROUTES.governanceCima, 'layout');
  return result;
}

export async function recordIncidentAction(idempotencyKey: string, entityId: string, input: CimaIncidentInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().recordCimaIncident(idempotencyKey, entityId, input)));
}

export async function updateIncidentAction(idempotencyKey: string, entityId: string, incidentId: string, input: CimaIncidentInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().updateCimaIncident(idempotencyKey, entityId, incidentId, input)));
}

export async function addChronologyAction(idempotencyKey: string, entityId: string, incidentId: string, input: {occurredAt: string; description: string}): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().cimaIncidentStep(idempotencyKey, entityId, incidentId, CIMA_INCIDENT_SUB_ROUTE.chronology, input)));
}

export async function correctDiscoveryAction(idempotencyKey: string, entityId: string, incidentId: string, input: {discoveredAt: string; reason: string}): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().cimaIncidentStep(idempotencyKey, entityId, incidentId, CIMA_INCIDENT_SUB_ROUTE.corrections, input)));
}

export async function closeIncidentAction(idempotencyKey: string, entityId: string, incidentId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().cimaIncidentStep(idempotencyKey, entityId, incidentId, CIMA_INCIDENT_SUB_ROUTE.close)));
}

export async function draftNotificationAction(idempotencyKey: string, entityId: string, incidentId: string, kind: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().cimaIncidentStep(idempotencyKey, entityId, incidentId, CIMA_INCIDENT_SUB_ROUTE.notifications, {kind})));
}

export async function approveNotificationAction(idempotencyKey: string, entityId: string, incidentId: string, notificationId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().cimaNotificationStep(idempotencyKey, entityId, incidentId, notificationId, CIMA_INCIDENT_SUB_ROUTE.approve)));
}

export async function recordSentAction(idempotencyKey: string, entityId: string, incidentId: string, notificationId: string, input: {sentAt: string; method: string}): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().cimaNotificationStep(idempotencyKey, entityId, incidentId, notificationId, CIMA_INCIDENT_SUB_ROUTE.sent, input)));
}
