import {and, asc, count, eq, inArray, isNotNull, isNull} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  AZURE_LINK,
  AZURE_RESOURCE_KIND_LABEL,
  AZURE_UNLINKED_SHOWN,
  CHANGE_KIND,
  DELIVERY_ERROR_MAX_LENGTH,
  PROPOSAL_KIND,
  SYNC_SOURCE,
  type AzureResourceKind,
} from '@/lib/constants';
import {isAzureGuid, nameKey, readAzure, resourceNameKey, type AzureRead, type AzureResourceRead} from '@/lib/azure';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {appEnvironments, appRepositories, apps, auditEvents, azureConnections, azureResources} from '@/lib/db/schema';
import {CredentialsKeyError, open, seal} from '@/lib/secret-box';
import {SourceReadError} from '@/lib/source-read';
import {actorColumns, type Actor} from './actor';
import {propose, recordFacts, type FactInput} from './change-log';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {assertRoomForSource} from './plans';

/**
 * [86] Azure connector, read-only (spec §3 P1, plan Pillar 1: where each app runs, kept current without typing). An
 * Admin connects a service principal (tenant id, client id, client secret; the secret stored only encrypted and shown
 * by its last four characters). Every night, and on demand, Resource Graph lists the App Services, Function Apps,
 * Container Apps and databases of every subscription it can see (`src/lib/azure.ts`, the only module that calls Azure).
 * Each resource is matched to an app: its `app-register` tag links it at once; otherwise a repository or name that points
 * at one app becomes a proposal ("link it" or "add it as an environment") through the sync engine ([85]). A linked
 * resource's runtime change is a fact in the change log. A failed read keeps what was read before, says why and how to
 * fix it, and is never "nothing found".
 */

export type AzureConnectionView = {
  tenantId: string;
  clientId: string;
  hint: string;
  connectedAt: Date;
  updatedAt: Date;
  lastAttemptAt: Date | null;
  lastSuccessAt: Date | null;
  /** Why the last read failed, and how to fix it; null when it answered (or has not run yet). */
  lastError: string | null;
  subscriptionCount: number | null;
  resourceCount: number;
  linkedCount: number;
  /** Resources no app is linked to yet, by name (at most AZURE_UNLINKED_SHOWN). */
  unlinked: {name: string; kind: AzureResourceKind; subscriptionName: string | null}[];
};

export type AzureSyncResult = {isOk: boolean; error: string | null; resources: number; linked: number; proposed: number; facts: number; skipped: number};

const HINT_LENGTH = 4;
const SECRET_MIN_LENGTH = 8;
const SECRET_MAX_LENGTH = 400;
const CONNECTION_CHANGED = 'The Azure connection changed while it was being read: nothing was written';
const CHANGE = {connected: 'connected', replaced: 'secret replaced', disconnected: 'disconnected'} as const;

function validGuid(value: unknown, label: string): string {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!isAzureGuid(text)) {
    throw new ValidationError(`${label}: a GUID, as the app registration's Overview shows it`);
  }
  return text;
}

function validSecret(value: unknown): string {
  const secret = typeof value === 'string' ? value.trim() : '';
  // Client secrets are printable ASCII; anything else cannot be sent, and would only fail at the first read.
  if (secret.length < SECRET_MIN_LENGTH || secret.length > SECRET_MAX_LENGTH || !/^[\x21-\x7e]+$/.test(secret)) {
    throw new ValidationError("clientSecret: paste the secret's Value, without spaces");
  }
  return secret;
}

async function recordChange(db: AppDatabase, workspaceId: string, change: string, actor: Actor): Promise<void> {
  await db.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: new Date(),
    ...actorColumns(actor),
    action: AUDIT_ACTION.azureConnectionChanged,
    subjectKind: AUDIT_SUBJECT.workspace,
    subjectId: workspaceId,
    toValue: change,
    note: 'Azure',
  });
}

