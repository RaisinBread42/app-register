import {asc, eq, getTableColumns, getTableName, type Column} from 'drizzle-orm';
import type {PgTable} from 'drizzle-orm/pg-core';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  PRODUCT_NAME,
  PROPOSAL_CONTROL_REF_PREFIX,
  PROPOSAL_TITLE_PREFIX,
  WORKSPACE_EXPORT_BATCH_SIZE,
  WORKSPACE_EXPORT_STREAM_HIGH_WATER_BYTES,
} from '@/lib/constants';
import {csvBom, toCsvRow} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {bufferFromZipStream, zipStoredStream, type ZipStreamEntry} from '@/lib/zip';
import {actorColumns, type Actor} from './actor';

/**
 * [41] Everything the workspace holds, as a ZIP of CSV files (spec §9: user-visible export): one file per table, every
 * row of this workspace, every column under its database name. Secrets never leave: password, key and session token
 * hashes are left out, and so are sessions, AI agent connection requests ([59]), stored Idempotency-Keys and [95] evidence
 * and [106] report download links (operational, not the workspace's data; approving and disconnecting an agent, and each
 * download, are in the audit trail). [95] Evidence files and [106] report snapshot bytes are withheld too (WITHHELD_COLUMNS).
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
  // [132] Which package file the dependencies were last read from, and what that read left aside.
  schema.appPackageFiles,
  schema.appPackageFileSkips,
  // [130] Indirect packages from the lockfile, with what brings each in and its advisories.
  schema.appIndirectReads,
  schema.appIndirectPackages,
  schema.appIndirectPackageVias,
  schema.indirectPackageAdvisories,
  schema.indirectAdvisoryAliases,
  // [129] Who marked which advisory Not affected on which package and version, and why (by user id, with the name copied as [94] does).
  schema.dependencyNotAffected,
  // [130] AC8: the same on an indirect package's advisory, by app, package name and version.
  schema.indirectNotAffected,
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
  // [97] CIMA providers, the apps linked to them, outsourcing arrangements and their countries.
  schema.cimaProviders,
  schema.cimaProviderApps,
  schema.cimaArrangements,
  schema.cimaArrangementLocations,
  // [99] Their risk registers and policies with who changed each risk since its approval (user ids), and due diligence
  // on arrangements with its exceptions and the gaps each was approved to cover.
  schema.cimaRiskPolicies,
  schema.cimaRisks,
  schema.cimaRiskAssessors,
  schema.cimaDueDiligenceChecks,
  schema.cimaDueDiligenceExceptions,
  schema.cimaExceptionGaps,
  // [98] Contract agreements, their versions, clause checklists, covered arrangements and obligations, and reminder offsets.
  schema.cimaAgreements,
  schema.cimaAgreementVersions,
  schema.cimaAgreementArrangements,
  schema.cimaAgreementClauses,
  schema.cimaAgreementObligations,
  schema.cimaContractReminderOffsets,
  // [94] Their control pack versions, controls, change reports and each entity's decisions on a control.
  schema.controlPacks,
  schema.packControls,
  schema.packChanges,
  schema.entityControls,
  // [96] The applications linked to each entity as its assets, with their CIMA facts and evidence links.
  schema.entityAssets,
  schema.entityAssetEvidence,
  // [100] CIMA incidents, what they affected, their chronology and corrections, and the notifications drafted for CIMA.
  schema.cimaIncidents,
  schema.cimaIncidentAffected,
  schema.cimaIncidentChronology,
  schema.cimaIncidentCorrections,
  schema.cimaIncidentNotifications,
  // [95] The evidence vault (records, every version with its checksum, size and scan result, links to controls and assets,
  // the retention measures each was ever linked to, retention) and findings.
  schema.evidenceItems,
  schema.evidenceVersions,
  schema.evidenceControls,
  schema.evidenceMeasures,
  schema.evidenceAssets,
  schema.evidenceRetention,
  schema.findings,
  schema.findingControls,
  schema.findingRetests,
  // [101] The annual self-assessment: its schedule, each assessment with its attestations, documents, responsible
  // people and everyone who took part (user ids, no names), and the board's decisions and the actions that follow them.
  schema.cimaAssessmentSchedules,
  schema.cimaAssessments,
  schema.cimaAssessmentAttestations,
  schema.cimaAssessmentDocuments,
  schema.cimaAssessmentPersonnel,
  schema.cimaAssessmentParticipants,
  schema.cimaBoardDecisions,
  schema.cimaBoardActions,
  // [104] Continuity plans with their apps and providers, recovery exercises and their results, and exit tasks.
  schema.continuityPlans,
  schema.continuityPlanAssets,
  schema.continuityPlanProviders,
  schema.recoveryExercises,
  schema.exitTasks,
  // [103] Technical security evidence: the evidence tasks, the vault evidence linked to each, and the outside results imported.
  schema.securityTasks,
  schema.securityTaskEvidence,
  schema.securityResults,
  // [102] The calendar: each task (the record its date is read from), its reminders and their delivery log, and the offsets.
  schema.cimaCalendarTasks,
  schema.cimaCalendarReminders,
  schema.cimaCalendarReminderOffsets,
  // [106] Report snapshots: who generated and approved each, the compliance owners it names, each report's row count
  // and SHA-256 checksums (the frozen CSV and PDF bytes are withheld: WITHHELD_COLUMNS), and the evidence versions it cites.
  schema.cimaReportSnapshots,
  schema.cimaReportSnapshotOwners,
  schema.cimaReportSnapshotFiles,
  schema.cimaReportSnapshotEvidence,
];

/**
 * [95] Evidence files never leave in an export: one may still wait for its malware scan or be quarantined, a clean one
 * is downloaded from the vault (a short-lived link, an audit event), and at up to 4 MB each they would swell the ZIP.
 * Its name, size and checksum are exported. [106] So are a report snapshot's frozen CSV and PDF
 * bytes: they are downloaded from the Reports tab (a short-lived link, an audit event); their SHA-256 checksums go out.
 */
