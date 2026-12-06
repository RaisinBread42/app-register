'use server';

import {revalidatePath} from 'next/cache';
import {ROUTES} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {apiClient, type SecurityImportPlan, type SecurityTaskInput} from '@/lib/ui/api-client';

/** [103] Server actions of the technical security evidence page: each calls the API as the signed-in person, then refreshes the CIMA pages. */

async function afterward(result: ActionResult): Promise<ActionResult> {
  revalidatePath(ROUTES.governanceCima, 'layout');
  return result;
}

export async function setUpSecurityTasksAction(idempotencyKey: string, entityId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().setUpSecurityTasks(idempotencyKey, entityId)));
}

export async function updateSecurityTaskAction(idempotencyKey: string, entityId: string, taskId: string, input: SecurityTaskInput): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().updateSecurityTask(idempotencyKey, entityId, taskId, input)));
}

export async function approveSecurityCadenceAction(idempotencyKey: string, entityId: string, taskId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().approveSecurityCadence(idempotencyKey, entityId, taskId)));
}

/** The dry run: what importing this file would do, writing nothing. */
export async function dryRunSecurityImportAction(entityId: string, csv: string): Promise<ActionResult & {plan?: SecurityImportPlan}> {
  let plan: SecurityImportPlan | undefined;
  const result = await runAction(async () => {
    plan = await apiClient().dryRunSecurityImport(entityId, csv);
  });
  return {...result, plan};
}

export async function importSecurityResultsAction(idempotencyKey: string, entityId: string, csv: string, planHash: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().importSecurityResults(idempotencyKey, entityId, csv, planHash)));
}