/** The workspace's Azure connection and what its reads found, or null when Azure is not connected. Never the secret. */
export async function getAzureConnection(db: AppDatabase, workspaceId: string): Promise<AzureConnectionView | null> {
  const [row] = await db.select().from(azureConnections).where(eq(azureConnections.workspaceId, workspaceId));
  if (!row) {
    return null;
  }
  const [{resourceCount}] = await db.select({resourceCount: count()}).from(azureResources).where(eq(azureResources.workspaceId, workspaceId));
  const [{linkedCount}] = await db
    .select({linkedCount: count()})
    .from(azureResources)
    .where(and(eq(azureResources.workspaceId, workspaceId), isNotNull(azureResources.appId)));
  const unlinked = await db
    .select({name: azureResources.name, kind: azureResources.kind, subscriptionName: azureResources.subscriptionName})
    .from(azureResources)
    .where(and(eq(azureResources.workspaceId, workspaceId), isNull(azureResources.appId)))
    .orderBy(asc(azureResources.name))
    .limit(AZURE_UNLINKED_SHOWN);
  return {
    tenantId: row.tenantId,
    clientId: row.clientId,
    hint: row.secretHint,
    connectedAt: row.createdAt,
    updatedAt: row.updatedAt,
    lastAttemptAt: row.lastAttemptAt,
    lastSuccessAt: row.lastSuccessAt,
    lastError: row.lastError,
    subscriptionCount: row.subscriptionCount,
    resourceCount,
    linkedCount,
    unlinked,
  };
}

/**
 * Connects Azure, or replaces the service principal of the connection (tenant, client and secret together). The secret
 * is encrypted before it is stored; a 400 when CREDENTIALS_KEY is not set. The resources read so far, and their links, stay.
 */
export async function connectAzure(db: AppDatabase, workspaceId: string, input: {tenantId?: unknown; clientId?: unknown; clientSecret?: unknown}, actor: Actor): Promise<AzureConnectionView> {
  const tenantId = validGuid(input.tenantId, 'tenantId');
  const clientId = validGuid(input.clientId, 'clientId');
  const secret = validSecret(input.clientSecret);
  let sealed;
  try {
    sealed = seal(secret);
  } catch (error: unknown) {
    throw error instanceof CredentialsKeyError ? new ValidationError(error.message) : error;
  }
  const values = {tenantId, clientId, secretCiphertext: sealed.ciphertext, secretIv: sealed.iv, secretTag: sealed.tag, secretHint: secret.slice(-HINT_LENGTH), lastAttemptAt: null, lastError: null};
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({id: azureConnections.id}).from(azureConnections).where(eq(azureConnections.workspaceId, workspaceId)).for('no key update');
    // [83] A new connection is a connected source; replacing the secret of this one adds nothing.
    if (!existing) {
      await assertRoomForSource(tx, workspaceId);
    }
    if (existing) {
      await tx.update(azureConnections).set(values).where(eq(azureConnections.id, existing.id));
    } else {
      await tx.insert(azureConnections).values({id: newId(), workspaceId, ...values});
    }
    await recordChange(tx, workspaceId, existing ? CHANGE.replaced : CHANGE.connected, actor);
  });
  return (await getAzureConnection(db, workspaceId))!;
}

/** Disconnects Azure: the connection and its secret are deleted. The resources read, their links and the facts recorded stay. */
export async function disconnectAzure(db: AppDatabase, workspaceId: string, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const removed = await tx.delete(azureConnections).where(eq(azureConnections.workspaceId, workspaceId)).returning({id: azureConnections.id});
    if (removed.length === 0) {
      throw new NotFoundError('Azure is not connected');
    }
    await recordChange(tx, workspaceId, CHANGE.disconnected, actor);
  });
}

type AppRef = {id: string; name: string};

