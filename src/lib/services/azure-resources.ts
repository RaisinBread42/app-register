import {and, eq} from 'drizzle-orm';
import {AZURE_LINK} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appEnvironments, azureResources, type proposals} from '@/lib/db/schema';

/**
 * [86] What accepting an Azure proposal records (one line each in `ACCEPT` in `change-log.ts`): the resource is linked to
 * the proposal's app, unless something linked it meanwhile (its tag wins), and for "add as an environment" the app lists
 * the resource's environment. Nothing is called in Azure.
 */
export async function acceptAzureProposal(tx: AppDatabase, workspaceId: string, proposal: typeof proposals.$inferSelect, isEnvironment: boolean): Promise<void> {
  const [resource] = await tx
    .select()
    .from(azureResources)
    .where(and(eq(azureResources.workspaceId, workspaceId), eq(azureResources.resourceId, proposal.subjectKey)))
    .for('no key update');
  if (!resource) {
    return;
  }
  if (resource.appId === null) {
    await tx.update(azureResources).set({appId: proposal.appId, linkedBy: AZURE_LINK.person}).where(eq(azureResources.id, resource.id));
  }
  if (isEnvironment && resource.environment) {
    await tx.insert(appEnvironments).values({workspaceId, appId: proposal.appId, environment: resource.environment}).onConflictDoNothing();
  }
}
