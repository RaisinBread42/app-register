'use server';

import {revalidatePath} from 'next/cache';
import {ROUTES} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {apiClient} from '@/lib/ui/api-client';

/** [106] Server actions of the Reports tab: each calls the API as the signed-in person, then refreshes the CIMA pages. */

async function afterward(result: ActionResult): Promise<ActionResult> {
  revalidatePath(ROUTES.governanceCima, 'layout');
  return result;
}

export async function generateSnapshotAction(idempotencyKey: string, entityId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().generateReportSnapshot(idempotencyKey, entityId)));
}

export async function approveSnapshotAction(idempotencyKey: string, entityId: string, snapshotId: string): Promise<ActionResult> {
  return afterward(await runAction(() => apiClient().approveReportSnapshot(idempotencyKey, entityId, snapshotId)));
}
