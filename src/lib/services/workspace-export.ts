import {asc, eq, getTableColumns, getTableName} from 'drizzle-orm';
import type {PgTable} from 'drizzle-orm/pg-core';
import {AUDIT_ACTION, AUDIT_SUBJECT, PRODUCT_NAME, WORKSPACE_EXPORT_BATCH_SIZE, WORKSPACE_EXPORT_STREAM_HIGH_WATER_BYTES} from '@/lib/constants';
import {csvBom, toCsvRow} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {bufferFromZipStream, zipStoredStream, type ZipStreamEntry} from '@/lib/zip';
import {actorColumns, type Actor} from './actor';

/**
 * [41] Everything the workspace holds, as a ZIP of CSV files (spec §9: user-visible export): one file per table, every
 * row of this workspace, every column under its database name. Secrets never leave: password, key and session token
 * hashes are left out, and so are sessions, AI agent connection requests ([59]) and stored Idempotency-Keys (operational,
 * not the workspace's data; approving and disconnecting an agent are in the audit trail).
 * Users come from their memberships of this workspace. Cells are escaped against spreadsheet formulas, like every
 * CSV export here.
 *
 * [55] Rows are read in batches inside one read-only repeatable-read transaction and written into the ZIP as they
 * come; the HTTP answer is that stream, so peak memory stays bounded as the audit trail grows.
 */

/** Tables that hold this workspace's records, in the order a reader meets them. */
const WORKSPACE_TABLES: PgTable[] = [
  schema.people,
  schema.apps,
  schema.appEnvironments,
  schema.appContracts,
  schema.contractDecisions,
  schema.appDependencies,
  schema.dependencyAdvisories,
  schema.dependencyAdvisoryAliases,
  schema.appHosting,
  schema.hostingIncidents,
  schema.notices,
  schema.appNoticeMatches,
  schema.noticeAlerts,
  schema.alertRecipients,
  schema.alertDeliveries,
  schema.digestRecipients,
  schema.digestDeliveries,
  schema.scoreSnapshots,
  schema.scoreSnapshotDeductions,
  schema.ownershipChanges,
  schema.reviewCycles,
  schema.reviewItems,
  schema.attachments,
  schema.sourceChecks,
  schema.auditEvents,
  schema.apiKeys,
  schema.apiKeyScopes,
  schema.sourceCredentials,
  schema.appRepositories,
  schema.appRelationships,
  schema.appAccess,
  schema.appIcons,
  schema.workspaceInvitations,
  schema.deployReports,
  schema.changeLogEntries,
  schema.proposals,
  // [90] Share links: their token_hash is a secret (SECRET_COLUMNS), so only who made each, when, and its expiry go out.
  schema.shareLinks,
  // [87] The Entra ID connection (its secret_* columns are secrets, so never exported) and the SaaS apps it listed, counts only.
  schema.entraConnections,
  schema.entraApps,
  // [86] The Azure connection: its secret columns are secrets (SECRET_COLUMNS), so only the tenant, client and last read go out.
  schema.azureConnections,
  schema.azureResources,
  // [84] The repositories the code hosts listed for the bulk review (no secrets).
  schema.discoveredRepositories,
  // [93] CIMA legal entities, their reporting contacts and who holds which role on each.
  schema.legalEntities,
  schema.legalEntityContacts,
  schema.legalEntityRoles,
  // [94] Their control pack versions, controls, change reports and each entity's decisions on a control.
  schema.controlPacks,
  schema.packControls,
  schema.packChanges,
  schema.entityControls,
  // [96] The applications linked to each entity as its assets, with their CIMA facts and evidence links.
  schema.entityAssets,
  schema.entityAssetEvidence,
];

/** Columns that are secrets: never exported. */
const SECRET_COLUMNS = new Set(['key_hash', 'password_hash', 'token_hash', 'secret_ciphertext', 'secret_iv', 'secret_tag']);

function cell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Uint8Array) {
    // [80] An icon's bytes, as base64 text.
    return Buffer.from(value).toString('base64');
  }
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * ORDER BY for OFFSET batches: prefer `id` when the table has one; otherwise every exported column.
 * Ordering only by workspace_id ties every row of the workspace, so LIMIT/OFFSET can skip or duplicate.
 */
function batchOrderBy(columns: [string, Parameters<typeof asc>[0]][]) {
  const id = columns.find(([, column]) => 'name' in column && column.name === 'id');
  const keys = id ? [id[1]] : columns.map(([, column]) => column);
  return keys.map((column) => asc(column));
}

/** One table's rows of this workspace as CSV chunks (BOM + header, then batches of rows), secrets left out. */
async function* tableCsvBody(db: AppDatabase, table: PgTable, workspaceId: string): AsyncGenerator<Uint8Array> {
  const columns = Object.entries(getTableColumns(table)).filter(([, column]) => !SECRET_COLUMNS.has(column.name));
  const scope = getTableColumns(table) as Record<string, Parameters<typeof eq>[0]>;
  yield Buffer.from(csvBom() + toCsvRow(columns.map(([, column]) => column.name)), 'utf8');
  let offset = 0;
  for (;;) {
    const rows = (await db
      .select()
      .from(table)
      .where(eq(scope.workspaceId, workspaceId))
      .orderBy(...batchOrderBy(columns))
      .limit(WORKSPACE_EXPORT_BATCH_SIZE)
      .offset(offset)) as Record<string, unknown>[];
    if (rows.length === 0) {
      break;
    }
    yield Buffer.from(rows.map((row) => toCsvRow(columns.map(([key]) => cell(row[key])))).join(''), 'utf8');
    offset += rows.length;
    if (rows.length < WORKSPACE_EXPORT_BATCH_SIZE) {
      break;
    }
  }
}

