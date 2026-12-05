import {and, count, eq, isNull} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CHANGE_KIND,
  MS_PER_DAY,
  DELIVERY_ERROR_MAX_LENGTH,
  ENTRA_CONNECTION_CHANGE,
  ENTRA_SECRET_MAX_LENGTH,
  ENTRA_SIGN_IN_WINDOW_DAYS,
  PROPOSAL_KIND,
  SYNC_SOURCE,
  type EntraConnectionChange,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {apps, auditEvents, entraApps, entraConnections} from '@/lib/db/schema';
import {countEntraSignIns, entraToken, isGuid, listEntraApps, type EntraApp} from '@/lib/entra';
import {cleanText} from '@/lib/monitoring/feed-values';
import {CredentialsKeyError, open, seal} from '@/lib/secret-box';
import {SourceReadError} from '@/lib/source-read';
import {actorColumns, type Actor} from './actor';
import {activeAppsIn} from './app-scope';
import {propose, recordFacts, type FactInput} from './change-log';
import {assertRoomForSource} from './plans';
import {errorCode, NotFoundError, ValidationError} from './errors';

/**
 * [87] Microsoft Entra ID as a source (spec Pillar 1): the SaaS apps staff sign in to through the company account. An
 * Admin connects an app registration (tenant id, client id, client secret; the secret only encrypted, never logged or
 * answered). The daily job (and Check now) reads the enterprise applications and, where permitted, how many people
 * signed in to each in the last 30 days. A new app becomes a proposal through the sync engine ([85]); a changed count on
 * an app in the register is a fact. Counts only: never who signed in (AC4). A failed read changes nothing and says why,
 * so it shows as stale or "could not check", never as "nothing found".
 */

export type EntraConnectionView = {
  id: string;
  tenantId: string;
  clientId: string;
  /** The last four characters of the client secret; the secret itself is never answered. */
  hint: string;
  isConnected: boolean;
  lastAttemptAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  signInsCountedAt: Date | null;
  signInsError: string | null;
  /** SaaS apps the last reads listed, and how many of them are in the register. */
  apps: number;
  appsInRegister: number;
  createdAt: Date;
  updatedAt: Date;
};

export type EntraSyncResult = {isOk: boolean; apps: number; proposed: number; facts: number; isCounted: boolean; error: string | null};

const HINT_LENGTH = 4;
const SECRET_MIN_LENGTH = 10;
const CONNECTION_CHANGED = 'The connection changed while Microsoft Entra ID was being read: nothing was written';

function validGuid(value: unknown, label: string): string {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!isGuid(text)) {
    throw new ValidationError(`${label}: the GUID shown on the app registration's Overview page`);
  }
  return text;
}

function validSecret(value: unknown): string {
  const secret = typeof value === 'string' ? value.trim() : '';
  // Entra client secrets are printable ASCII; anything else cannot be sent, and would only fail at the first read.
  if (secret.length < SECRET_MIN_LENGTH || secret.length > ENTRA_SECRET_MAX_LENGTH || !/^[\x21-\x7e]+$/.test(secret)) {
    throw new ValidationError("clientSecret: paste the secret's whole Value (not its Secret ID), without spaces");
  }
  return secret;
}

/** Encrypts the secret, or a 400 saying CREDENTIALS_KEY is missing. */
function sealSecret(secret: string) {
  try {
    return seal(secret);
  } catch (error: unknown) {
    if (error instanceof CredentialsKeyError) {
      throw new ValidationError(error.message);
    }
    throw error;
  }
}

async function recordConnectionEvent(db: AppDatabase, workspaceId: string, change: EntraConnectionChange, clientId: string, actor: Actor): Promise<void> {
  await db.insert(auditEvents).values({
    id: newId(),
    workspaceId,
    occurredAt: new Date(),
    ...actorColumns(actor),
    action: AUDIT_ACTION.sourceCredentialChanged,
    subjectKind: AUDIT_SUBJECT.workspace,
    subjectId: workspaceId,
    toValue: change,
    note: `Microsoft Entra ID app registration (${clientId.slice(0, 8)})`,
  });
}