/** The active apps, and what a resource can be matched on: id, name and linked repository. */
async function matchTargets(db: AppDatabase, workspaceId: string) {
  const active = await db.select({id: apps.id, name: apps.name}).from(apps).where(and(eq(apps.workspaceId, workspaceId), isNull(apps.archivedAt)));
  const repositories = await db.select({appId: appRepositories.appId, owner: appRepositories.owner, name: appRepositories.name}).from(appRepositories).where(eq(appRepositories.workspaceId, workspaceId));
  const environments = active.length
    ? await db.select({appId: appEnvironments.appId, environment: appEnvironments.environment}).from(appEnvironments).where(and(eq(appEnvironments.workspaceId, workspaceId), inArray(appEnvironments.appId, active.map((app) => app.id))))
    : [];
  const byId = new Map(active.map((app) => [app.id, app]));
  /** One app for a key, or none when no app or several apps have it (a guess between apps is no match). */
  const only = (candidates: (AppRef | undefined)[]): AppRef | null => {
    const unique = [...new Map(candidates.filter((app): app is AppRef => app !== undefined).map((app) => [app.id, app])).values()];
    return unique.length === 1 ? unique[0] : null;
  };
  return {
    byId,
    byTag: (value: string) => byId.get(value) ?? only(active.filter((app) => app.name.toLowerCase() === value.toLowerCase())),
    byRepository: (repository: string) =>
      only(
        repositories
          .filter((repo) => (repository.includes('/') ? `${repo.owner}/${repo.name}`.toLowerCase() === repository : repo.name.toLowerCase() === repository))
          .map((repo) => byId.get(repo.appId)),
      ),
    byName: (name: string) => only(active.filter((app) => nameKey(app.name) === resourceNameKey(name))),
    environmentsOf: (appId: string) => new Set(environments.filter((row) => row.appId === appId).map((row) => row.environment)),
  };
}

/** The proposal for a resource no tag links, when its repository or name points at one app. Null when nothing does. */
function proposalFor(resource: AzureResourceRead, subscriptionName: string | null, targets: Awaited<ReturnType<typeof matchTargets>>, now: Date) {
  const byRepository = resource.repository ? targets.byRepository(resource.repository) : null;
  const app = byRepository ?? targets.byName(resource.name);
  if (!app) {
    return null;
  }
  const label = AZURE_RESOURCE_KIND_LABEL[resource.kind];
  const isNewEnvironment = resource.environment !== null && !targets.environmentsOf(app.id).has(resource.environment);
  const why = byRepository ? `It has the same repository as ${app.name} (${resource.repository}).` : `Its name matches ${app.name}.`;
  const where = `in resource group ${resource.resourceGroup}${subscriptionName ? `, subscription ${subscriptionName}` : ''}`;
  return {
    appId: app.id,
    source: SYNC_SOURCE.azure,
    kind: isNewEnvironment ? PROPOSAL_KIND.azureEnvironment : PROPOSAL_KIND.azureLink,
    subjectKey: resource.resourceId,
    subjectName: resource.name,
    subjectDetail: isNewEnvironment ? `${resource.environment} ${label}` : label,
    evidence: `${resource.runtime ? `Runs ${resource.runtime} ${where}` : `Found ${where}`}. ${why}`,
    proposedAt: now,
  };
}

