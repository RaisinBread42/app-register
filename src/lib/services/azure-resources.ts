import {and, asc, eq, isNull} from 'drizzle-orm';
import {nameKey, resourceNameKey} from '@/lib/azure';
import {AZURE_LINK, PROPOSAL_KIND, PROPOSAL_STATUS, SYNC_SOURCE} from '@/lib/constants';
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

/** What the name rules below read of a proposal. */
type NamedProposal = Pick<typeof proposals.$inferSelect, 'kind' | 'subjectName'>;

/**
 * [84] A candidate's name key, [86]'s rule for one application: an Azure resource's name without its naming prefix and
 * environment suffix, any other name as letters and digits ("Fleet Telemetry", "fleet-telemetry" and
 * "app-fleet-telemetry-prod" share "fleettelemetry"). An app's own key is `nameKey(app.name)`. The Azure groups, the
 * add's duplicate check, and (but for a SaaS app, `isCandidateApp`) the match to an app already there compare on it.
 */
export function candidateNameKey(proposal: NamedProposal): string {
  return proposal.kind === PROPOSAL_KIND.azureApp ? resourceNameKey(proposal.subjectName) : nameKey(proposal.subjectName);
}

/**
 * [84] Whether this active application is the one a candidate would join: a SaaS app by [87]'s rule (the same name,
 * ignoring case, as Entra ID's read links it), any other by its name key. The add's register check and an accept's match
 * both use it, so they never disagree.
 */
export function isCandidateApp(proposal: NamedProposal, appName: string): boolean {
  if (proposal.kind === PROPOSAL_KIND.saasApp) {
    return appName.toLowerCase() === proposal.subjectName.toLowerCase();
  }
  return nameKey(appName) === candidateNameKey(proposal);
}

/** [84] An open new-app candidate about an Azure resource that is still unlinked, with that resource. */
export type AzureCandidate = {proposal: typeof proposals.$inferSelect; resource: typeof azureResources.$inferSelect};

/** [84] The open new-app candidates about unlinked Azure resources, by proposal id. */
export async function openAzureCandidates(db: AppDatabase, workspaceId: string): Promise<AzureCandidate[]> {
  return db
    .select({proposal: proposals, resource: azureResources})
    .from(proposals)
    .innerJoin(azureResources, and(eq(azureResources.workspaceId, proposals.workspaceId), eq(azureResources.resourceId, proposals.subjectKey)))
    .where(
      and(
        eq(proposals.workspaceId, workspaceId),
        eq(proposals.kind, PROPOSAL_KIND.azureApp),
        eq(proposals.status, PROPOSAL_STATUS.open),
        isNull(proposals.appId),
        isNull(azureResources.appId),
      ),
    )
    .orderBy(asc(proposals.id));
}

/**
 * [84] One candidate application per [86] name key: "app-fleet-telemetry-prod", "app-fleet-telemetry-staging" and
 * "func-fleet-telemetry-prod" are one "fleet-telemetry". Each resource keeps its own proposal ([86]'s one proposal per
 * resource); the group is the open candidates whose resource names share the key, by proposal id.
 */
export function groupAzureCandidates(candidates: AzureCandidate[]): AzureCandidate[][] {
  const groups = new Map<string, AzureCandidate[]>();
  for (const candidate of candidates) {
    const key = candidateNameKey(candidate.proposal);
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }
  return [...groups.values()];
}

/**
 * [84] What accepting a new-app proposal about an Azure resource records: the resource is linked to the new app (by a
 * person), and its environment, from the name's suffix, is listed on the app as [86] does. A resource linked to another
 * app meanwhile is refused with a 409, so no app is added for it.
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
  if (resource.environment) {
    await tx.insert(appEnvironments).values({workspaceId, appId, environment: resource.environment}).onConflictDoNothing();
  }
}

/** Once a resource is linked, its open proposals no longer apply: they are closed as ignored, by whoever linked it. */
export async function closeOpenProposals(tx: AppDatabase, workspaceId: string, resourceId: string, actor: Actor, now: Date): Promise<void> {
  await tx
    .update(proposals)
    .set({status: PROPOSAL_STATUS.ignored, decidedBy: actor.name, decidedByUserId: actor.userId ?? null, decidedByKeyId: actor.keyId, decidedAt: now})
    .where(and(eq(proposals.workspaceId, workspaceId), eq(proposals.source, SYNC_SOURCE.azure), eq(proposals.subjectKey, resourceId), eq(proposals.status, PROPOSAL_STATUS.open)));
}