/** The connection and its last read, or null when Entra ID was never connected. */
export async function getEntraConnection(db: AppDatabase, workspaceId: string): Promise<EntraConnectionView | null> {
  const [row] = await db.select().from(entraConnections).where(eq(entraConnections.workspaceId, workspaceId));
  if (!row) {
    return null;
  }
  const [counts] = await db
    .select({apps: count(), appsInRegister: count(entraApps.appId)})
    .from(entraApps)
    .where(eq(entraApps.workspaceId, workspaceId));
  return {
    id: row.id,
    tenantId: row.tenantId,
    clientId: row.clientId,
    hint: row.secretHint,
    isConnected: row.disconnectedAt === null,
    lastAttemptAt: row.lastAttemptAt,
    lastSuccessAt: row.lastSuccessAt,
    lastError: row.lastError,
    signInsCountedAt: row.signInsCountedAt,
    signInsError: row.signInsError,
    apps: counts.apps,
    appsInRegister: counts.appsInRegister,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Connects (or reconnects with new credentials) the workspace's app registration; the secret is stored encrypted. */
export async function connectEntra(db: AppDatabase, workspaceId: string, input: {tenantId?: unknown; clientId?: unknown; clientSecret?: unknown}, actor: Actor): Promise<EntraConnectionView> {
  const tenantId = validGuid(input.tenantId, 'tenantId');
  const clientId = validGuid(input.clientId, 'clientId');
  const secret = validSecret(input.clientSecret);
  const sealed = sealSecret(secret);
  const values = {tenantId, clientId, secretCiphertext: sealed.ciphertext, secretIv: sealed.iv, secretTag: sealed.tag, secretHint: secret.slice(-HINT_LENGTH), lastError: null, disconnectedAt: null};
  await db.transaction(async (tx) => {
    // [83] A new connection is a connected source; replacing the secret of a live one adds nothing.
    const [live] = await tx.select({id: entraConnections.id}).from(entraConnections).where(and(eq(entraConnections.workspaceId, workspaceId), isNull(entraConnections.disconnectedAt)));
    if (!live) {
      await assertRoomForSource(tx, workspaceId);
    }
    await tx
      .insert(entraConnections)
      .values({id: newId(), workspaceId, ...values})
      .onConflictDoUpdate({target: entraConnections.workspaceId, set: values});
    await recordConnectionEvent(tx, workspaceId, ENTRA_CONNECTION_CHANGE.connected, clientId, actor);
  });
  return (await getEntraConnection(db, workspaceId))!;
}

/** Disconnects for good: the secret is wiped and the daily job stops reading. What was read stays. */
export async function disconnectEntra(db: AppDatabase, workspaceId: string, actor: Actor): Promise<EntraConnectionView> {
  const [row] = await db.select().from(entraConnections).where(eq(entraConnections.workspaceId, workspaceId));
  if (!row) {
    throw new NotFoundError('Microsoft Entra ID is not connected');
  }
  if (!row.disconnectedAt) {
    await db.transaction(async (tx) => {
      await tx.update(entraConnections).set({disconnectedAt: new Date(), secretCiphertext: '', secretIv: '', secretTag: ''}).where(eq(entraConnections.id, row.id));
      await recordConnectionEvent(tx, workspaceId, ENTRA_CONNECTION_CHANGE.disconnected, row.clientId, actor);
    });
  }
  return (await getEntraConnection(db, workspaceId))!;
}

/** "14 people signed in in the last 30 days", or null when sign-ins could not be counted. */
function peopleDetail(people: number | null): string | null {
  return people === null ? null : `${people} ${people === 1 ? 'person' : 'people'} signed in in the last ${ENTRA_SIGN_IN_WINDOW_DAYS} days`;
}

/** Why a read failed, safe to store and show: a source's own message, else only the error's name and database code. */
function safeMessage(error: unknown): string {
  if (error instanceof SourceReadError) {
    return error.message;
  }
  const name = error instanceof Error ? error.name : 'Error';
  const code = errorCode(error);
  console.error('entra sync failed', {name, code});
  return `The read failed (${code ? `database error ${code}` : name})`;
}

/**
 * Reads Microsoft Entra ID now: its SaaS apps and, where permitted, the people who signed in to each in the last 30
 * days. Null when it is not connected. A read that fails records why and changes nothing else.
 */
export async function syncEntra(db: AppDatabase, workspaceId: string, send: typeof fetch = fetch, now = new Date()): Promise<EntraSyncResult | null> {
  const [connection] = await db.select().from(entraConnections).where(and(eq(entraConnections.workspaceId, workspaceId), isNull(entraConnections.disconnectedAt)));
  if (!connection) {
    return null;
  }
  const fail = async (message: string): Promise<EntraSyncResult> => {
    await db.update(entraConnections).set({lastAttemptAt: now, lastError: cleanText(message, DELIVERY_ERROR_MAX_LENGTH)}).where(eq(entraConnections.id, connection.id));
    return {isOk: false, apps: 0, proposed: 0, facts: 0, isCounted: false, error: message};
  };
  let listed: EntraApp[];
  let counts: Map<string, number> | null = null;
  let signInsError: string | null = null;
  try {
    const clientSecret = open({ciphertext: connection.secretCiphertext, iv: connection.secretIv, tag: connection.secretTag});
    const token = await entraToken({tenantId: connection.tenantId, clientId: connection.clientId, clientSecret}, send);
    listed = await listEntraApps(connection.tenantId, token, send);
    try {
      counts = await countEntraSignIns(token, new Date(now.getTime() - ENTRA_SIGN_IN_WINDOW_DAYS * MS_PER_DAY), send);
    } catch (error: unknown) {
      // The apps were read; only the counts are missing this time: the ones stored before are kept, never zeroed.
      if (!(error instanceof SourceReadError)) {
        throw error;
      }
      signInsError = error.message;
    }
  } catch (error: unknown) {
    return fail(safeMessage(error));
  }
  try {
    const result = await db.transaction((tx) => writeRead(tx, connection, listed, counts, signInsError, now));
    return result ?? fail(CONNECTION_CHANGED);
  } catch (error: unknown) {
    return fail(safeMessage(error));
  }
}

/** Writes one read, unless the connection changed or was disconnected while it was being read. */
async function writeRead(
  tx: AppDatabase,
  connection: typeof entraConnections.$inferSelect,
  listed: EntraApp[],
  counts: Map<string, number> | null,
  signInsError: string | null,
  now: Date,
): Promise<EntraSyncResult | null> {
  const {workspaceId} = connection;
  const [current] = await tx.select().from(entraConnections).where(eq(entraConnections.id, connection.id)).for('no key update');
  if (!current || current.disconnectedAt || current.secretCiphertext !== connection.secretCiphertext || current.tenantId !== connection.tenantId) {
    return null;
  }
  const known = new Map((await tx.select().from(entraApps).where(eq(entraApps.workspaceId, workspaceId))).map((row) => [row.entraAppId, row]));
  // An app someone already keeps in the register (by name) is linked to it, never proposed.
  const registerApps = await tx.select({id: apps.id, name: apps.name}).from(apps).where(activeAppsIn(workspaceId));
  const byName = new Map(registerApps.map((app) => [app.name.toLowerCase(), app.id]));
  const facts: FactInput[] = [];
  let proposed = 0;
  for (const app of listed) {
    const row = known.get(app.entraAppId);
    const people = counts ? (counts.get(app.entraAppId) ?? 0) : null;
    const appId = row?.appId ?? byName.get(app.name.toLowerCase()) ?? null;
    if (row?.appId && people !== null && row.signedInPeople !== null && row.signedInPeople !== people) {
      facts.push({appId: row.appId, source: SYNC_SOURCE.entraId, kind: CHANGE_KIND.signInPeopleChanged, subject: app.name, fromValue: String(row.signedInPeople), toValue: String(people), occurredAt: now});
    }
    const counted = people === null ? {} : {signedInPeople: people, countedAt: now};
    if (row) {
      await tx.update(entraApps).set({name: app.name, appId, lastSeenAt: now, ...counted}).where(eq(entraApps.id, row.id));
    } else {
      await tx.insert(entraApps).values({id: newId(), workspaceId, entraAppId: app.entraAppId, name: app.name, appId, firstSeenAt: now, lastSeenAt: now, ...counted});
    }
    if (appId === null) {
      const isNew = await propose(tx, workspaceId, {
        appId: null,
        source: SYNC_SOURCE.entraId,
        kind: PROPOSAL_KIND.saasApp,
        subjectKey: app.entraAppId,
        subjectName: app.name,
        subjectDetail: peopleDetail(people),
        evidence: `enterprise application ${app.entraAppId}`,
        proposedAt: now,
      });
      proposed += isNew ? 1 : 0;
    }
  }
  await recordFacts(tx, workspaceId, facts);
  await tx
    .update(entraConnections)
    .set({lastAttemptAt: now, lastSuccessAt: now, lastError: null, signInsError: signInsError === null ? null : cleanText(signInsError, DELIVERY_ERROR_MAX_LENGTH), ...(counts ? {signInsCountedAt: now} : {})})
    .where(eq(entraConnections.id, connection.id));
  return {isOk: true, apps: listed.length, proposed, facts: facts.length, isCounted: counts !== null, error: signInsError};
}