/** The workspace's own settings row, and who has access with which role (names and emails, never password hashes). */
async function* workspaceAndUsers(db: AppDatabase, workspaceId: string): AsyncGenerator<ZipStreamEntry> {
  const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
  const members = await db
    .select({userId: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.memberships.role, addedAt: schema.memberships.createdAt})
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .where(eq(schema.memberships.workspaceId, workspaceId))
    .orderBy(asc(schema.users.name));
  const workspaceColumns = Object.entries(getTableColumns(schema.workspaces));
  yield {
    name: 'workspace.csv',
    body:
      csvBom() +
      toCsvRow(workspaceColumns.map(([, column]) => column.name)) +
      toCsvRow(workspaceColumns.map(([key]) => cell((workspace as Record<string, unknown>)[key]))),
  };
  yield {
    name: 'users.csv',
    body:
      csvBom() +
      toCsvRow(['user_id', 'name', 'email', 'role', 'added_at']) +
      members.map((member) => toCsvRow([member.userId, member.name, member.email, member.role, cell(member.addedAt)])).join(''),
  };
}

const readme = (exportedAt: Date) =>
  [
    `${PRODUCT_NAME}: every record of this workspace, exported ${exportedAt.toISOString()}.`,
    '',
    'One CSV file per table, UTF-8, with the database column names on the first line. Ids link the files:',
    'apps.owner_id is a people.id, app_notice_matches.app_id an apps.id, and so on. app_icons.bytes is base64.',
    'A cell that starts with = + - @, a tab, a carriage return or an apostrophe has one more apostrophe in front,',
    'so a spreadsheet shows it as text.',
    '',
    'Not included: password, API key and session token hashes, encrypted source tokens, signed-in sessions, AI agent',
    'connection requests, and stored Idempotency-Keys. Approving and disconnecting an AI agent are in the audit trail.',
    'The audit trail (audit_events.csv) is complete: it is never changed or deleted. Each export adds an event to it.',
  ].join('\r\n');

async function* exportEntries(db: AppDatabase, workspaceId: string, now: Date): AsyncGenerator<ZipStreamEntry> {
  yield {name: 'README.txt', body: readme(now)};
  yield* workspaceAndUsers(db, workspaceId);
  for (const table of WORKSPACE_TABLES) {
    yield {name: `${getTableName(table)}.csv`, body: tableCsvBody(db, table, workspaceId)};
  }
}

/**
 * [55] The whole bundle as a streaming ZIP: one read-only, repeatable-read transaction so the ids in one file always
 * find their rows in the others; chunks are enqueued as rows are read. An audit event records who exported it and when
 * after the snapshot is fully written into the stream. The producer waits when the consumer falls behind so the ZIP
 * never queues in memory whole.
 */
export function exportWorkspaceStream(db: AppDatabase, workspaceId: string, actor: Actor, now = new Date()): ReadableStream<Uint8Array> {
  let cancelled = false;
  return new ReadableStream<Uint8Array>(
    {
      async start(controller) {
        try {
          await db.transaction(
            async (tx) => {
              for await (const chunk of zipStoredStream(exportEntries(tx, workspaceId, now))) {
                if (cancelled) {
                  throw new Error('Workspace export cancelled');
                }
                controller.enqueue(chunk);
                // enqueue does not block; wait until the consumer has drained past the high-water mark.
                while (controller.desiredSize !== null && controller.desiredSize <= 0) {
                  await new Promise<void>((resolve) => setTimeout(resolve, 0));
                  if (cancelled) {
                    throw new Error('Workspace export cancelled');
                  }
                }
              }
            },
            {isolationLevel: 'repeatable read', accessMode: 'read only'},
          );
          await db.insert(schema.auditEvents).values({
            id: newId(),
            workspaceId,
            occurredAt: now,
            ...actorColumns(actor),
            action: AUDIT_ACTION.workspaceExported,
            subjectKind: AUDIT_SUBJECT.workspace,
            subjectId: workspaceId,
          });
          controller.close();
        } catch (error) {
          if (!cancelled) {
            controller.error(error);
          }
        }
      },
      cancel() {
        cancelled = true;
      },
    },
    {highWaterMark: WORKSPACE_EXPORT_STREAM_HIGH_WATER_BYTES, size: (chunk) => chunk.byteLength},
  );
}

/** Collect the streamed export into one Buffer (existing tests and callers that still need the whole file). */
export async function exportWorkspace(db: AppDatabase, workspaceId: string, actor: Actor, now = new Date()): Promise<Buffer> {
  return bufferFromZipStream(exportWorkspaceStream(db, workspaceId, actor, now));
}