const WITHHELD_COLUMNS = new Set<unknown>([schema.evidenceVersions.bytes, schema.cimaReportSnapshotFiles.csv, schema.cimaReportSnapshotFiles.pdf]);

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
 * ORDER BY for OFFSET batches: the table's own primary key column (its id) when it has one; otherwise every exported
 * column. Ordering only by workspace_id ties every row of the workspace, so LIMIT/OFFSET can skip or duplicate.
 */
function batchOrderBy(columns: [string, Column][]) {
  const primary = columns.filter(([, column]) => column.primary);
  const keys = primary.length === 1 ? primary : columns;
  return keys.map(([, column]) => asc(column));
}

/**
 * One table's rows of this workspace as CSV chunks (BOM + header, then batches of rows), secrets and withheld columns
 * left out. Only the exported columns are read, so a batch never holds an evidence file's bytes.
 */
async function* tableCsvBody(db: AppDatabase, table: PgTable, workspaceId: string): AsyncGenerator<Uint8Array> {
  const columns = Object.entries(getTableColumns(table)).filter(([, column]) => !SECRET_COLUMNS.has(column.name) && !WITHHELD_COLUMNS.has(column));
  const scope = getTableColumns(table) as Record<string, Parameters<typeof eq>[0]>;
  yield Buffer.from(csvBom() + toCsvRow(columns.map(([, column]) => column.name)), 'utf8');
  let offset = 0;
  for (;;) {
    const rows = (await db
      .select(Object.fromEntries(columns))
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
    'Evidence files are not in it either: evidence_versions lists every version with its name, size, SHA-256 checksum',
    'and malware scan result; download each from the evidence vault. Evidence download links are left out: each',
    'download is in the audit trail.',
    'Report snapshots list each report with its row count and SHA-256 checksums; download the reports from the Reports',
    'tab of the legal entity. Report download links are left out: each export is in the audit trail.',
    `DRAFT: a control pack with is_preview true (its title starts "${PROPOSAL_TITLE_PREFIX}") and its pack_controls are`,
    'proposals from a consultation, not in force: they count in no readiness figure and set no deadline. Every',
    `control_ref that starts "${PROPOSAL_CONTROL_REF_PREFIX}", in any file (pack_controls, pack_changes, entity_controls,`,
    'evidence_controls, finding_controls, cima_assessment_attestations), belongs to such a proposal, not in force.',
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
