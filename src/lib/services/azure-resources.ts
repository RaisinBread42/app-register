import {and, eq} from 'drizzle-orm';
import {AZURE_LINK, PROPOSAL_STATUS, SYNC_SOURCE} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appEnvironments, azureResources, proposals} from '@/lib/db/schema';
import type {Actor} from './actor';
import {ConflictError, NotFoundError} from './errors';

/**
 * [86] What accepting an Azure proposal records (one line each in `ACCEPT` in `change-log.ts`): the resource is linked to
 * the proposal's app, and for "add as an environment" the app lists the resource's environment. A resource linked to
 * another app meanwhile (its tag, or a person) is refused with a 409: nothing is added to the app that lost it. Nothing
 * is called in Azure.
 */
export async function acceptAzureProposal(tx: AppDatabase, workspaceId: string, proposal: typeof proposals.$inferSelect, isEnvironment: boolean): Promise<void> {
  const [resource] = await tx
    .select()
    .from(azureResources)
    .where(and(eq(azureResources.workspaceId, workspaceId), eq(azureResources.resourceId, proposal.subjectKey)))
    .for('no key update');
  // [87] Proposals may be about no app yet; an Azure one is always about an app.
  const appId = proposal.appId;
  if (!resource || appId === null) {
    return;
  }
  if (resource.appId !== null && resource.appId !== appId) {
    throw new ConflictError(`${resource.name} is linked to another application now: this proposal no longer applies`);
  }
  if (resource.appId === null) {
    await tx.update(azureResources).set({appId, linkedBy: AZURE_LINK.person}).where(eq(azureResources.id, resource.id));
  }
  if (isEnvironment && resource.environment) {
    await tx.insert(appEnvironments).values({workspaceId, appId, environment: resource.environment}).onConflictDoNothing();
  }
}

/**
 * [84] What accepting a new-app proposal about an Azure resource records: the resource is linked to the new app (by a
 * person). A resource linked to another app meanwhile is refused with a 409, so no app is added for it.
 */
export async function linkAzureCandidate(tx: AppDatabase, workspaceId: string, proposal: typeof proposals.$inferSelect, appId: string): Promise<void> {
  const [resource] = await tx
    .select()
    .from(azureResources)
    .where(and(eq(azureResources.workspaceId, workspaceId), eq(azureResources.resourceId, proposal.subjectKey)))
    .for('no key update');
  if (!resource) {
    throw new NotFoundError(`${proposal.subjectName} is no longer listed by Azure`);
  }
  if (resource.appId !== null && resource.appId !== appId) {
    throw new ConflictError(`${resource.name} is linked to another application now: this proposal no longer applies`);
  }
  await tx.update(azureResources).set({appId, linkedBy: AZURE_LINK.person}).where(eq(azureResources.id, resource.id));
}

/** Once a resource is linked, its open proposals no longer apply: they are closed as ignored, by whoever linked it. */
export async function closeOpenProposals(tx: AppDatabase, workspaceId: string, resourceId: string, actor: Actor, now: Date): Promise<void> {
  await tx
    .update(proposals)
    .set({status: PROPOSAL_STATUS.ignored, decidedBy: actor.name, decidedByUserId: actor.userId ?? null, decidedByKeyId: actor.keyId, decidedAt: now})
    .where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.source, SYNC_SOURCE.azure), eq(proposals.subjectKey, resourceId), eq(proposals.status, PROPOSAL_STATUS.open)));
}