/** Stores one read: resources upserted, tags linked, runtime changes recorded as facts, proposals made. */
async function applyRead(tx: AppDatabase, workspaceId: string, read: AzureRead, now: Date): Promise<Omit<AzureSyncResult, 'isOk' | 'error'>> {
  const targets = await matchTargets(tx, workspaceId);
  const subscriptionName = new Map(read.subscriptions.map((subscription) => [subscription.id, subscription.name]));
  const known = new Map((await tx.select().from(azureResources).where(eq(azureResources.workspaceId, workspaceId))).map((row) => [row.resourceId, row]));
  const facts: FactInput[] = [];
  let proposed = 0;
  let linked = 0;
  for (const resource of read.resources) {
    const row = known.get(resource.resourceId);
    const tagged = resource.appTag ? targets.byTag(resource.appTag) : null;
    // The tag comes first: it links the resource, or moves a link a person or an earlier tag made.
    const link = tagged ? {appId: tagged.id, linkedBy: AZURE_LINK.tag} : row?.appId ? {appId: row.appId, linkedBy: row.linkedBy} : {appId: null, linkedBy: null};
    const values = {
      kind: resource.kind,
      name: resource.name,
      resourceGroup: resource.resourceGroup,
      subscriptionId: resource.subscriptionId,
      subscriptionName: subscriptionName.get(resource.subscriptionId) ?? null,
      location: resource.location,
      // A runtime Azure did not report this time is not a change: the one read before is kept.
      runtime: resource.runtime ?? row?.runtime ?? null,
      environment: resource.environment,
      ...link,
      lastSeenAt: now,
    };
    if (row) {
      await tx.update(azureResources).set(values).where(eq(azureResources.id, row.id));
    } else {
      await tx.insert(azureResources).values({id: newId(), workspaceId, resourceId: resource.resourceId, firstSeenAt: now, ...values});
    }
    linked += link.appId ? 1 : 0;
    const isSameApp = row?.appId !== null && row?.appId === link.appId && targets.byId.has(link.appId);
    if (isSameApp && row.runtime && resource.runtime && row.runtime !== resource.runtime) {
      facts.push({appId: link.appId!, source: SYNC_SOURCE.azure, kind: CHANGE_KIND.runtimeChanged, subject: resource.name, fromValue: row.runtime, toValue: resource.runtime, occurredAt: now});
    }
    const proposal = link.appId === null ? proposalFor(resource, values.subscriptionName, targets, now) : null;
    if (proposal && (await propose(tx, workspaceId, proposal))) {
      proposed += 1;
    }
  }
  await recordFacts(tx, workspaceId, facts);
  return {resources: read.resources.length, linked, proposed, facts: facts.length, skipped: read.skipped};
}

/** Reads Azure now, or null when it is not connected. A failure is stored with how to fix it, and keeps what was read before. */
export async function syncAzure(db: AppDatabase, workspaceId: string, send: typeof fetch = fetch, now = new Date()): Promise<AzureSyncResult | null> {
  const [connection] = await db.select().from(azureConnections).where(eq(azureConnections.workspaceId, workspaceId));
  if (!connection) {
    return null;
  }
  const fail = async (message: string): Promise<AzureSyncResult> => {
    const lastError = message.slice(0, DELIVERY_ERROR_MAX_LENGTH);
    await db.update(azureConnections).set({lastAttemptAt: now, lastError}).where(eq(azureConnections.id, connection.id));
    return {isOk: false, error: lastError, resources: 0, linked: 0, proposed: 0, facts: 0, skipped: 0};
  };
  try {
    const clientSecret = open({ciphertext: connection.secretCiphertext, iv: connection.secretIv, tag: connection.secretTag});
    const read = await readAzure({tenantId: connection.tenantId, clientId: connection.clientId, clientSecret}, send);
    // The connection may have been replaced or removed while Azure was being read: then this read belongs to nothing.
    const counts = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(azureConnections).where(eq(azureConnections.id, connection.id)).for('no key update');
      if (!current || current.secretCiphertext !== connection.secretCiphertext || current.tenantId !== connection.tenantId || current.clientId !== connection.clientId) {
        return null;
      }
      const applied = await applyRead(tx, workspaceId, read, now);
      await tx.update(azureConnections).set({lastAttemptAt: now, lastSuccessAt: now, lastError: null, subscriptionCount: read.subscriptions.length}).where(eq(azureConnections.id, connection.id));
      return applied;
    });
    return counts ? {isOk: true, error: null, ...counts} : {isOk: false, error: CONNECTION_CHANGED, resources: 0, linked: 0, proposed: 0, facts: 0, skipped: 0};
  } catch (error: unknown) {
    if (error instanceof SourceReadError || error instanceof CredentialsKeyError) {
      return fail(error.message);
    }
    // Anything else (a damaged secret, the database): only its name and database code, so nothing secret reaches the log or the row.
    const name = error instanceof Error ? error.name : 'Error';
    const code = errorCode(error);
    console.error('azure sync failed', {name, code});
    return fail(`The Azure read failed (${code ? `database error ${code}` : name})`);
  }
}
