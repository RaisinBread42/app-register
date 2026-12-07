import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import {migrate} from 'drizzle-orm/pglite/migrator';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  ACTOR_SYSTEM_NAME,
  ADVISORY_SEVERITY,
  AUDIT_ACTION,
  CONTRACT_COPIED_BY,
  ADVISORY_SOURCE,
  DEFAULT_WORKSPACE_SLUG,
  INCIDENT_IMPACT,
  INCIDENT_SCOPE,
  END_OF_SUPPORT_SOURCE,
  NOTICE_ALERT_STATUS,
  OWNERSHIP_CHANGE_REASON,
  OWNERSHIP_ROLE,
  PERSON_STATUS,
  PROPOSAL_STATUS,
  RESOURCE_KIND,
} from '@/lib/constants';
import {MIGRATIONS_FOLDER} from './client';
import {newId} from './ids';
import {
  appDependencies,
  appHosting,
  apps,
  attachments,
  dependencyAdvisories,
  dependencyAdvisoryAliases,
  hostingIncidents,
  idempotencyKeys,
  noticeAlerts,
  ownershipChanges,
  people,
  reviewCycles,
  reviewItems,
  workspaces,
} from './schema';
import {createTestDb, type TestDb} from './test-db';
import {listDependencies} from '@/lib/services/dependencies';
import {ensureDefaultWorkspace} from '@/lib/services/workspaces';

const ALL_TABLES = [
  'agent_connections',
  'alert_deliveries',
  'alert_recipients',
  'api_key_scopes',
  'api_keys',
  'app_access',
  'app_contracts',
  'app_dependencies',
  'app_environments',
  'app_hosting',
  'app_icons',
  'app_indirect_package_vias',
  'app_indirect_packages',
  'app_indirect_reads',
  'app_notice_matches',
  'app_package_file_skips',
  'app_package_files',
  'app_relationships',
  'app_repositories',
  'app_repository_packages',
  'apps',
  'attachments',
  'audit_events',
  'azure_connections',
  'azure_resources',
  'change_log_entries',
  'cima_agreement_arrangements',
  'cima_agreement_clauses',
  'cima_agreement_obligations',
  'cima_agreement_versions',
  'cima_agreements',
  'cima_arrangement_locations',
  'cima_arrangements',
  'cima_assessment_attestations',
  'cima_assessment_documents',
  'cima_assessment_participants',
  'cima_assessment_personnel',
  'cima_assessment_schedules',
  'cima_assessments',
  'cima_board_actions',
  'cima_board_decisions',
  'cima_calendar_reminder_offsets',
  'cima_calendar_reminders',
  'cima_calendar_tasks',
  'cima_contract_reminder_offsets',
  'cima_due_diligence_checks',
  'cima_due_diligence_exceptions',
  'cima_exception_gaps',
  'cima_incident_affected',
  'cima_incident_chronology',
  'cima_incident_corrections',
  'cima_incident_notifications',
  'cima_incidents',
  'cima_provider_apps',
  'cima_providers',
  'cima_report_download_links',
  'cima_report_snapshot_evidence',
  'cima_report_snapshot_files',
  'cima_report_snapshot_owners',
  'cima_report_snapshots',
  'cima_risk_assessors',
  'cima_risk_policies',
  'cima_risks',
  'continuity_plan_assets',
  'continuity_plan_providers',
  'continuity_plans',
  'contract_decisions',
  'control_packs',
  'dependency_advisories',
  'dependency_advisory_aliases',
  'dependency_not_affected',
  'deploy_reports',
  'digest_deliveries',
  'digest_recipients',
  'discovered_repositories',
  'entity_asset_evidence',
  'entity_assets',
  'entity_controls',
  'entra_apps',
  'entra_connections',
  'evidence_assets',
  'evidence_controls',
  'evidence_download_links',
  'evidence_items',
  'evidence_measures',
  'evidence_retention',
  'evidence_versions',
  'exit_tasks',
  'finding_controls',
  'finding_retests',
  'findings',
  'hosting_incidents',
  'idempotency_keys',
  'indirect_advisory_aliases',
  'indirect_not_affected',
  'indirect_package_advisories',
  'legal_entities',
  'legal_entity_contacts',
  'legal_entity_roles',
  'memberships',
  'notice_alerts',
  'notices',
  'ownership_changes',
  'pack_changes',
  'pack_controls',
  'people',
  'proposals',
  'recovery_exercises',
  'review_cycles',
  'review_items',
  'score_snapshot_deductions',
  'score_snapshots',
  'security_results',
  'security_task_evidence',
  'security_tasks',
  'share_links',
  'source_checks',
  'source_credentials',
  'stack_check_findings',
  'stack_check_packages',
  'stack_check_rate_limits',
  'stack_check_salts',
  'stack_checks',
  'user_sessions',
  'users',
  'workspace_invitations',
  'workspaces',
];

const TABLES_0001 = ['api_keys', 'app_dependencies', 'app_hosting', 'idempotency_keys'];

const COLUMNS_0002 = ['advisories', 'check_error', 'checked_at', 'is_dev', 'source'];

const TABLES_0003 = ['dependency_advisories', 'dependency_advisory_aliases'];

const TABLES_0005 = ['hosting_incidents'];
const COLUMNS_0005 = ['end_of_support_source', 'health_checked_at', 'health_error', 'is_version_inexact', 'runtime', 'runtime_version'];

const TABLES_0006 = ['api_key_scopes'];
const COLUMNS_0006 = ['expires_at', 'last_used_at'];

const TABLES_0007 = ['app_environments'];
const TABLES_0008 = ['app_notice_matches', 'notices'];
const TABLES_0009 = ['audit_events'];
const TABLES_0011 = ['source_checks'];
const COLUMNS_0011 = ['last_good_check_at'];
const COLUMNS_0012 = ['scoring_version'];
const TABLES_0013 = ['app_contracts', 'contract_decisions'];
const TABLES_0014 = ['score_snapshot_deductions', 'score_snapshots'];
const TABLES_0015 = ['alert_deliveries', 'alert_recipients'];
const TABLES_0017 = ['memberships', 'user_sessions', 'users'];
const TABLES_0021 = ['digest_recipients', 'digest_deliveries'];
const TABLES_0023 = ['app_repositories', 'source_credentials'];
const TABLES_0025 = ['app_relationships'];
const TABLES_0027 = ['agent_connections'];
const TABLES_0028 = ['app_access'];
const TABLES_0029 = ['app_icons'];
const TABLES_0030 = ['workspace_invitations'];
const TABLES_0034 = ['share_links'];
const TABLES_0036 = ['stack_check_findings', 'stack_check_packages', 'stack_check_rate_limits', 'stack_check_salts', 'stack_checks'];
/** [85] Sync engine. */
const TABLES_0037 = ['change_log_entries', 'deploy_reports', 'proposals'];
/** [85] The deploy key's application. */
const API_KEY_COLUMNS_0037 = ['app_id'];
/** [86] Azure connector. */
const TABLES_0038 = ['azure_connections', 'azure_resources'];
/** [87] Microsoft Entra ID. */
const TABLES_0039 = ['entra_apps', 'entra_connections'];
/** [84] Connect sources and bulk review. */
const TABLES_0040 = ['discovered_repositories'];
/** [93] CIMA legal entities, their reporting contacts and entity roles. */
const TABLES_0041 = ['legal_entities', 'legal_entity_contacts', 'legal_entity_roles'];
const TABLES_0042 = ['entity_assets', 'entity_asset_evidence'];
/** [94] CIMA control packs, their controls and change reports, and each entity's decisions on a control. */
const TABLES_0043 = ['control_packs', 'entity_controls', 'pack_changes', 'pack_controls'];
/** [100] CIMA incidents and regulator notifications. */
const TABLES_0044 = ['cima_incident_affected', 'cima_incident_chronology', 'cima_incident_corrections', 'cima_incident_notifications', 'cima_incidents'];
/** [97] CIMA providers, their linked apps, outsourcing arrangements and the arrangements' countries. */
const TABLES_0045 = ['cima_arrangement_locations', 'cima_arrangements', 'cima_provider_apps', 'cima_providers'];
/** [95] The CIMA evidence vault and findings. */
const TABLES_0046 = ['evidence_assets', 'evidence_controls', 'evidence_download_links', 'evidence_items', 'evidence_measures', 'evidence_retention', 'evidence_versions', 'finding_controls', 'finding_retests', 'findings'];
/** [98] CIMA contract agreements, their versions, clause checklists, linked arrangements and obligations, and each entity's reminder offsets. */
const TABLES_0047 = ['cima_agreement_arrangements', 'cima_agreement_clauses', 'cima_agreement_obligations', 'cima_agreement_versions', 'cima_agreements', 'cima_contract_reminder_offsets'];
/** [99] The CIMA risk register and due diligence. */
const TABLES_0048 = ['cima_due_diligence_checks', 'cima_due_diligence_exceptions', 'cima_exception_gaps', 'cima_risk_assessors', 'cima_risk_policies', 'cima_risks'];
/** [104] CIMA continuity plans with their apps and providers, recovery exercises and exit tasks. */
const TABLES_0049 = ['continuity_plan_assets', 'continuity_plan_providers', 'continuity_plans', 'exit_tasks', 'recovery_exercises'];
/** [103] CIMA technical security evidence: tasks, their linked vault evidence, and imported outside results. */
const TABLES_0050 = ['security_results', 'security_task_evidence', 'security_tasks'];
/** [101] CIMA annual self-assessment schedules, assessments, their attestations, documents and people, board decisions and actions. */
const TABLES_0051 = ['cima_assessment_attestations', 'cima_assessment_documents', 'cima_assessment_participants', 'cima_assessment_personnel', 'cima_assessment_schedules', 'cima_assessments', 'cima_board_actions', 'cima_board_decisions'];
/** [106] CIMA report snapshots, their owners and files, and the report download links. */
const TABLES_0052 = ['cima_report_download_links', 'cima_report_snapshot_evidence', 'cima_report_snapshot_files', 'cima_report_snapshot_owners', 'cima_report_snapshots'];
/** [102] CIMA calendar tasks pointing back to their source records, their reminder deliveries, and each entity's reminder offsets. */
const TABLES_0053 = ['cima_calendar_reminder_offsets', 'cima_calendar_reminders', 'cima_calendar_tasks'];
// [129] Not affected records on one advisory of one package version.
const TABLES_0056 = ['dependency_not_affected'];
/** [130] The indirect runtime packages, what brings each in, their advisories and when a lockfile last gave them. */
/** [132] Which package file each app was last read from, and what that read left aside. */
const TABLES_0058 = ['app_package_file_skips', 'app_package_files'];
/** [150] The exact package versions each repository read found, to say whether the repository already has a fix. */
const TABLES_0062 = ['app_repository_packages'];
const TABLES_0057 = ['app_indirect_package_vias', 'app_indirect_packages', 'app_indirect_reads', 'indirect_advisory_aliases', 'indirect_not_affected', 'indirect_package_advisories'];
const COLUMNS_0007 = ['criticality', 'repository_url'];
const COLUMNS_0029 = ['website_url'];
/** [54] Score snapshots' write order under the app lock. */
const SCORE_SNAPSHOT_COLUMNS_0060 = ['seq'];

/**
 * Rollback files, newest first: the order they must run in. The migrator only
 * applies migrations newer than the last one recorded, so an older one rolled
 * back alone would never come back.
 */
const ROLLBACK_0025 = '0025_app_relationships.down.sql';
const ROLLBACK_0026 = '0026_notice_summaries.down.sql';
const ROLLBACK_0027 = '0027_agent_connections.down.sql';
const ROLLBACK_0028 = '0028_app_access.down.sql';
const ROLLBACK_0029 = '0029_app_icons.down.sql';
const ROLLBACK_0030 = '0030_workspaces.down.sql';
const ROLLBACK_0031 = '0031_workspace_review_fixes.down.sql';
const ROLLBACK_0032 = '0032_cognito_sign_in.down.sql';
const ROLLBACK_0033 = '0033_source_credential_idempotency.down.sql';
const ROLLBACK_0037 = '0037_sync_engine.down.sql';
const ROLLBACK_0038 = '0038_azure_connector.down.sql';
const ROLLBACK_0039 = '0039_entra_connector.down.sql';
const ROLLBACK_0040 = '0040_discovery.down.sql';
const ROLLBACK_0041 = '0041_cima_entities.down.sql';
const ROLLBACK_0042 = '0042_cima_assets.down.sql';
const ROLLBACK_0043 = '0043_cima_controls.down.sql';
const ROLLBACK_0044 = '0044_cima_incidents.down.sql';
const ROLLBACK_0045 = '0045_cima_providers.down.sql';
const ROLLBACK_0046 = '0046_cima_evidence.down.sql';
const ROLLBACK_0047 = '0047_cima_contracts.down.sql';
const ROLLBACK_0048 = '0048_cima_risks.down.sql';
const ROLLBACK_0049 = '0049_cima_continuity.down.sql';
const ROLLBACK_0050 = '0050_cima_security.down.sql';
const ROLLBACK_0051 = '0051_cima_assessments.down.sql';
const ROLLBACK_0052 = '0052_cima_reports.down.sql';
const ROLLBACK_0053 = '0053_cima_calendar.down.sql';
const ROLLBACK_0054 = '0054_cima_proposals.down.sql';
const ROLLBACK_0055 = '0055_demo_entities.down.sql';
const ROLLBACK_0056 = '0056_not_affected.down.sql';
const ROLLBACK_0057 = '0057_indirect_packages.down.sql';
const ROLLBACK_0058 = '0058_package_files.down.sql';
const ROLLBACK_0059 = '0059_yarn_lockfile.down.sql';
const ROLLBACK_0060 = '0060_score_snapshot_seq.down.sql';
const ROLLBACK_0061 = '0061_code_link.down.sql';
const ROLLBACK_0062 = '0062_repository_packages.down.sql';
const ROLLBACK_0063 = '0063_off_registry_source.down.sql';
const ROLLBACK_0034 = '0034_share_links.down.sql';
const ROLLBACK_0035 = '0035_free_plan_limits.down.sql';
const ROLLBACK_0036 = '0036_stack_check.down.sql';
const ROLLBACK_0024 = '0024_azure_devops_sync.down.sql';
const ROLLBACK_0023 = '0023_source_sync.down.sql';
const ROLLBACK_0022 = '0022_person_data_removed.down.sql';
const ROLLBACK_0021 = '0021_weekly_digest.down.sql';
const ROLLBACK_0020 = '0020_first_run.down.sql';
const ROLLBACK_0019 = '0019_app_import.down.sql';
const ROLLBACK_0018 = '0018_history_events.down.sql';
const ROLLBACK_0017 = '0017_users_and_sessions.down.sql';
const ROLLBACK_0016 = '0016_entered_notices.down.sql';
const ROLLBACK_0015 = '0015_alert_deliveries.down.sql';
const ROLLBACK_0014 = '0014_score_snapshots.down.sql';
const ROLLBACK_0013 = '0013_contracts.down.sql';
const ROLLBACK_0012 = '0012_workspace_scoring_version.down.sql';
const ROLLBACK_0011 = '0011_source_checks.down.sql';
const ROLLBACK_0010 = '0010_app_unarchive_audit.down.sql';
const ROLLBACK_0009 = '0009_notice_actions_audit.down.sql';
const ROLLBACK_0008 = '0008_notices.down.sql';
const ROLLBACK_0007 = '0007_app_criticality_environments.down.sql';
const ROLLBACK_0006 = '0006_tearful_old_lace.down.sql';
const ROLLBACK_0005 = '0005_hosting_health.down.sql';
const ROLLBACK_0004 = '0004_relational_idempotency.down.sql';
const ROLLBACK_0003 = '0003_relational_advisories.down.sql';
const ROLLBACK_0002 = '0002_dependency_health.down.sql';
const ROLLBACK_0001 = '0001_api_keys_idempotency_deps_hosting.down.sql';

/**
 * The database's own error for a write: drizzle 0.44+ wraps a failed query (its message is the SQL), and the Postgres
 * error that names the constraint is its cause.
 */
function databaseError<T>(write: Promise<T>): Promise<T> {
  return write.catch((error: unknown) => {
    throw (error as {cause?: unknown}).cause ?? error;
  });
}

function rollbackSql(file: string): string {
  return readFileSync(path.join(MIGRATIONS_FOLDER, 'rollback', file), 'utf8');
}

/** Runs the rollbacks down to and including `oldest`, newest first. */
async function rollBackThrough(t: TestDb, oldest: string) {
  const newestFirst = [ROLLBACK_0063, ROLLBACK_0062, ROLLBACK_0061, ROLLBACK_0060, ROLLBACK_0059, ROLLBACK_0058, ROLLBACK_0057, ROLLBACK_0056, ROLLBACK_0055, ROLLBACK_0054, ROLLBACK_0053, ROLLBACK_0052, ROLLBACK_0051, ROLLBACK_0050, ROLLBACK_0049, ROLLBACK_0048, ROLLBACK_0047, ROLLBACK_0046, ROLLBACK_0045, ROLLBACK_0044, ROLLBACK_0043, ROLLBACK_0042, ROLLBACK_0041, ROLLBACK_0040, ROLLBACK_0039, ROLLBACK_0038, ROLLBACK_0037, ROLLBACK_0036, ROLLBACK_0035, ROLLBACK_0034, ROLLBACK_0033, ROLLBACK_0032, ROLLBACK_0031, ROLLBACK_0030, ROLLBACK_0029, ROLLBACK_0028, ROLLBACK_0027, ROLLBACK_0026, ROLLBACK_0025, ROLLBACK_0024, ROLLBACK_0023, ROLLBACK_0022, ROLLBACK_0021, ROLLBACK_0020, ROLLBACK_0019, ROLLBACK_0018, ROLLBACK_0017, ROLLBACK_0016, ROLLBACK_0015, ROLLBACK_0014, ROLLBACK_0013, ROLLBACK_0012, ROLLBACK_0011, ROLLBACK_0010, ROLLBACK_0009, ROLLBACK_0008, ROLLBACK_0007, ROLLBACK_0006, ROLLBACK_0005, ROLLBACK_0004, ROLLBACK_0003, ROLLBACK_0002, ROLLBACK_0001];
  for (const file of newestFirst.slice(0, newestFirst.indexOf(oldest) + 1)) {
    await t.client.exec(rollbackSql(file));
  }
}

/** One valid row per table in a workspace, so each case breaks exactly one rule. */
async function seedWorkspace(t: TestDb, workspaceId: string) {
  const ownerId = newId();
  const backupId = newId();
  const appId = newId();
  const cycleId = newId();
  const suffix = workspaceId.slice(0, 8);
  await t.db.insert(people).values([
    {id: ownerId, workspaceId, name: 'Ada Owner', email: `ada.${suffix}@example.test`},
    {id: backupId, workspaceId, name: 'Ben Backup', email: `ben.${suffix}@example.test`},
  ]);
  await t.db.insert(apps).values({
    id: appId,
    workspaceId,
    name: 'Northwind Mail',
    kind: 'saas',
    ownerId,
    backupOwnerId: backupId,
  });
  await t.db.insert(reviewCycles).values({
    id: cycleId,
    workspaceId,
    quarter: '2026-Q4',
    startedOn: '2026-10-01',
  });
  return {workspaceId, ownerId, backupId, appId, cycleId};
}

describe('database schema', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
  });

  it('migrating twice is a no-op and leaves the full schema with one default workspace', async () => {
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    await ensureDefaultWorkspace(t.db);

    const tables = await t.client.query<{table_name: string}>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(tables.rows.map((r) => r.table_name)).toEqual(ALL_TABLES);

    const journal = JSON.parse(
      readFileSync(path.join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
    ) as {entries: unknown[]};
    const applied = await t.client.query(`select id from drizzle.__drizzle_migrations`);
    expect(applied.rows).toHaveLength(journal.entries.length);

    const defaults = await t.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.slug, DEFAULT_WORKSPACE_SLUG));
    expect(defaults).toHaveLength(1);
  });

  it('the database itself rejects every row that breaks a listed constraint', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const person = {workspaceId: w.workspaceId, name: 'Cy Person'};
    const app = {workspaceId: w.workspaceId, kind: 'saas', ownerId: w.ownerId, backupOwnerId: w.backupId};
    const alert = {
      workspaceId: w.workspaceId,
      appId: w.appId,
      noticeDeadline: '2026-12-31',
      offsetDays: 30,
      dueOn: '2026-12-01',
    };
    const change = {
      workspaceId: w.workspaceId,
      appId: w.appId,
      role: OWNERSHIP_ROLE.owner,
      toPersonId: w.ownerId,
      reason: OWNERSHIP_CHANGE_REASON.manual,
    };
    const attachment = {
      workspaceId: w.workspaceId,
      appId: w.appId,
      fileName: 'contract.pdf',
      contentType: 'application/pdf',
      sizeBytes: 48213,
    };
    await t.db.insert(noticeAlerts).values({id: newId(), ...alert});
    await t.db.insert(attachments).values({id: newId(), ...attachment, storageKey: 'k-1'});
    await t.db.insert(reviewItems).values({id: newId(), workspaceId: w.workspaceId, cycleId: w.cycleId, appId: w.appId});
    const changeId = newId();
    await t.db.insert(ownershipChanges).values({id: changeId, ...change, fromPersonId: w.backupId});

    const cases: [string, () => Promise<unknown>][] = [
      ['workspaces_slug_unique', () => t.db.insert(workspaces).values({id: newId(), name: 'Copy', slug: DEFAULT_WORKSPACE_SLUG})],
      ['people_email_lowercase', () => t.db.insert(people).values({id: newId(), ...person, email: 'Cy@Example.test'})],
      ['people_workspace_email_unique', () => t.db.insert(people).values({id: newId(), ...person, email: `ada.${w.workspaceId.slice(0, 8)}@example.test`})],
      ['people_status_allowed', () => t.db.insert(people).values({id: newId(), ...person, email: 'cy1@example.test', status: 'retired'})],
      ['people_left_on_matches_status', () => t.db.insert(people).values({id: newId(), ...person, email: 'cy2@example.test', status: PERSON_STATUS.left})],
      ['people_left_on_matches_status', () => t.db.insert(people).values({id: newId(), ...person, email: 'cy3@example.test', leftOn: '2026-09-30'})],
      ['null value in column "name"', () => t.client.query(`insert into people (id, workspace_id, email) values ($1, $2, 'cy4@example.test')`, [newId(), w.workspaceId])],
      ['apps_kind_allowed', () => t.db.insert(apps).values({id: newId(), ...app, name: 'Sheet', kind: 'spreadsheet'})],
      ['apps_owner_not_backup', () => t.db.insert(apps).values({id: newId(), ...app, name: 'Solo', backupOwnerId: w.ownerId})],
      ['apps_notice_before_renewal', () => t.db.insert(apps).values({id: newId(), ...app, name: 'Late', renewalDate: '2026-06-01', noticeDeadline: '2026-07-01'})],
      ['apps_cost_not_negative', () => t.db.insert(apps).values({id: newId(), ...app, name: 'Refund', costCents: -1})],
      ['apps_workspace_name_active_unique', () => t.db.insert(apps).values({id: newId(), ...app, name: 'NORTHWIND MAIL'})],
      ['apps_owner_fk', () => t.db.delete(people).where(eq(people.id, w.ownerId))],
      ['notice_alerts_offset_positive', () => t.db.insert(noticeAlerts).values({id: newId(), ...alert, offsetDays: 0})],
      ['notice_alerts_app_deadline_offset_unique', () => t.db.insert(noticeAlerts).values({id: newId(), ...alert})],
      ['notice_alerts_status_allowed', () => t.db.insert(noticeAlerts).values({id: newId(), ...alert, offsetDays: 60, status: 'snoozed'})],
      ['notice_alerts_sent_has_sent_at', () => t.db.insert(noticeAlerts).values({id: newId(), ...alert, offsetDays: 60, status: NOTICE_ALERT_STATUS.sent})],
      ['notice_alerts_acknowledged_has_acknowledged_at', () => t.db.insert(noticeAlerts).values({id: newId(), ...alert, offsetDays: 60, status: NOTICE_ALERT_STATUS.acknowledged})],
      ['attachments_size_not_negative', () => t.db.insert(attachments).values({id: newId(), ...attachment, sizeBytes: -1, storageKey: 'k-2'})],
      ['attachments_storage_key_unique', () => t.db.insert(attachments).values({id: newId(), ...attachment, storageKey: 'k-1'})],
      ['ownership_changes_from_differs_from_to', () => t.db.insert(ownershipChanges).values({id: newId(), ...change, fromPersonId: w.ownerId})],
      ['ownership_changes_role_allowed', () => t.db.insert(ownershipChanges).values({id: newId(), ...change, role: 'admin'})],
      ['ownership_changes_reason_allowed', () => t.db.insert(ownershipChanges).values({id: newId(), ...change, reason: 'whim'})],
      ['ownership_changes_append_only', () => t.db.update(ownershipChanges).set({reason: OWNERSHIP_CHANGE_REASON.leaver}).where(eq(ownershipChanges.id, changeId))],
      ['review_cycles_workspace_quarter_unique', () => t.db.insert(reviewCycles).values({id: newId(), workspaceId: w.workspaceId, quarter: '2026-Q4', startedOn: '2026-10-02'})],
      ['review_cycles_closed_after_started', () => t.db.insert(reviewCycles).values({id: newId(), workspaceId: w.workspaceId, quarter: '2027-Q1', startedOn: '2027-01-05', closedOn: '2027-01-04'})],
      ['review_items_cycle_app_unique', () => t.db.insert(reviewItems).values({id: newId(), workspaceId: w.workspaceId, cycleId: w.cycleId, appId: w.appId})],
    ];

    for (const [rule, write] of cases) {
      await expect(databaseError(write()), rule).rejects.toThrow(rule);
    }

    // Children cascade: deleting an app removes its alerts; deleting a workspace removes everything.
    await t.db.delete(apps).where(eq(apps.id, w.appId));
    expect(await t.db.select().from(noticeAlerts)).toHaveLength(0);
    expect(await t.db.select().from(ownershipChanges)).toHaveLength(0);
    await t.db.delete(workspaces).where(eq(workspaces.id, w.workspaceId));
    expect(await t.db.select().from(people)).toHaveLength(0);
  });

  it('a row in one workspace cannot reference a person or app in another workspace', async () => {
    const a = await seedWorkspace(t, t.workspaceId);
    const otherId = newId();
    await t.db.insert(workspaces).values({id: otherId, name: 'Fabrikam', slug: 'fabrikam'});
    const b = await seedWorkspace(t, otherId);

    const cases: [string, () => Promise<unknown>][] = [
      ['apps_owner_fk', () => t.db.insert(apps).values({id: newId(), workspaceId: a.workspaceId, name: 'Cross', kind: 'saas', ownerId: b.ownerId, backupOwnerId: a.backupId})],
      ['apps_backup_owner_fk', () => t.db.insert(apps).values({id: newId(), workspaceId: a.workspaceId, name: 'Cross', kind: 'saas', ownerId: a.ownerId, backupOwnerId: b.backupId})],
      ['notice_alerts_app_fk', () => t.db.insert(noticeAlerts).values({id: newId(), workspaceId: a.workspaceId, appId: b.appId, noticeDeadline: '2026-12-31', offsetDays: 30, dueOn: '2026-12-01'})],
      ['notice_alerts_acknowledged_by_fk', () => t.db.insert(noticeAlerts).values({id: newId(), workspaceId: a.workspaceId, appId: a.appId, noticeDeadline: '2026-12-31', offsetDays: 30, dueOn: '2026-12-01', status: NOTICE_ALERT_STATUS.acknowledged, acknowledgedAt: new Date(), acknowledgedById: b.ownerId})],
      ['attachments_app_fk', () => t.db.insert(attachments).values({id: newId(), workspaceId: a.workspaceId, appId: b.appId, fileName: 'msa.pdf', contentType: 'application/pdf', sizeBytes: 1, storageKey: 'x-1'})],
      ['ownership_changes_to_person_fk', () => t.db.insert(ownershipChanges).values({id: newId(), workspaceId: a.workspaceId, appId: a.appId, role: OWNERSHIP_ROLE.owner, toPersonId: b.ownerId, reason: OWNERSHIP_CHANGE_REASON.leaver})],
      ['ownership_changes_from_person_fk', () => t.db.insert(ownershipChanges).values({id: newId(), workspaceId: a.workspaceId, appId: a.appId, role: OWNERSHIP_ROLE.owner, fromPersonId: b.ownerId, toPersonId: a.ownerId, reason: OWNERSHIP_CHANGE_REASON.leaver})],
      ['review_items_app_fk', () => t.db.insert(reviewItems).values({id: newId(), workspaceId: a.workspaceId, cycleId: a.cycleId, appId: b.appId})],
      ['review_items_cycle_fk', () => t.db.insert(reviewItems).values({id: newId(), workspaceId: a.workspaceId, cycleId: b.cycleId, appId: a.appId})],
    ];

    for (const [fk, write] of cases) {
      await expect(databaseError(write()), fk).rejects.toThrow(fk);
    }
  });

  it('the database itself rejects an advisory row that breaks a listed constraint, and advisories go with their dependency', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const dependencyId = newId();
    await t.db.insert(appDependencies).values({id: dependencyId, workspaceId: w.workspaceId, appId: w.appId, name: 'left-pad', currentVersion: '1.3.0'});
    const advisory = {
      workspaceId: w.workspaceId,
      dependencyId,
      advisoryId: 'GHSA-aaaa-1111-bbbb',
      source: ADVISORY_SOURCE.osv,
      severity: ADVISORY_SEVERITY.high,
      position: 0,
    };
    const rowId = newId();
    await t.db.insert(dependencyAdvisories).values({id: rowId, ...advisory});
    const alias = {workspaceId: w.workspaceId, advisoryRowId: rowId, alias: 'CVE-2026-4411', position: 0};
    await t.db.insert(dependencyAdvisoryAliases).values(alias);
    // The same id recorded by hand is another row: the unique key includes the source.
    await t.db.insert(dependencyAdvisories).values({id: newId(), ...advisory, source: ADVISORY_SOURCE.manual, severity: ADVISORY_SEVERITY.unknown});

    const cases: [string, () => Promise<unknown>][] = [
      ['dependency_advisories_dependency_advisory_source_unique', () => t.db.insert(dependencyAdvisories).values({id: newId(), ...advisory, position: 1})],
      ['dependency_advisories_source_allowed', () => t.client.query(`insert into dependency_advisories (id, workspace_id, dependency_id, advisory_id, source, severity, position) values ($1, $2, $3, 'GHSA-x', 'rumour', 'high', 1)`, [newId(), w.workspaceId, dependencyId])],
      ['dependency_advisories_severity_allowed', () => t.client.query(`insert into dependency_advisories (id, workspace_id, dependency_id, advisory_id, source, severity, position) values ($1, $2, $3, 'GHSA-y', 'osv', 'scary', 1)`, [newId(), w.workspaceId, dependencyId])],
      ['null value in column "advisory_id"', () => t.client.query(`insert into dependency_advisories (id, workspace_id, dependency_id, source, severity, position) values ($1, $2, $3, 'osv', 'high', 1)`, [newId(), w.workspaceId, dependencyId])],
      ['dependency_advisories_dependency_fk', () => t.db.insert(dependencyAdvisories).values({id: newId(), ...advisory, dependencyId: newId()})],
      ['dependency_advisory_aliases_pk', () => t.db.insert(dependencyAdvisoryAliases).values({...alias, position: 1})],
      ['dependency_advisory_aliases_advisory_fk', () => t.db.insert(dependencyAdvisoryAliases).values({...alias, advisoryRowId: newId()})],
    ];
    for (const [rule, write] of cases) {
      await expect(databaseError(write()), rule).rejects.toThrow(rule);
    }

    await t.db.delete(appDependencies).where(eq(appDependencies.id, dependencyId));
    expect(await t.db.select().from(dependencyAdvisories)).toHaveLength(0);
    expect(await t.db.select().from(dependencyAdvisoryAliases)).toHaveLength(0);
  });

  it('an advisory cannot point at a dependency in another workspace, nor an alias at an advisory in another workspace', async () => {
    const a = await seedWorkspace(t, t.workspaceId);
    const otherId = newId();
    await t.db.insert(workspaces).values({id: otherId, name: 'Fabrikam', slug: 'fabrikam'});
    const b = await seedWorkspace(t, otherId);
    const theirDependencyId = newId();
    const theirAdvisoryRowId = newId();
    await t.db.insert(appDependencies).values({id: theirDependencyId, workspaceId: b.workspaceId, appId: b.appId, name: 'left-pad', currentVersion: '1.3.0'});
    const advisory = {dependencyId: theirDependencyId, advisoryId: 'GHSA-aaaa-1111-bbbb', source: ADVISORY_SOURCE.osv, severity: ADVISORY_SEVERITY.high, position: 0};
    await t.db.insert(dependencyAdvisories).values({id: theirAdvisoryRowId, workspaceId: b.workspaceId, ...advisory});

    await expect(
      databaseError(t.db.insert(dependencyAdvisories).values({id: newId(), workspaceId: a.workspaceId, ...advisory, advisoryId: 'GHSA-cross'})),
    ).rejects.toThrow('dependency_advisories_dependency_fk');
    await expect(
      databaseError(t.db.insert(dependencyAdvisoryAliases).values({workspaceId: a.workspaceId, advisoryRowId: theirAdvisoryRowId, alias: 'CVE-2026-4411', position: 0})),
    ).rejects.toThrow('dependency_advisory_aliases_advisory_fk');
  });

  it('the database itself rejects a hosting incident that breaks a listed constraint, and incidents go with their hosting row', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const hostingId = newId();
    await t.db.insert(appHosting).values({id: hostingId, workspaceId: w.workspaceId, appId: w.appId, provider: 'AWS', service: 'S3'});
    const incident = {
      workspaceId: w.workspaceId,
      hostingId,
      title: 'Increased error rates',
      impact: INCIDENT_IMPACT.major,
      scope: INCIDENT_SCOPE.service,
      position: 0,
    };
    await t.db.insert(hostingIncidents).values({id: newId(), ...incident});
    // A link and a start time are optional; a second incident takes the next position.
    await t.db.insert(hostingIncidents).values({id: newId(), ...incident, position: 1, url: 'https://health.aws.amazon.com/health/status', startedAt: new Date('2026-11-20T08:15:00Z')});

    const raw = (columns: string, values: string) => () =>
      t.client.query(`insert into hosting_incidents (id, workspace_id, hosting_id, position, ${columns}) values ($1, $2, $3, 2, ${values})`, [newId(), w.workspaceId, hostingId]);
    const cases: [string, () => Promise<unknown>][] = [
      ['hosting_incidents_hosting_position_unique', () => t.db.insert(hostingIncidents).values({id: newId(), ...incident})],
      ['hosting_incidents_title_not_blank', raw('title, impact, scope', `'  ', 'major', 'service'`)],
      ['hosting_incidents_impact_allowed', raw('title, impact, scope', `'t', 'catastrophic', 'service'`)],
      ['hosting_incidents_scope_allowed', raw('title, impact, scope', `'t', 'major', 'galaxy'`)],
      ['null value in column "title"', raw('impact, scope', `'major', 'service'`)],
      ['null value in column "impact"', raw('title, scope', `'t', 'service'`)],
      ['null value in column "scope"', raw('title, impact', `'t', 'major'`)],
      ['hosting_incidents_hosting_fk', () => t.db.insert(hostingIncidents).values({id: newId(), ...incident, hostingId: newId(), position: 2})],
    ];
    for (const [rule, write] of cases) {
      await expect(databaseError(write()), rule).rejects.toThrow(rule);
    }

    await t.db.delete(appHosting).where(eq(appHosting.id, hostingId));
    expect(await t.db.select().from(hostingIncidents)).toHaveLength(0);
  });

  it('a hosting incident cannot point at a hosting row in another workspace', async () => {
    const a = await seedWorkspace(t, t.workspaceId);
    const otherId = newId();
    await t.db.insert(workspaces).values({id: otherId, name: 'Fabrikam', slug: 'fabrikam'});
    const b = await seedWorkspace(t, otherId);
    const theirHostingId = newId();
    await t.db.insert(appHosting).values({id: theirHostingId, workspaceId: b.workspaceId, appId: b.appId, provider: 'AWS', service: 'S3'});

    await expect(
      databaseError(t.db.insert(hostingIncidents).values({
        id: newId(),
        workspaceId: a.workspaceId,
        hostingId: theirHostingId,
        title: 'Increased error rates',
        impact: INCIDENT_IMPACT.major,
        scope: INCIDENT_SCOPE.service,
        position: 0,
      })),
    ).rejects.toThrow('hosting_incidents_hosting_fk');
  });

  it('the database itself rejects a hosting row whose end-of-support date has no source, or whose version is marked inexact without a looked-up date', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const row = {workspaceId: w.workspaceId, appId: w.appId, provider: 'AWS'};
    const lookedUp = {endOfSupportOn: '2027-02-04', endOfSupportSource: END_OF_SUPPORT_SOURCE.endOfLifeDate};
    await t.db.insert(appHosting).values({id: newId(), ...row, service: 'RDS for MySQL', ...lookedUp, isVersionInexact: true});

    const cases: [string, () => Promise<unknown>][] = [
      ['app_hosting_end_of_support_has_source', () => t.db.insert(appHosting).values({id: newId(), ...row, service: 'S3', endOfSupportOn: '2027-02-04'})],
      ['app_hosting_end_of_support_has_source', () => t.db.insert(appHosting).values({id: newId(), ...row, service: 'S3', endOfSupportSource: END_OF_SUPPORT_SOURCE.manual})],
      ['app_hosting_end_of_support_source_allowed', () => t.client.query(`insert into app_hosting (id, workspace_id, app_id, provider, service, end_of_support_on, end_of_support_source) values ($1, $2, $3, 'AWS', 'S3', '2027-02-04', 'a guess')`, [newId(), w.workspaceId, w.appId])],
      ['app_hosting_version_inexact_only_looked_up', () => t.db.insert(appHosting).values({id: newId(), ...row, service: 'S3', isVersionInexact: true})],
      ['app_hosting_version_inexact_only_looked_up', () => t.db.insert(appHosting).values({id: newId(), ...row, service: 'S3', ...lookedUp, endOfSupportSource: END_OF_SUPPORT_SOURCE.manual, isVersionInexact: true})],
    ];
    for (const [rule, write] of cases) {
      await expect(databaseError(write()), rule).rejects.toThrow(rule);
    }
  });

  it('rolling back migration 0005 removes only the hosting check’s table and columns and keeps the dates; migrating again restores them and marks existing dates as typed by hand', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const hostingId = newId();
    await t.db.insert(appHosting).values({
      id: hostingId,
      workspaceId: w.workspaceId,
      appId: w.appId,
      provider: 'Azure',
      service: 'SQL Server',
      runtime: 'Node.js',
      endOfSupportOn: '2027-02-04',
      endOfSupportSource: END_OF_SUPPORT_SOURCE.endOfLifeDate,
    });
    await t.db.insert(hostingIncidents).values({id: newId(), workspaceId: w.workspaceId, hostingId, title: 'Outage', impact: INCIDENT_IMPACT.major, scope: INCIDENT_SCOPE.service, position: 0});
    const columns = async () =>
      (
        await t.client.query<{column_name: string}>(
          `select column_name from information_schema.columns where table_name = 'app_hosting' order by 1`,
        )
      ).rows.map((r) => r.column_name);
    const tables = async () =>
      (
        await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public' order by 1`)
      ).rows.map((r) => r.table_name);
    const before = await columns();

    await rollBackThrough(t, ROLLBACK_0005);
    expect(await columns()).toEqual(before.filter((name) => ![...COLUMNS_0005, ...COLUMNS_0011].includes(name)));
    expect(await tables()).toEqual(
      ALL_TABLES.filter((name) => ![...TABLES_0005, ...TABLES_0006, ...TABLES_0007, ...TABLES_0008, ...TABLES_0009, ...TABLES_0011, ...TABLES_0013, ...TABLES_0014, ...TABLES_0015, ...TABLES_0017, ...TABLES_0021, ...TABLES_0023, ...TABLES_0025, ...TABLES_0027, ...TABLES_0028, ...TABLES_0029, ...TABLES_0030, ...TABLES_0034, ...TABLES_0036, ...TABLES_0037, ...TABLES_0038, ...TABLES_0039, ...TABLES_0040, ...TABLES_0041, ...TABLES_0042, ...TABLES_0043, ...TABLES_0044, ...TABLES_0045, ...TABLES_0046, ...TABLES_0047, ...TABLES_0048, ...TABLES_0049, ...TABLES_0050, ...TABLES_0051, ...TABLES_0052, ...TABLES_0053, ...TABLES_0056, ...TABLES_0057, ...TABLES_0058, ...TABLES_0062].includes(name)),
    );
    const kept = await t.client.query<{end_of_support_on: string}>(`select end_of_support_on::text from app_hosting`);
    expect(kept.rows).toEqual([{end_of_support_on: '2027-02-04'}]);

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(before);
    expect(await tables()).toEqual(ALL_TABLES);
    const [restored] = await t.db.select().from(appHosting).where(eq(appHosting.id, hostingId));
    expect(restored).toMatchObject({endOfSupportOn: '2027-02-04', endOfSupportSource: END_OF_SUPPORT_SOURCE.manual, runtime: null, isVersionInexact: false});
    expect(await t.db.select().from(hostingIncidents)).toHaveLength(0);
  });

  it('migration 0003 moves stored advisories and hand-recorded ids into tables, and its rollback puts them back in the old columns', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    await rollBackThrough(t, ROLLBACK_0003);
    const advisories = [
      {id: 'GHSA-qqqq-1111-aaaa', aliases: ['CVE-2026-4411', 'PYSEC-2026-7'], severity: 'high', summary: 'Prototype pollution in merge()', url: 'https://osv.dev/vulnerability/GHSA-qqqq-1111-aaaa'},
      {id: 'MAL-2026-0042', aliases: [], severity: 'critical', summary: '', url: 'https://osv.dev/vulnerability/MAL-2026-0042'},
    ];
    const vulnerabilities = ['INTERNAL-77', 'cve-2026-4411'];
    // Odd stored JSON the copy must skip without failing: not objects, no text id, a repeated id.
    const odd = [{aliases: ['no id']}, null, 'text', {id: 7}, {...advisories[0], summary: 'repeat'}];
    const quillId = newId();
    const brokenId = newId();
    const insertOld = `insert into app_dependencies (id, workspace_id, app_id, name, current_version, vulnerabilities, advisories) values ($1, $2, $3, $4, '3.9.0', $5, $6)`;
    await t.client.query(insertOld, [quillId, w.workspaceId, w.appId, 'quill-forms', vulnerabilities, JSON.stringify([...advisories, ...odd])]);
    await t.client.query(insertOld, [brokenId, w.workspaceId, w.appId, 'tally-ui', [], JSON.stringify({not: 'a list'})]);

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    const stored = await t.client.query<{advisory_id: string; source: string; severity: string; position: number}>(
      `select advisory_id, source, severity, position from dependency_advisories where dependency_id = $1 order by source, position`,
      [quillId],
    );
    expect(stored.rows).toEqual([
      {advisory_id: 'INTERNAL-77', source: 'manual', severity: 'unknown', position: 0},
      {advisory_id: 'cve-2026-4411', source: 'manual', severity: 'unknown', position: 1},
      {advisory_id: 'GHSA-qqqq-1111-aaaa', source: 'osv', severity: 'high', position: 0},
      {advisory_id: 'MAL-2026-0042', source: 'osv', severity: 'critical', position: 1},
    ]);
    const [quill, tally] = await listDependencies(t.db, w.workspaceId, w.appId);
    expect(quill).toMatchObject({name: 'quill-forms', vulnerabilities, advisories});
    expect(tally).toMatchObject({name: 'tally-ui', vulnerabilities: [], advisories: []});

    await rollBackThrough(t, ROLLBACK_0003);
    const old = await t.client.query<{vulnerabilities: string[]; advisories: unknown}>(
      `select vulnerabilities, advisories from app_dependencies where id = $1`,
      [quillId],
    );
    expect(old.rows).toEqual([{vulnerabilities, advisories}]);
  });

  it('the database itself rejects an Idempotency-Key row whose resource or counts do not fit its kind', async () => {
    const row = {workspaceId: t.workspaceId, requestHash: 'h', statusCode: 200};
    const counts = {countAdded: 1, countUpdated: 0, countUnchanged: 2, countRemoved: 0};
    await t.db.insert(idempotencyKeys).values({...row, key: 'claimed'});
    await t.db.insert(idempotencyKeys).values({...row, key: 'person', resourceKind: RESOURCE_KIND.person, resourceId: newId()});
    await t.db.insert(idempotencyKeys).values({...row, key: 'import', resourceKind: RESOURCE_KIND.dependencyImport, resourceId: newId(), ...counts});

    const cases: [string, () => Promise<unknown>][] = [
      ['idempotency_keys_pk', () => t.db.insert(idempotencyKeys).values({...row, key: 'claimed'})],
      ['idempotency_keys_resource_kind_allowed', () => t.client.query(`insert into idempotency_keys (workspace_id, key, request_hash, status_code, resource_kind, resource_id) values ($1, 'k1', 'h', 200, 'invoice', $2)`, [t.workspaceId, newId()])],
      ['idempotency_keys_resource_kind_with_id', () => t.db.insert(idempotencyKeys).values({...row, key: 'k2', resourceKind: RESOURCE_KIND.app})],
      ['idempotency_keys_resource_kind_with_id', () => t.db.insert(idempotencyKeys).values({...row, key: 'k3', resourceId: newId()})],
      ['idempotency_keys_counts_only_for_import', () => t.db.insert(idempotencyKeys).values({...row, key: 'k4', resourceKind: RESOURCE_KIND.app, resourceId: newId(), ...counts})],
      ['idempotency_keys_counts_only_for_import', () => t.db.insert(idempotencyKeys).values({...row, key: 'k5', resourceKind: RESOURCE_KIND.dependencyImport, resourceId: newId()})],
      ['idempotency_keys_counts_only_for_import', () => t.db.insert(idempotencyKeys).values({...row, key: 'k6', resourceKind: RESOURCE_KIND.dependencyImport, resourceId: newId(), ...counts, countRemoved: null})],
    ];
    for (const [rule, write] of cases) {
      await expect(databaseError(write()), rule).rejects.toThrow(rule);
    }
  });

  it('migration 0004 forgets the stored Idempotency-Keys, which held a JSON copy of the response, and so does its rollback', async () => {
    const columns = async () =>
      (
        await t.client.query<{column_name: string}>(
          `select column_name from information_schema.columns where table_name = 'idempotency_keys' order by 1`,
        )
      ).rows.map((r) => r.column_name);
    const keys = async () => (await t.client.query(`select key from idempotency_keys`)).rows;
    const relational = await columns();
    expect(relational).not.toContain('response_body');

    await t.db.insert(idempotencyKeys).values({workspaceId: t.workspaceId, key: 'new-shape', requestHash: 'h', statusCode: 200});
    await rollBackThrough(t, ROLLBACK_0004);
    expect(await columns()).toEqual(['created_at', 'key', 'request_hash', 'response_body', 'status_code', 'workspace_id']);
    expect(await keys()).toEqual([]);

    await t.client.query(
      `insert into idempotency_keys (workspace_id, key, request_hash, status_code, response_body) values ($1, 'old-shape', 'h', 201, $2)`,
      [t.workspaceId, JSON.stringify({person: {name: 'Fay'}})],
    );
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(relational);
    expect(await keys()).toEqual([]);
  });

  it('the database has no JSON or array columns: every column is a plain relational type', async () => {
    const columns = await t.client.query<{table_name: string; column_name: string; data_type: string}>(
      `select table_name, column_name, data_type from information_schema.columns
       where table_schema = 'public' and data_type in ('json', 'jsonb', 'ARRAY')
       order by 1, 2`,
    );
    expect(columns.rows).toEqual([]);

    // The guard itself works: it sees a body column the moment one is added back.
    await t.client.exec(`alter table idempotency_keys add column response_body jsonb; alter table app_dependencies add column tags text[]`);
    const reintroduced = await t.client.query<{column_name: string}>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and data_type in ('json', 'jsonb', 'ARRAY')
       order by 1`,
    );
    expect(reintroduced.rows.map((r) => r.column_name)).toEqual(['response_body', 'tags']);
  });

  it('rolling back migration 0001 removes only its tables, and migrating again restores them', async () => {
    // Rollbacks run newest first: 0009…0002 changed tables that 0001 created.
    await rollBackThrough(t, ROLLBACK_0001);
    const after = await t.client.query<{table_name: string}>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(after.rows.map((r) => r.table_name)).toEqual(
      ALL_TABLES.filter((n) => ![...TABLES_0001, ...TABLES_0003, ...TABLES_0005, ...TABLES_0006, ...TABLES_0007, ...TABLES_0008, ...TABLES_0009, ...TABLES_0011, ...TABLES_0013, ...TABLES_0014, ...TABLES_0015, ...TABLES_0017, ...TABLES_0021, ...TABLES_0023, ...TABLES_0025, ...TABLES_0027, ...TABLES_0028, ...TABLES_0029, ...TABLES_0030, ...TABLES_0034, ...TABLES_0036, ...TABLES_0037, ...TABLES_0038, ...TABLES_0039, ...TABLES_0040, ...TABLES_0041, ...TABLES_0042, ...TABLES_0043, ...TABLES_0044, ...TABLES_0045, ...TABLES_0046, ...TABLES_0047, ...TABLES_0048, ...TABLES_0049, ...TABLES_0050, ...TABLES_0051, ...TABLES_0052, ...TABLES_0053, ...TABLES_0056, ...TABLES_0057, ...TABLES_0058, ...TABLES_0062].includes(n)),
    );

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    const restored = await t.client.query<{table_name: string}>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(restored.rows.map((r) => r.table_name)).toEqual(ALL_TABLES);
  });

  it('migration 0013 copies each application\'s renewal date and notice deadline into its first contract version (gap → notice period; deadline alone → set by hand); the old columns stay; its rollback keeps the apps', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    await rollBackThrough(t, ROLLBACK_0013);
    const app = async (name: string, renewal: string | null, notice: string | null) => {
      const id = newId();
      await t.client.query(
        `insert into apps (id, workspace_id, name, kind, owner_id, renewal_date, notice_deadline) select $1, $2, $3, 'saas', owner_id, $4, $5 from apps where id = $6`,
        [id, t.workspaceId, name, renewal, notice, w.appId],
      );
      return id;
    };
    const both = await app('Both dates', '2027-03-31', '2027-01-30');
    const onlyNotice = await app('Notice only', null, '2027-02-01');
    const onlyRenewal = await app('Renewal only', '2027-06-30', null);
    const farApart = await app('Far apart', '2040-01-01', '2027-01-01');
    await app('No dates', null, null);

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    const rows = await t.client.query<{app_id: string; renewal: string | null; period: number | null; override: string | null; by: string}>(
      `select app_id, renewal_date::text as renewal, notice_period_days as period, deadline_override::text as override, created_by as by from app_contracts`,
    );
    const byApp = new Map(rows.rows.map((row) => [row.app_id, row]));
    expect(byApp.get(both)).toMatchObject({renewal: '2027-03-31', period: 60, override: null, by: CONTRACT_COPIED_BY});
    expect(byApp.get(onlyNotice)).toMatchObject({renewal: null, period: null, override: '2027-02-01'});
    expect(byApp.get(onlyRenewal)).toMatchObject({renewal: '2027-06-30', period: null, override: null});
    expect(byApp.get(farApart)).toMatchObject({renewal: '2040-01-01', period: null, override: '2027-01-01'});
    expect(rows.rows).toHaveLength(4);
    const kept = await t.client.query<{notice: string}>(`select notice_deadline::text as notice from apps where id = $1`, [both]);
    expect(kept.rows).toEqual([{notice: '2027-01-30'}]);

    await rollBackThrough(t, ROLLBACK_0013);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from apps where workspace_id = $1`, [t.workspaceId])).rows[0].n).toBeGreaterThanOrEqual(6);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
  });

  it('migration 0012 gives every workspace v1 scoring and refuses an unknown version; its rollback keeps the workspaces', async () => {
    const version = async () => (await t.client.query<{v: string}>(`select scoring_version as v from workspaces where id = $1`, [t.workspaceId])).rows[0].v;
    expect(await version()).toBe('v1');
    await expect(t.client.query(`update workspaces set scoring_version = 'v3' where id = $1`, [t.workspaceId])).rejects.toThrow(/workspaces_scoring_version_allowed/);

    await rollBackThrough(t, ROLLBACK_0012);
    const columns = await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'workspaces' order by 1`);
    expect(columns.rows.map((row) => row.column_name)).not.toEqual(expect.arrayContaining(COLUMNS_0012));
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from workspaces where id = $1`, [t.workspaceId])).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await version()).toBe('v1');
  });

  it('migration 0011 copies each clean hosting check time into last_good_check_at and leaves failed checks without one; its rollback keeps health_checked_at', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    await rollBackThrough(t, ROLLBACK_0011);
    const insert = (service: string, error: string | null) =>
      t.client.query(
        `insert into app_hosting (id, workspace_id, app_id, provider, service, health_checked_at, health_error) values ($1, $2, $3, 'Azure', $4, '2026-11-01T06:00:00Z', $5)`,
        [newId(), t.workspaceId, w.appId, service, error],
      );
    await insert('Clean', null);
    await insert('Failed', 'Azure status could not be reached (HTTP 503)');

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    const rows = await t.client.query<{service: string; checked: string; good: string | null}>(
      `select service, health_checked_at::text as checked, last_good_check_at::text as good from app_hosting where service in ('Clean', 'Failed') order by service`,
    );
    expect(rows.rows.map((row) => [row.service, row.good === row.checked, row.good])).toEqual([
      ['Clean', true, rows.rows[0].checked],
      ['Failed', false, null],
    ]);

    await rollBackThrough(t, ROLLBACK_0011);
    const kept = await t.client.query<{n: number}>(`select count(*)::int as n from app_hosting where health_checked_at is not null and service in ('Clean', 'Failed')`);
    expect(kept.rows[0].n).toBe(2);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
  });

  it('rolling back migration 0017 removes users, memberships and sessions and who acted on each event; the events stay and migrating again restores the tables', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const userId = newId();
    await t.client.query(`insert into users (id, name, email, password_hash) values ($1, 'Morgan Admin', 'morgan@example.test', 'scrypt$1$1$1$a$b')`, [userId]);
    await t.client.query(`insert into memberships (id, workspace_id, user_id, role) values ($1, $2, $3, 'admin')`, [newId(), t.workspaceId, userId]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, actor_user_id, action, subject_kind, subject_id, app_id) values ($1, $2, now(), 'Morgan Admin', $3, 'app.archived', 'app', $4, $4)`,
      [newId(), t.workspaceId, userId, w.appId],
    );
    await rollBackThrough(t, ROLLBACK_0017);
    const tables = (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    expect(tables.filter((name) => TABLES_0017.includes(name))).toEqual([]);
    expect((await t.client.query<{actor: string}>(`select actor from audit_events where app_id = $1`, [w.appId])).rows).toEqual([{actor: 'Morgan Admin'}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    const restored = (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    expect(TABLES_0017.every((name) => restored.includes(name))).toBe(true);
  });

  it('[82] migration 0032 only adds the Cognito subject and issuer columns, every user kept; its rollback drops just those', async () => {
    const userColumns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'users'`)).rows.map((row) => row.column_name);
    const userId = newId();
    await t.client.query(`insert into users (id, name, email, password_hash) values ($1, 'Morgan Admin', 'morgan@example.test', 'scrypt$x')`, [userId]);
    expect((await t.client.query(`select auth_subject from users`)).rows).toEqual([{auth_subject: null}]);
    await t.client.query(`update users set auth_subject = 'sub-1' where id = $1`, [userId]);
    await rollBackThrough(t, ROLLBACK_0032);
    expect(await userColumns()).not.toContain('auth_subject');
    expect(await userColumns()).not.toContain('auth_issuer');
    expect(await userColumns()).toContain('email_verified_at');
    expect((await t.client.query(`select id from users`)).rows).toEqual([{id: userId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await userColumns()).toContain('auth_subject');
  });

  it('migration 0031 only adds when an email was verified and who created a workspace with which key; its rollback drops just those and keeps users and workspaces', async () => {
    const columns = async (table: string) => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = $1`, [table])).rows.map((row) => row.column_name);
    const userId = newId();
    await t.client.query(`insert into users (id, name, email, password_hash) values ($1, 'Morgan Admin', 'morgan@example.test', 'scrypt$1$1$1$a$b')`, [userId]);
    expect((await t.client.query(`select email_verified_at from users`)).rows).toEqual([{email_verified_at: null}]);
    await rollBackThrough(t, ROLLBACK_0031);
    expect(await columns('users')).not.toContain('email_verified_at');
    expect(await columns('workspaces')).not.toEqual(expect.arrayContaining(['created_by_user_id']));
    expect((await t.client.query(`select id from users`)).rows).toEqual([{id: userId}]);
    expect((await t.client.query(`select id from workspaces`)).rows).toEqual([{id: t.workspaceId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns('users')).toContain('email_verified_at');
    expect(await columns('workspaces')).toEqual(expect.arrayContaining(['created_by_user_id', 'creation_key']));
  });

  it('migration 0030 only adds workspace invitations and when a membership was last used, with every membership kept; its rollback drops just those and keeps the events', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const membershipColumns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'memberships'`)).rows.map((row) => row.column_name);
    const userId = newId();
    await t.client.query(`insert into users (id, name, email, password_hash) values ($1, 'Morgan Admin', 'morgan@example.test', 'scrypt$1$1$1$a$b')`, [userId]);
    await t.client.query(`insert into memberships (id, workspace_id, user_id, role) values ($1, $2, $3, 'admin')`, [newId(), t.workspaceId, userId]);
    expect((await t.client.query(`select last_used_at from memberships`)).rows).toEqual([{last_used_at: null}]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'Morgan Admin', 'workspace.renamed', 'workspace', $2)`,
      [newId(), t.workspaceId],
    );
    await rollBackThrough(t, ROLLBACK_0030);
    expect((await tables()).filter((name) => TABLES_0030.includes(name))).toEqual([]);
    expect(await membershipColumns()).not.toContain('last_used_at');
    expect((await t.client.query(`select user_id from memberships`)).rows).toEqual([{user_id: userId}]);
    expect((await t.client.query(`select action from audit_events`)).rows).toEqual([{action: 'workspace.renamed'}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0030));
    expect(await membershipColumns()).toContain('last_used_at');
  });

  it('migration 0029 only adds app icons and the website column, with every existing app kept; its rollback drops just those', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const appColumns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'apps'`)).rows.map((row) => row.column_name);
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0029));
    expect((await t.client.query<{website_url: string | null}>(`select website_url from apps where id = $1`, [w.appId])).rows).toEqual([{website_url: null}]);
    await rollBackThrough(t, ROLLBACK_0029);
    expect((await tables()).filter((name) => TABLES_0029.includes(name))).toEqual([]);
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0028));
    expect(await appColumns()).not.toEqual(expect.arrayContaining(COLUMNS_0029));
    expect((await t.client.query(`select id from apps`)).rows).toEqual([{id: w.appId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0029));
  });

  it('migration 0028 only adds the access table, its audit actions and its idempotency resources; its rollback drops just that table and keeps the events', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const resourceKinds = async () =>
      (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'idempotency_keys_resource_kind_allowed'`)).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0028));
    expect(await resourceKinds()).toContain("'access_import'");
    await t.client.query(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'Morgan Admin', 'app.access_added', 'app', $2)`, [newId(), t.workspaceId]);
    await rollBackThrough(t, ROLLBACK_0028);
    expect((await tables()).filter((name) => TABLES_0028.includes(name))).toEqual([]);
    expect(await resourceKinds()).not.toContain("'access_import'");
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'app.access_added'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0028));
  });

  it('migration 0027 adds AI agent connections and the agent column on sessions; its rollback revokes running agent sessions, then drops only those', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const sessionColumns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'user_sessions'`)).rows.map((row) => row.column_name);
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0027));
    expect(await sessionColumns()).toContain('agent_name');
    const userId = newId();
    await t.client.query(`insert into users (id, email, name, password_hash) values ($1, 'agent-owner@example.test', 'Morgan Admin', 'x')`, [userId]);
    await t.client.query(`insert into user_sessions (id, workspace_id, user_id, token_hash, expires_at, agent_name) values ($1, $2, $3, 'h-agent', now() + interval '1 hour', 'Claude')`, [newId(), t.workspaceId, userId]);
    await t.client.query(`insert into user_sessions (id, workspace_id, user_id, token_hash, expires_at) values ($1, $2, $3, 'h-person', now() + interval '7 days')`, [newId(), t.workspaceId, userId]);
    await rollBackThrough(t, ROLLBACK_0027);
    expect((await tables()).filter((name) => TABLES_0027.includes(name))).toEqual([]);
    expect(await sessionColumns()).not.toContain('agent_name');
    const revoked = (await t.client.query<{hash: string; revoked: boolean}>(`select token_hash as hash, revoked_at is not null as revoked from user_sessions order by token_hash`)).rows;
    expect(revoked).toEqual([{hash: 'h-agent', revoked: true}, {hash: 'h-person', revoked: false}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0027));
  });

  it('migration 0026 only adds the notice summaries setting (off) and its audit action; its rollback drops just those and keeps the events', async () => {
    const columns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'workspaces'`)).rows.map((row) => row.column_name);
    expect((await t.client.query<{on: boolean}>(`select notice_summaries_enabled as on from workspaces where id = $1`, [t.workspaceId])).rows[0].on).toBe(false);
    await t.client.query(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, from_value, to_value) values ($1, $2, now(), 'Morgan Admin', 'workspace.notice_summaries_changed', 'workspace', $2, 'off', 'on')`, [newId(), t.workspaceId]);
    await rollBackThrough(t, ROLLBACK_0026);
    expect(await columns()).not.toContain('notice_summaries_enabled');
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'workspace.notice_summaries_changed'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toContain('notice_summaries_enabled');
  });

  it('[85] migration 0037 only adds the deploy report, change log and proposal tables, two nullable columns, and widens two checks; its rollback drops just those and keeps every app and key', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    const added = async () =>
      (
        await t.client.query<{column: string; is_nullable: string}>(
          `select table_name || '.' || column_name as column, is_nullable from information_schema.columns where (table_name, column_name) in (('api_keys', 'app_id'), ('app_dependencies', 'deploy_component')) order by 1`,
        )
      ).rows;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0037));
    expect(await added()).toEqual([
      {column: 'api_keys.app_id', is_nullable: 'YES'},
      {column: 'app_dependencies.deploy_component', is_nullable: 'YES'},
    ]);
    expect(await check('api_key_scopes_scope_allowed')).toContain("'deploys:write'");
    expect(await check('idempotency_keys_resource_kind_allowed')).toContain("'proposal'");
    const appsBefore = (await t.client.query<{n: number}>(`select count(*)::int as n from apps`)).rows[0].n;
    await rollBackThrough(t, ROLLBACK_0037);
    expect((await tables()).filter((name) => TABLES_0037.includes(name))).toEqual([]);
    expect(await check('api_key_scopes_scope_allowed')).not.toContain("'deploys:write'");
    expect(await added()).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from apps`)).rows[0].n).toBe(appsBefore);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0037));
  });

  it('[99] S04: migration 0048 only adds the CIMA risk and due diligence tables and widens the audit and idempotency checks; existing arrangements keep their due diligence, and its rollback drops just those tables and keeps every audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0048));
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_risk'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const entityId = newId();
    const providerId = newId();
    const arrangementId = newId();
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into cima_providers (id, workspace_id, entity_id, legal_name) values ($1, $2, $3, 'Northwind Cloud Ltd')`, [providerId, workspaceId, entityId]);
    // An arrangement whose due diligence was set by hand before [99]: it is kept as it was.
    await t.client.query(`insert into cima_arrangements (id, workspace_id, entity_id, provider_id, service, due_diligence_status) values ($1, $2, $3, $4, 'Hosting', 'complete')`, [arrangementId, workspaceId, entityId, providerId]);
    await t.client.query(`insert into cima_risks (id, workspace_id, entity_id, title, inherent_likelihood, inherent_impact) values ($1, $2, $3, 'Provider outage', 4, 5)`, [newId(), workspaceId, entityId]);
    await t.client.query(`insert into cima_due_diligence_checks (id, workspace_id, entity_id, arrangement_id, area, result, checked_on) values ($1, $2, $3, $4, 'security', 'satisfactory', '2026-11-02')`, [newId(), workspaceId, entityId, arrangementId]);
    // A check pinned to another entity's arrangement, or a rating outside 1 to 5, is refused by the database.
    await expect(t.client.query(`insert into cima_due_diligence_checks (id, workspace_id, entity_id, arrangement_id, area, result, checked_on) values ($1, $2, $3, $4, 'exit', 'satisfactory', '2026-11-02')`, [newId(), workspaceId, newId(), arrangementId])).rejects.toThrow();
    await expect(t.client.query(`insert into cima_risks (id, workspace_id, entity_id, title, inherent_likelihood) values ($1, $2, $3, 'Odd', 6)`, [newId(), workspaceId, entityId])).rejects.toThrow();
    // An exception covers only the due diligence gaps, recorded one row each.
    const exceptionId = newId();
    await t.client.query(
      `insert into cima_due_diligence_exceptions (id, workspace_id, entity_id, arrangement_id, reason, expires_on, requested_by_name, requested_at) values ($1, $2, $3, $4, 'Audit report due', '2027-01-31', 'Morgan Admin', now())`,
      [exceptionId, workspaceId, entityId, arrangementId],
    );
    await t.client.query(`insert into cima_exception_gaps (id, workspace_id, entity_id, exception_id, gap) values ($1, $2, $3, $4, 'due_diligence_missing')`, [newId(), workspaceId, entityId, exceptionId]);
    await expect(t.client.query(`insert into cima_exception_gaps (id, workspace_id, entity_id, exception_id, gap) values ($1, $2, $3, $4, 'contract_missing')`, [newId(), workspaceId, entityId, exceptionId])).rejects.toThrow();
    await t.client.query(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.risk_added', 'cima_risk', $3)`, [newId(), workspaceId, entityId]);
    await rollBackThrough(t, ROLLBACK_0048);
    expect((await tables()).filter((name) => TABLES_0048.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.risk_added'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{due_diligence_status: string}>(`select due_diligence_status from cima_arrangements`)).rows).toEqual([{due_diligence_status: 'complete'}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0048));
  });

  it('[97] S04: migration 0045 only adds the CIMA provider tables and widens the audit and idempotency checks; existing apps and entities keep their ids, and its rollback drops just those tables and keeps every audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0045));
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_arrangement'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const appIds = (await t.client.query<{id: string}>(`select id from apps order by id`)).rows;
    const entityId = newId();
    const providerId = newId();
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into cima_providers (id, workspace_id, entity_id, legal_name) values ($1, $2, $3, 'Northwind Cloud Ltd')`, [providerId, workspaceId, entityId]);
    await t.client.query(`insert into cima_arrangements (id, workspace_id, entity_id, provider_id, service) values ($1, $2, $3, $4, 'Hosting')`, [newId(), workspaceId, entityId, providerId]);
    // Materiality left out is unknown (null), never "not material".
    expect((await t.client.query<{materiality: string | null; status: string}>(`select materiality, status from cima_arrangements`)).rows).toEqual([{materiality: null, status: 'active'}]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.provider_added', 'cima_provider', $3)`,
      [newId(), workspaceId, providerId],
    );
    await rollBackThrough(t, ROLLBACK_0045);
    expect((await tables()).filter((name) => TABLES_0045.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.provider_added'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{id: string}>(`select id from legal_entities`)).rows).toEqual([{id: entityId}]);
    expect((await t.client.query<{id: string}>(`select id from apps order by id`)).rows).toEqual(appIds);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0045));
  });

  it('[133] migration 0059 only widens the package file names to take yarn.lock, keeping every row; its rollback narrows them for new rows only', async () => {
    const check = async () => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'app_package_files_file_name_allowed'`)).rows[0].definition;
    for (const file of ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'package.json']) {
      expect(await check()).toContain(`'${file}'`);
    }
    const {appId} = await seedWorkspace(t, t.workspaceId);
    await t.client.query(`insert into app_package_files (workspace_id, app_id, file_name, read_at) values ($1, $2, 'yarn.lock', now())`, [t.workspaceId, appId]);
    await rollBackThrough(t, ROLLBACK_0059);
    expect(await check()).not.toContain("'yarn.lock'");
    expect((await t.client.query(`select file_name from app_package_files`)).rows).toEqual([{file_name: 'yarn.lock'}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await check()).toContain("'yarn.lock'");
  });

  it('[132] migration 0058 only adds the package file tables: a file name and a kind of skip are one of the listed ones, and its rollback drops just those tables and keeps every app and package', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const count = async (sql: string) => (await t.client.query<{n: number}>(sql)).rows[0].n;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0058));
    const {appId} = await seedWorkspace(t, t.workspaceId);
    const file = `insert into app_package_files (workspace_id, app_id, file_name, read_at) values ($1, $2, $3, now())`;
    await expect(databaseError(t.client.query(file, [t.workspaceId, appId, 'Gemfile.lock']))).rejects.toThrow(/app_package_files_file_name_allowed/);
    await t.client.query(file, [t.workspaceId, appId, 'pnpm-lock.yaml']);
    const skip = `insert into app_package_file_skips (workspace_id, app_id, kind, name, position) values ($1, $2, $3, $4, 0)`;
    await t.client.query(skip, [t.workspaceId, appId, 'unread_importer', 'packages/api']);
    await expect(databaseError(t.client.query(skip, [t.workspaceId, appId, 'note', 'anything']))).rejects.toThrow(/app_package_file_skips_kind_allowed/);
    const before = {apps: await count(`select count(*)::int as n from apps`), packages: await count(`select count(*)::int as n from app_dependencies`)};
    await rollBackThrough(t, ROLLBACK_0058);
    expect((await tables()).filter((name) => TABLES_0058.includes(name))).toEqual([]);
    expect({apps: await count(`select count(*)::int as n from apps`), packages: await count(`select count(*)::int as n from app_dependencies`)}).toEqual(before);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0058));
  });

  it('[157] migration 0063 only adds two nullable source_host columns; its rollback drops just those and keeps every app and package', async () => {
    const added = async () =>
      (
        await t.client.query<{column: string; is_nullable: string}>(
          `select table_name || '.' || column_name as column, is_nullable from information_schema.columns where column_name = 'source_host' order by 1`,
        )
      ).rows;
    const count = async (sql: string) => (await t.client.query<{n: number}>(sql)).rows[0].n;
    expect(await added()).toEqual([
      {column: 'app_dependencies.source_host', is_nullable: 'YES'},
      {column: 'app_indirect_packages.source_host', is_nullable: 'YES'},
    ]);
    await seedWorkspace(t, t.workspaceId);
    await t.client.query(`update app_dependencies set source_host = 'cdn.sheetjs.com'`);
    const before = {apps: await count(`select count(*)::int as n from apps`), packages: await count(`select count(*)::int as n from app_dependencies`)};
    await rollBackThrough(t, ROLLBACK_0063);
    expect(await added()).toEqual([]);
    expect({apps: await count(`select count(*)::int as n from apps`), packages: await count(`select count(*)::int as n from app_dependencies`)}).toEqual(before);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect((await added()).length).toBe(2);
  });

  it('[150] migration 0062 only adds the repository package versions and four nullable columns; an app holds each name and version once; its rollback drops just those and keeps every app and package', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const added = async () =>
      (
        await t.client.query<{column: string; is_nullable: string}>(
          `select table_name || '.' || column_name as column, is_nullable from information_schema.columns where (table_name, column_name) in (('deploy_reports', 'branch'), ('dependency_advisories', 'fixed_version'), ('dependency_advisories', 'highest_fixed_version'), ('indirect_package_advisories', 'highest_fixed_version')) order by 1`,
        )
      ).rows;
    const count = async (sql: string) => (await t.client.query<{n: number}>(sql)).rows[0].n;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0062));
    expect(await added()).toEqual([
      {column: 'dependency_advisories.fixed_version', is_nullable: 'YES'},
      {column: 'dependency_advisories.highest_fixed_version', is_nullable: 'YES'},
      {column: 'deploy_reports.branch', is_nullable: 'YES'},
      {column: 'indirect_package_advisories.highest_fixed_version', is_nullable: 'YES'},
    ]);
    const {appId} = await seedWorkspace(t, t.workspaceId);
    const version = `insert into app_repository_packages (id, workspace_id, app_id, name, version) values ($1, $2, $3, $4, $5)`;
    await t.client.query(version, [newId(), t.workspaceId, appId, 'cross-spawn', '7.1.2']);
    await expect(databaseError(t.client.query(version, [newId(), t.workspaceId, appId, 'Cross-Spawn', '7.1.2']))).rejects.toThrow(/app_repository_packages_app_name_version_unique/);
    const before = {apps: await count(`select count(*)::int as n from apps`), packages: await count(`select count(*)::int as n from app_dependencies`)};
    await rollBackThrough(t, ROLLBACK_0062);
    expect((await tables()).filter((name) => TABLES_0062.includes(name))).toEqual([]);
    expect(await added()).toEqual([]);
    expect({apps: await count(`select count(*)::int as n from apps`), packages: await count(`select count(*)::int as n from app_dependencies`)}).toEqual(before);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0062));
  });

  it('[143] migration 0061 only widens the audit check for an application linked from its Code link; its rollback keeps every audit event and app', async () => {
    const check = async () => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'audit_events_action_allowed'`)).rows[0].definition;
    // The widened check keeps every action main has ([129]'s 0056), with the one for a link from a Code link.
    expect(await check()).toEqual(expect.stringContaining("'dependency.not_affected_withdrawn'"));
    expect(await check()).toEqual(expect.stringContaining("'app.repository_linked'"));
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [personId, appId] = [newId(), newId()];
    await t.client.query(`insert into people (id, workspace_id, name, email) values ($1, $2, 'Marina Shore', 'marina@example.test')`, [personId, workspaceId]);
    await t.client.query(`insert into apps (id, workspace_id, name, kind, owner_id) values ($1, $2, 'Harbour Bookings', 'in_house', $3)`, [appId, workspaceId, personId]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id, to_value, note) values ($1, $2, now(), 'System', 'app.repository_linked', 'app', $3, $3, 'github', 'GitHub')`,
      [newId(), workspaceId, appId],
    );
    await rollBackThrough(t, ROLLBACK_0061);
    expect(await check()).not.toContain("'app.repository_linked'");
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'app.repository_linked'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from apps where id = $1`, [appId])).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await check()).toEqual(expect.stringContaining("'app.repository_linked'"));
  });

  it('[130] migration 0057 only adds the indirect package tables and widens the change kind and source checks, keeping every kind and source main has; an app holds a package once per name and version, and one Not affected record in force on each; its rollback drops just those tables and keeps every app and fact', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    const count = async (sql: string) => (await t.client.query<{n: number}>(sql)).rows[0].n;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0057));
    const kinds = await check('change_log_entries_kind_allowed');
    for (const kind of ['package_added', 'package_removed', 'package_changed', 'notice_resolved', 'sign_in_people_changed', 'runtime_changed', 'indirect_packages_changed', 'advisory_found']) {
      expect(kinds).toContain(`'${kind}'`);
    }
    for (const name of ['change_log_entries_source_allowed', 'proposals_source_allowed']) {
      const sources = await check(name);
      for (const source of ['deploy_report', 'github', 'azure_devops', 'azure', 'entra_id', 'file_import']) {
        expect(sources).toContain(`'${source}'`);
      }
    }
    const {appId} = await seedWorkspace(t, t.workspaceId);
    const mark = `insert into indirect_not_affected (id, workspace_id, app_id, advisory_id, package_name, version, reason, decided_by_name, decided_at) values ($1, $2, $3, 'GHSA-dbug-1111-aaaa', 'debug', '2.6.9', $4, 'Marina Shore', now())`;
    await t.client.query(mark, [newId(), t.workspaceId, appId, 'Only the patched build of debug ships here.']);
    await expect(databaseError(t.client.query(mark, [newId(), t.workspaceId, appId, 'Marked again by someone else.']))).rejects.toThrow(/indirect_not_affected_active_unique/);
    await expect(databaseError(t.client.query(mark.replace("'2.6.9'", "'4.3.7'"), [newId(), t.workspaceId, appId, 'Too short']))).rejects.toThrow(/indirect_not_affected_reason_length/);
    const indirect = `insert into app_indirect_packages (id, workspace_id, app_id, name, version) values ($1, $2, $3, $4, $5)`;
    await t.client.query(indirect, [newId(), t.workspaceId, appId, 'debug', '2.6.9']);
    await t.client.query(indirect, [newId(), t.workspaceId, appId, 'debug', '4.3.7']);
    await expect(databaseError(t.client.query(indirect, [newId(), t.workspaceId, appId, 'Debug', '2.6.9']))).rejects.toThrow(/app_indirect_packages_app_name_version_unique/);
    await t.client.query(`insert into change_log_entries (id, workspace_id, app_id, source, kind, subject, from_value, to_value, occurred_at) values ($1, $2, $3, 'deploy_report', 'advisory_found', 'qs', null, 'GHSA-0000-1300-aaaa', now())`, [newId(), t.workspaceId, appId]);
    const appsBefore = await count(`select count(*)::int as n from apps`);
    await rollBackThrough(t, ROLLBACK_0057);
    expect((await tables()).filter((name) => TABLES_0057.includes(name))).toEqual([]);
    expect(await check('change_log_entries_kind_allowed')).not.toContain("'advisory_found'");
    expect(await check('change_log_entries_kind_allowed')).toContain("'runtime_changed'");
    expect(await check('change_log_entries_source_allowed')).not.toContain("'file_import'");
    expect(await check('proposals_source_allowed')).toContain("'entra_id'");
    expect(await count(`select count(*)::int as n from change_log_entries where kind = 'advisory_found'`)).toBe(1);
    expect(await count(`select count(*)::int as n from apps`)).toBe(appsBefore);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0057));
  });

  it('[129] migration 0056 only adds the Not affected table and widens the audit check; one record applies per package, advisory and version, a reason says why, and its rollback drops just that table and keeps every package and audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0056));
    // The widened check keeps every action [106]'s 0052 added, with the two Not affected ones.
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.report_exported'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'dependency.not_affected_marked'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'dependency.not_affected_withdrawn'"));
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [personId, appId, dependencyId, firstId] = [newId(), newId(), newId(), newId()];
    await t.client.query(`insert into people (id, workspace_id, name, email) values ($1, $2, 'Marina Shore', 'marina@example.test')`, [personId, workspaceId]);
    await t.client.query(`insert into apps (id, workspace_id, name, kind, owner_id) values ($1, $2, 'Contoso Reports', 'in_house', $3)`, [appId, workspaceId, personId]);
    await t.client.query(`insert into app_dependencies (id, workspace_id, app_id, name, current_version) values ($1, $2, $3, 'xlsx', '0.20.3')`, [dependencyId, workspaceId, appId]);
    const mark = `insert into dependency_not_affected (id, workspace_id, app_id, dependency_id, advisory_id, package_name, version, reason, decided_by_name, decided_at) values ($1, $2, $3, $4, 'GHSA-4r6h-8v6p-xvw6', 'xlsx', '0.20.3', $5, 'Marina Shore', now())`;
    await t.client.query(mark, [firstId, workspaceId, appId, dependencyId, 'Installed from the vendor CDN build, which carries the fix.']);
    await expect(t.client.query(mark, [newId(), workspaceId, appId, dependencyId, 'Installed from the vendor CDN build again.'])).rejects.toThrow(/dependency_not_affected_active_unique/);
    await expect(t.client.query(mark, [newId(), workspaceId, appId, dependencyId, 'Too short'])).rejects.toThrow(/dependency_not_affected_reason_length/);
    // A withdrawn record stays as history, and the advisory can be marked again.
    await t.client.query(`update dependency_not_affected set withdrawn_at = now() where id = $1`, [firstId]);
    await t.client.query(mark, [newId(), workspaceId, appId, dependencyId, 'Rebuilt from the patched vendor source.']);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'dependency.not_affected_marked', 'app', $3)`,
      [newId(), workspaceId, appId],
    );
    await rollBackThrough(t, ROLLBACK_0056);
    expect((await tables()).filter((name) => TABLES_0056.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'dependency.not_affected_marked'`)).rows[0].n).toBe(1);
    expect((await t.client.query(`select id, current_version from app_dependencies`)).rows).toEqual([{id: dependencyId, current_version: '0.20.3'}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0056));
  });

  it('[107] migration 0055 only adds the demo marker to legal entities: an entity already there reads as real (not demo), every row kept; its rollback drops just that column', async () => {
    const columns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'legal_entities'`)).rows.map((row) => row.column_name);
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const entityId = newId();
    await rollBackThrough(t, ROLLBACK_0055);
    expect(await columns()).not.toContain('is_demo');
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    // Every entity a person added before [107] is real: "Remove demo data" keeps it.
    expect((await t.client.query(`select id, legal_name, is_demo from legal_entities`)).rows).toEqual([{id: entityId, legal_name: 'Harbour Trust Ltd', is_demo: false}]);
    await rollBackThrough(t, ROLLBACK_0055);
    expect(await columns()).not.toContain('is_demo');
    expect((await t.client.query(`select id from legal_entities`)).rows).toEqual([{id: entityId}]);
  });

  it('[105] S04: migration 0054 only widens the pack keys for the preview packs and adds the migration columns to the change report, every row kept; its rollback drops just those columns and keeps the change rows', async () => {
    const columns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'pack_changes'`)).rows.map((row) => row.column_name);
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, packId, previewId] = [newId(), newId(), newId()];
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    const pack = `insert into control_packs (id, workspace_id, entity_id, pack_key, version, title, is_preview) values ($1, $2, $3, $4, 1, 'Pack', $5)`;
    await t.client.query(pack, [packId, workspaceId, entityId, 'cima_cyber_2023', false]);
    await t.client.query(pack, [previewId, workspaceId, entityId, 'cima_cyber_2026_proposal', true]);
    await expect(t.client.query(pack, [newId(), workspaceId, entityId, 'cima_cyber_2099', true])).rejects.toThrow(/control_packs_pack_key_allowed/);
    const change = `insert into pack_changes (id, workspace_id, entity_id, pack_id, control_ref, change, applicability) values ($1, $2, $3, $4, $5, 'changed', $6)`;
    await t.client.query(change, [newId(), workspaceId, entityId, packId, 'CIMA-R1-6.2.1', null]);
    expect((await t.client.query(`select applicability, is_approval_cleared from pack_changes`)).rows).toEqual([{applicability: null, is_approval_cleared: false}]);
    await expect(t.client.query(change, [newId(), workspaceId, entityId, packId, 'CIMA-R1-6.5.1', 'maybe'])).rejects.toThrow(/pack_changes_applicability_allowed/);
    await rollBackThrough(t, ROLLBACK_0054);
    expect(await columns()).not.toContain('applicability');
    expect(await columns()).not.toContain('is_approval_cleared');
    expect((await t.client.query(`select control_ref from pack_changes`)).rows).toEqual([{control_ref: 'CIMA-R1-6.2.1'}]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from control_packs`)).rows[0].n).toBe(2);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(expect.arrayContaining(['applicability', 'is_approval_cleared']));
  });
  it('[102] S04: migration 0053 only adds the CIMA calendar tables and widens the audit and idempotency checks; a reminder goes once per task, recipient and offset, and its rollback drops just those tables and keeps every entity and audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0053));
    // The widened checks keep every value [106]'s 0052, [101]'s 0051 and [103]'s 0050 added, with the calendar ones.
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.report_snapshot_approved'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_report_snapshot'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_report_snapshot'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.assessment_approved'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.security_results_imported'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.calendar_reminders_changed'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_assessments'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'calendar_delivery'"));
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, taskId] = [newId(), newId()];
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(
      `insert into cima_calendar_tasks (id, workspace_id, entity_id, kind, source_kind, source_id, due_on, time_zone) values ($1, $2, $3, 'assessment', 'assessment_schedule', $3, '2027-03-31', 'America/Cayman')`,
      [taskId, workspaceId, entityId],
    );
    const reminder = `insert into cima_calendar_reminders (id, workspace_id, entity_id, task_id, kind, offset_days) values ($1, $2, $3, $4, $5, $6)`;
    await t.client.query(reminder, [newId(), workspaceId, entityId, taskId, 'reminder', 30]);
    // A new reminder is queued, not sent; an escalation is the one kind with a negative offset.
    expect((await t.client.query(`select status, attempts, sent_at from cima_calendar_reminders`)).rows).toEqual([{status: 'pending', attempts: 0, sent_at: null}]);
    await expect(t.client.query(reminder, [newId(), workspaceId, entityId, taskId, 'reminder', -1])).rejects.toThrow(/cima_calendar_reminders_kind_offset/);
    // The same due date of the same record is one task.
    await expect(
      t.client.query(
        `insert into cima_calendar_tasks (id, workspace_id, entity_id, kind, source_kind, source_id, due_on, time_zone) values ($1, $2, $3, 'assessment', 'assessment_schedule', $3, '2027-03-31', 'America/Cayman')`,
        [newId(), workspaceId, entityId],
      ),
    ).rejects.toThrow(/cima_calendar_tasks_source_due_unique/);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.calendar_reminders_changed', 'legal_entity', $3)`,
      [newId(), workspaceId, entityId],
    );
    await rollBackThrough(t, ROLLBACK_0053);
    expect((await tables()).filter((name) => TABLES_0053.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.calendar_reminders_changed'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{id: string}>(`select id from legal_entities`)).rows).toEqual([{id: entityId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0053));
  });
  it('[106] S04: migration 0052 only adds the CIMA report snapshot, cited evidence and download link tables and widens the audit and idempotency checks; a draft may be deleted, an approved snapshot refuses every change, addition, delete and truncate, and its rollback drops just those tables and keeps every audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0052));
    // The widened checks keep every value [101]'s 0051 and the CIMA migrations before it added, with the report ones.
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.assessment_approved'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.exit_task_completed'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.report_snapshot_approved'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_board_action'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_report_snapshot'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_assessments'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_report_snapshot'"));
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, snapshotId] = [newId(), newId()];
    const sha = 'a'.repeat(64);
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into cima_report_snapshots (id, workspace_id, entity_id, legal_name, as_of, generated_by_name, generated_at) values ($1, $2, $3, 'Harbour Trust Ltd', '2026-12-04', 'Casey Contributor', now())`, [snapshotId, workspaceId, entityId]);
    await t.client.query(`insert into cima_report_snapshot_owners (id, workspace_id, entity_id, snapshot_id, position, name) values ($1, $2, $3, $4, 0, 'Olive Owner')`, [newId(), workspaceId, entityId, snapshotId]);
    await t.client.query(`insert into cima_report_snapshot_files (id, workspace_id, entity_id, snapshot_id, report_kind, row_count, csv, csv_sha256) values ($1, $2, $3, $4, 'risks', 1, 'Record id', $5)`, [newId(), workspaceId, entityId, snapshotId, sha]);
    // A draft may be deleted, with its files and owners.
    const draftId = newId();
    await t.client.query(`insert into cima_report_snapshots (id, workspace_id, entity_id, legal_name, as_of, generated_by_name, generated_at) values ($1, $2, $3, 'Harbour Trust Ltd', '2026-12-04', 'Casey Contributor', now())`, [draftId, workspaceId, entityId]);
    await t.client.query(`insert into cima_report_snapshot_owners (id, workspace_id, entity_id, snapshot_id, position, name) values ($1, $2, $3, $4, 0, 'Olive Owner')`, [newId(), workspaceId, entityId, draftId]);
    await t.client.query(`delete from cima_report_snapshots where id = $1`, [draftId]);
    expect((await t.client.query(`select 1 from cima_report_snapshot_owners where snapshot_id = $1`, [draftId])).rows).toHaveLength(0);
    // A draft's files take their PDF on approval, but never a new register.
    await expect(t.client.query(`update cima_report_snapshot_files set csv = 'Changed'`)).rejects.toThrow(/never changed/);
    await t.client.query(`update cima_report_snapshot_files set pdf = 'PDF', pdf_sha256 = $1`, [sha]);
    await t.client.query(`update cima_report_snapshots set approved_by_name = 'Rhea Reviewer', approved_at = now()`);
    // Approved: nothing of it changes, and nothing of it is deleted.
    await expect(t.client.query(`update cima_report_snapshots set legal_name = 'Changed Ltd'`)).rejects.toThrow(/never changed/);
    await expect(t.client.query(`update cima_report_snapshot_files set pdf = 'Other'`)).rejects.toThrow(/never changed/);
    await expect(t.client.query(`update cima_report_snapshot_owners set name = 'Someone Else'`)).rejects.toThrow(/never changed/);
    await expect(t.client.query(`delete from cima_report_snapshots`)).rejects.toThrow(/never changed/);
    await expect(t.client.query(`insert into cima_report_snapshot_owners (id, workspace_id, entity_id, snapshot_id, position, name) values ($1, $2, $3, $4, 1, 'Mallory Added')`, [newId(), workspaceId, entityId, snapshotId])).rejects.toThrow(/never changed/);
    await expect(t.client.query(`truncate cima_report_snapshot_owners`)).rejects.toThrow(/never changed/);
    // A download link of a single report names it; the bundle is a ZIP.
    await expect(
      t.client.query(`insert into cima_report_download_links (id, workspace_id, entity_id, format, token_hash, key_id, expires_at) values ($1, $2, $3, 'pdf', 'hash', $4, now())`, [newId(), workspaceId, entityId, newId()]),
    ).rejects.toThrow(/bundle_is_zip/);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.report_snapshot_approved', 'cima_report_snapshot', $3)`,
      [newId(), workspaceId, snapshotId],
    );
    await rollBackThrough(t, ROLLBACK_0052);
    expect((await tables()).filter((name) => TABLES_0052.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.report_snapshot_approved'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from legal_entities`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0052));
  });

  it('[101] S04: migration 0051 only adds the CIMA assessment and board tables, a key on control packs, and widens the audit and idempotency checks; packs keep their ids, and its rollback drops just those tables and keeps every audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0051));
    // The widened checks keep every value [103]'s 0050, [104]'s 0049, [99]'s 0048 and [98]'s 0047 added, with the assessment ones.
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'agreement_clause'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_risk'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_board_action'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'recovery_exercise'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.contract_reminders_changed'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.dd_exception_approved'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.assessment_approved'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.exercise_recorded'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'contract_reminders'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_risk_policy'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_assessments'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'exit_task'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_security_task'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.security_results_imported'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_security_import'"));
    expect(await check('idempotency_keys_counts_only_for_import')).toContain("'cima_security_import'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, packId, assessmentId, decisionId] = [newId(), newId(), newId(), newId()];
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into control_packs (id, workspace_id, entity_id, pack_key, version, title) values ($1, $2, $3, 'cima_cyber_2023', 1, 'CIMA cybersecurity 2023')`, [packId, workspaceId, entityId]);
    await t.client.query(`insert into cima_assessments (id, workspace_id, entity_id, pack_id, due_on, requires_independence, started_by_name) values ($1, $2, $3, $4, '2027-03-31', true, 'Olive Owner')`, [assessmentId, workspaceId, entityId, packId]);
    await t.client.query(`insert into cima_board_decisions (id, workspace_id, entity_id, assessment_id, decided_on, title, recorded_by_name) values ($1, $2, $3, $4, '2027-04-10', 'Fund the second backup site', 'Olive Owner')`, [decisionId, workspaceId, entityId, assessmentId]);
    await t.client.query(`insert into cima_board_actions (id, workspace_id, entity_id, decision_id, title) values ($1, $2, $3, $4, 'Price two sites')`, [newId(), workspaceId, entityId, decisionId]);
    // One open assessment per entity at a time: a hidden second draft cannot exist beside it.
    await expect(
      t.client.query(`insert into cima_assessments (id, workspace_id, entity_id, pack_id, due_on, requires_independence, started_by_name) values ($1, $2, $3, $4, '2028-03-31', true, 'Olive Owner')`, [newId(), workspaceId, entityId, packId]),
    ).rejects.toThrow(/cima_assessments_one_open/);
    // A new assessment is a draft and a new board action is open: neither is approved or verified until a person says so.
    expect((await t.client.query(`select status, approved_at from cima_assessments`)).rows).toEqual([{status: 'draft', approved_at: null}]);
    expect((await t.client.query(`select status, owner_user_id, due_on, verified_at from cima_board_actions`)).rows).toEqual([{status: 'open', owner_user_id: null, due_on: null, verified_at: null}]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.assessment_started', 'cima_assessment', $3)`,
      [newId(), workspaceId, assessmentId],
    );
    await rollBackThrough(t, ROLLBACK_0051);
    expect((await tables()).filter((name) => TABLES_0051.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.assessment_started'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{id: string}>(`select id from control_packs`)).rows).toEqual([{id: packId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0051));
  });

  it('[104] S04: migration 0049 only adds the CIMA continuity tables and widens the audit and idempotency checks; the providers a plan names and its exit tasks stay pinned to their own entity, and its rollback drops just those tables and keeps every provider, arrangement and audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0049));
    // The widened checks keep every value [95]'s 0046, [98]'s 0047 and [99]'s 0048 added, with the continuity ones.
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'recovery_exercise'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'agreement_clause'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_evidence'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_risk'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.exercise_recorded'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.risk_approved'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.clause_approved'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'exit_task'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'contract_reminders'"));
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, otherEntityId, providerId, otherProviderId, arrangementId, planId] = [newId(), newId(), newId(), newId(), newId(), newId()];
    for (const [id, name] of [[entityId, 'Harbour Trust Ltd'], [otherEntityId, 'Reef Fund Admin Ltd']]) {
      await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, $3, 'corporate_services')`, [id, workspaceId, name]);
    }
    await t.client.query(`insert into cima_providers (id, workspace_id, entity_id, legal_name) values ($1, $2, $3, 'Northwind Cloud Ltd'), ($4, $2, $5, 'Contoso Hosting Ltd')`, [providerId, workspaceId, entityId, otherProviderId, otherEntityId]);
    await t.client.query(`insert into cima_arrangements (id, workspace_id, entity_id, provider_id, service) values ($1, $2, $3, $4, 'Hosting')`, [arrangementId, workspaceId, entityId, providerId]);
    await t.client.query(`insert into continuity_plans (id, workspace_id, entity_id, title) values ($1, $2, $3, 'Client portal continuity')`, [planId, workspaceId, entityId]);
    const link = `insert into continuity_plan_providers (id, workspace_id, entity_id, plan_id, provider_id) values ($1, $2, $3, $4, $5)`;
    // A plan names only its own entity's providers: another entity's is refused, however the row is labelled.
    await expect(t.client.query(link, [newId(), workspaceId, entityId, planId, otherProviderId])).rejects.toThrow();
    await expect(t.client.query(link, [newId(), workspaceId, otherEntityId, planId, otherProviderId])).rejects.toThrow();
    await t.client.query(link, [newId(), workspaceId, entityId, planId, providerId]);
    // One data return or destruction task per arrangement, and it is done only with its method and evidence.
    const task = `insert into exit_tasks (id, workspace_id, entity_id, arrangement_id, kind, title) values ($1, $2, $3, $4, 'data_disposal', 'Return or destroy the data')`;
    const taskId = newId();
    await t.client.query(task, [taskId, workspaceId, entityId, arrangementId]);
    await expect(t.client.query(task, [newId(), workspaceId, entityId, arrangementId])).rejects.toThrow();
    await expect(t.client.query(`update exit_tasks set status = 'done', done_on = '2026-11-30', done_by_name = 'System', done_at = now() where id = $1`, [taskId])).rejects.toThrow();
    // A task nobody has done is open.
    expect((await t.client.query(`select status from exit_tasks`)).rows).toEqual([{status: 'open'}]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.continuity_plan_added', 'continuity_plan', $3)`,
      [newId(), workspaceId, planId],
    );
    await rollBackThrough(t, ROLLBACK_0049);
    expect((await tables()).filter((name) => TABLES_0049.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.continuity_plan_added'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{id: string}>(`select id from cima_arrangements`)).rows).toEqual([{id: arrangementId}]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from cima_providers`)).rows[0].n).toBe(2);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0049));
  });

  it('[98] S04: migration 0047 only adds the CIMA contract tables and widens the audit and idempotency checks; providers and arrangements keep their ids, and its rollback drops just those tables and keeps every audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0047));
    // The widened checks keep every value [95]'s 0046 added, with the contract ones.
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'agreement_clause'"));
    expect(await check('audit_events_subject_kind_allowed')).toEqual(expect.stringContaining("'cima_evidence'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.finding_closed'"));
    expect(await check('audit_events_action_allowed')).toEqual(expect.stringContaining("'cima.clause_approved'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'cima_evidence_retention'"));
    expect(await check('idempotency_keys_resource_kind_allowed')).toEqual(expect.stringContaining("'contract_reminders'"));
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, providerId, arrangementId, agreementId, versionId] = [newId(), newId(), newId(), newId(), newId()];
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into cima_providers (id, workspace_id, entity_id, legal_name) values ($1, $2, $3, 'Northwind Cloud Ltd')`, [providerId, workspaceId, entityId]);
    await t.client.query(`insert into cima_arrangements (id, workspace_id, entity_id, provider_id, service) values ($1, $2, $3, $4, 'Hosting')`, [arrangementId, workspaceId, entityId, providerId]);
    await t.client.query(`insert into cima_agreements (id, workspace_id, entity_id, provider_id, title) values ($1, $2, $3, $4, 'Northwind MSA')`, [agreementId, workspaceId, entityId, providerId]);
    await t.client.query(`insert into cima_agreement_versions (id, workspace_id, entity_id, agreement_id, created_by) values ($1, $2, $3, $4, 'System')`, [versionId, workspaceId, entityId, agreementId]);
    await t.client.query(`insert into cima_agreement_clauses (id, workspace_id, entity_id, version_id, clause) values ($1, $2, $3, $4, 'audit_and_regulator_access')`, [newId(), workspaceId, entityId, versionId]);
    // A clause nobody has read yet is pending, never present; terms left out are unknown (null).
    expect((await t.client.query(`select status, source from cima_agreement_clauses`)).rows).toEqual([{status: 'pending', source: null}]);
    expect((await t.client.query(`select ends_on, renewal_type, notice_period_days from cima_agreement_versions`)).rows).toEqual([{ends_on: null, renewal_type: null, notice_period_days: null}]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.agreement_added', 'cima_agreement', $3)`,
      [newId(), workspaceId, agreementId],
    );
    await rollBackThrough(t, ROLLBACK_0047);
    expect((await tables()).filter((name) => TABLES_0047.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.agreement_added'`)).rows[0].n).toBe(1);
    expect((await t.client.query<{id: string}>(`select id from cima_arrangements`)).rows).toEqual([{id: arrangementId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0047));
  });

  it('[96] S04: migration 0042 only adds the CIMA asset tables and widens the app kind, audit action and idempotency checks; every app, relationship and audit event keeps its id; its rollback drops just those tables', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0042));
    expect(await check('apps_kind_allowed')).toContain("'physical'");
    expect(await check('audit_events_action_allowed')).toContain("'cima.asset_linked'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [personId, appId, otherId, entityId, assetId] = [newId(), newId(), newId(), newId(), newId()];
    await t.client.query(`insert into people (id, workspace_id, name, email) values ($1, $2, 'Marina Shore', 'marina@example.test')`, [personId, workspaceId]);
    await t.client.query(`insert into apps (id, workspace_id, name, kind, owner_id) values ($1, $3, 'Tern Portal', 'in_house', $4), ($2, $3, 'Lagoon Badges', 'physical', $4)`, [appId, otherId, workspaceId, personId]);
    await t.client.query(`insert into app_relationships (id, workspace_id, app_id, target_kind, target_app_id, verification, verified_by) values ($1, $2, $3, 'app', $4, 'person', 'Marina Shore')`, [newId(), workspaceId, appId, otherId]);
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Seagrape Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into entity_assets (id, workspace_id, entity_id, app_id, rto_hours) values ($1, $2, $3, $4, 4)`, [assetId, workspaceId, entityId, appId]);
    await expect(t.client.query(`insert into entity_assets (id, workspace_id, entity_id, app_id, rto_hours) values ($1, $2, $3, $4, -1)`, [newId(), workspaceId, entityId, otherId])).rejects.toThrow();
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, to_value) values ($1, $2, now(), 'System', 'cima.asset_linked', 'legal_entity', $3, $4)`,
      [newId(), workspaceId, entityId, assetId],
    );
    const kept = async () => (await t.client.query<{id: string}>(`select id from apps union all select id from app_relationships union all select id from legal_entities union all select id from audit_events order by 1`)).rows;
    const before = await kept();
    await rollBackThrough(t, ROLLBACK_0042);
    expect((await tables()).filter((name) => TABLES_0042.includes(name))).toEqual([]);
    expect(await kept()).toEqual(before);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0042));
  });

  it('[94] migration 0043 only adds the CIMA control pack tables and widens the audit and idempotency checks; its rollback drops just those tables and keeps every entity and audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0043));
    expect(await check('audit_events_subject_kind_allowed')).toContain("'control_pack'");
    expect(await check('idempotency_keys_resource_kind_allowed')).toContain("'entity_control'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const entityId = newId();
    const packId = newId();
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into control_packs (id, workspace_id, entity_id, pack_key, version, title) values ($1, $2, $3, 'cima_cyber_2023', 1, 'Pack')`, [packId, workspaceId, entityId]);
    expect((await t.client.query<{status: string}>(`select status from control_packs`)).rows).toEqual([{status: 'unreviewed'}]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.pack_loaded', 'control_pack', $3)`,
      [newId(), workspaceId, packId],
    );
    await rollBackThrough(t, ROLLBACK_0043);
    expect((await tables()).filter((name) => TABLES_0043.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from legal_entities`)).rows[0].n).toBe(1);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.pack_loaded'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0043));
  });

  it('[93] migration 0041 only adds the CIMA entity tables and widens the audit and idempotency checks; its rollback drops just those tables and keeps every audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0041));
    expect(await check('audit_events_subject_kind_allowed')).toContain("'legal_entity'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const entityId = newId();
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    expect((await t.client.query<{time_zone: string}>(`select time_zone from legal_entities`)).rows).toEqual([{time_zone: 'America/Cayman'}]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.entity_created', 'legal_entity', $3)`,
      [newId(), workspaceId, entityId],
    );
    await rollBackThrough(t, ROLLBACK_0041);
    expect((await tables()).filter((name) => TABLES_0041.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.entity_created'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0041));
  });

  it('[100] migration 0044 only adds the CIMA incident tables and widens the audit and idempotency checks; its rollback drops just those tables and keeps every entity and audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0044));
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_incident'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const entityId = newId();
    const incidentId = newId();
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Harbour Trust Ltd', 'corporate_services')`, [entityId, workspaceId]);
    await t.client.query(`insert into cima_incidents (id, workspace_id, entity_id, title, discovered_at) values ($1, $2, $3, 'Phishing at the front desk', now())`, [incidentId, workspaceId, entityId]);
    // A new incident is unknown, not classified as anything, and its recovery checks are unresolved.
    expect((await t.client.query(`select severity, materiality, systems_recovery_check from cima_incidents`)).rows).toEqual([{severity: 'unknown', materiality: 'unknown', systems_recovery_check: 'unresolved'}]);
    // A chronology row belongs to its incident's own entity: pointing it at another entity is refused.
    const otherEntityId = newId();
    await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, 'Reef Fund Admin Ltd', 'corporate_services')`, [otherEntityId, workspaceId]);
    const chronology = `insert into cima_incident_chronology (id, workspace_id, incident_id, entity_id, occurred_at, description, recorded_by) values ($1, $2, $3, $4, now(), 'Reported', 'System')`;
    await expect(t.client.query(chronology, [newId(), workspaceId, incidentId, otherEntityId])).rejects.toThrow();
    await t.client.query(chronology, [newId(), workspaceId, incidentId, entityId]);
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.incident_recorded', 'cima_incident', $3)`,
      [newId(), workspaceId, incidentId],
    );
    await rollBackThrough(t, ROLLBACK_0044);
    expect((await tables()).filter((name) => TABLES_0044.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from legal_entities`)).rows[0].n).toBe(2);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.incident_recorded'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0044));
  });

  it('[103] migration 0050 only adds the CIMA security evidence tables and widens the audit and idempotency checks; its rollback drops just those tables and keeps every entity, finding and audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0050));
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_security_task'");
    expect(await check('idempotency_keys_resource_kind_allowed')).toContain("'cima_security_import'");
    expect(await check('idempotency_keys_counts_only_for_import')).toContain("'cima_security_import'");
    // Every value [104], [99], [98], [95] and [100] widened the checks with is still allowed.
    expect(await check('audit_events_action_allowed')).toContain("'cima.exercise_recorded'");
    expect(await check('audit_events_subject_kind_allowed')).toContain("'recovery_exercise'");
    expect(await check('idempotency_keys_resource_kind_allowed')).toContain("'exit_task'");
    expect(await check('audit_events_action_allowed')).toContain("'cima.risk_approved'");
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_risk'");
    expect(await check('idempotency_keys_resource_kind_allowed')).toContain("'cima_risk_policy'");
    expect(await check('idempotency_keys_counts_only_for_import')).toContain("'discovery_add'");
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_agreement'");
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_evidence'");
    expect(await check('audit_events_subject_kind_allowed')).toContain("'incident_notification'");
    expect(await check('idempotency_keys_resource_kind_allowed')).toContain("'cima_evidence_retention'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, otherEntityId, taskId, findingId] = [newId(), newId(), newId(), newId()];
    for (const [id, name] of [[entityId, 'Harbour Trust Ltd'], [otherEntityId, 'Reef Fund Admin Ltd']]) {
      await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, $3, 'corporate_services')`, [id, workspaceId, name]);
    }
    await t.client.query(`insert into security_tasks (id, workspace_id, entity_id, area, cadence_months, cadence_basis, cadence_in_force_months) values ($1, $2, $3, 'penetration_test', 12, 'clause', 12)`, [taskId, workspaceId, entityId]);
    // One task per area, a cadence of 1 to 60 months, and only the known areas.
    await expect(t.client.query(`insert into security_tasks (id, workspace_id, entity_id, area, cadence_months, cadence_basis, cadence_in_force_months) values ($1, $2, $3, 'penetration_test', 6, 'policy', 12)`, [newId(), workspaceId, entityId])).rejects.toThrow();
    await expect(t.client.query(`insert into security_tasks (id, workspace_id, entity_id, area, cadence_months, cadence_basis, cadence_in_force_months) values ($1, $2, $3, 'patching', 61, 'policy', 12)`, [newId(), workspaceId, entityId])).rejects.toThrow();
    await expect(t.client.query(`insert into security_tasks (id, workspace_id, entity_id, area, cadence_months, cadence_basis, cadence_in_force_months) values ($1, $2, $3, 'firewall_audit', 12, 'policy', 12)`, [newId(), workspaceId, entityId])).rejects.toThrow();
    await t.client.query(`insert into findings (id, workspace_id, entity_id, title, severity, source) values ($1, $2, $3, 'PT-1 (Pen Testers)', 'high', 'Outside result imported from CSV')`, [findingId, workspaceId, entityId]);
    const result = `insert into security_results (id, workspace_id, entity_id, task_id, tool, reference, scope, performed_on, result, severity, finding_id, imported_by_name) values ($1, $2, $3, $4, 'Pen Testers', 'PT-1', 'VPN gateway', '2026-11-01', $5, $6, $7, 'System')`;
    // A result belongs to its task's own entity, and a fail needs its severity.
    await expect(t.client.query(result, [newId(), workspaceId, otherEntityId, taskId, 'fail', 'high', null])).rejects.toThrow();
    await expect(t.client.query(result, [newId(), workspaceId, entityId, taskId, 'fail', null, null])).rejects.toThrow();
    await t.client.query(result, [newId(), workspaceId, entityId, taskId, 'fail', 'high', findingId]);
    // The same result again, whatever the case of its tool and reference, is refused.
    await expect(t.client.query(result.replace("'Pen Testers', 'PT-1'", "'pen testers', 'pt-1'"), [newId(), workspaceId, entityId, taskId, 'fail', 'high', findingId])).rejects.toThrow();
    await t.client.query(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.security_task_changed', 'cima_security_task', $3)`, [newId(), workspaceId, taskId]);
    await rollBackThrough(t, ROLLBACK_0050);
    expect((await tables()).filter((name) => TABLES_0050.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from legal_entities`)).rows[0].n).toBe(2);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from findings`)).rows[0].n).toBe(1);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.security_task_changed'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0050));
  });

  it('[95] migration 0046 only adds the CIMA evidence and findings tables and widens the audit and idempotency checks; its rollback drops just those tables and keeps every entity, asset and audit event', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0046));
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_evidence'");
    expect(await check('idempotency_keys_resource_kind_allowed')).toContain("'cima_evidence_retention'");
    // Every value [100] and [97] widened the checks with is still allowed.
    expect(await check('audit_events_subject_kind_allowed')).toContain("'incident_notification'");
    expect(await check('audit_events_subject_kind_allowed')).toContain("'cima_arrangement'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    const [entityId, otherEntityId, evidenceId] = [newId(), newId(), newId()];
    for (const [id, name] of [[entityId, 'Harbour Trust Ltd'], [otherEntityId, 'Reef Fund Admin Ltd']]) {
      await t.client.query(`insert into legal_entities (id, workspace_id, legal_name, licence_type) values ($1, $2, $3, 'corporate_services')`, [id, workspaceId, name]);
    }
    await t.client.query(`insert into evidence_items (id, workspace_id, entity_id, title) values ($1, $2, $3, 'Backup restore test')`, [evidenceId, workspaceId, entityId]);
    const version = `insert into evidence_versions (id, workspace_id, entity_id, evidence_id, version, kind, collected_on, expires_on, url, added_by_name) values ($1, $2, $3, $4, 1, 'link', '2026-11-01', '2027-11-01', 'https://evidence.example.test/restore', 'System')`;
    // A version belongs to its record's own entity: pointing it at another entity is refused.
    await expect(t.client.query(version, [newId(), workspaceId, otherEntityId, evidenceId])).rejects.toThrow();
    await t.client.query(version, [newId(), workspaceId, entityId, evidenceId]);
    // A file version needs its checksum, and a link version no file: a file without one is refused.
    await expect(
      t.client.query(`insert into evidence_versions (id, workspace_id, entity_id, evidence_id, version, kind, collected_on, expires_on, added_by_name) values ($1, $2, $3, $4, 2, 'file', '2026-11-01', '2027-11-01', 'System')`, [newId(), workspaceId, entityId, evidenceId]),
    ).rejects.toThrow();
    await t.client.query(
      `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'System', 'cima.evidence_added', 'cima_evidence', $3)`,
      [newId(), workspaceId, evidenceId],
    );
    await rollBackThrough(t, ROLLBACK_0046);
    expect((await tables()).filter((name) => TABLES_0046.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from legal_entities`)).rows[0].n).toBe(2);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'cima.evidence_added'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0046));
  });

  it('[87] migration 0039 only adds the Entra ID tables, lets a proposal be about no application yet, and widens the checks; its rollback drops just those tables and keeps every proposal', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0039));
    expect(await check('proposals_kind_allowed')).toContain("'saas_app'");
    expect(await check('change_log_entries_source_allowed')).toContain("'entra_id'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    await t.client.query(
      `insert into proposals (id, workspace_id, app_id, source, kind, subject_key, subject_name, evidence, proposed_at) values ($1, $2, null, 'entra_id', 'saas_app', 'figma-app-id', 'Figma', 'Enterprise application', now())`,
      [newId(), workspaceId],
    );
    await rollBackThrough(t, ROLLBACK_0039);
    expect((await tables()).filter((name) => TABLES_0039.includes(name))).toEqual([]);
    expect(await check('proposals_kind_allowed')).not.toContain("'saas_app'");
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from proposals`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0039));
  });

  it('[84] migration 0040 only adds the discovered repositories table and nullable token columns, and widens the proposal, audit and Idempotency-Key checks; its rollback marks open candidates ignored, drops just those, and keeps every proposal and event', async () => {
    const columns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'source_credentials'`)).rows.map((row) => row.column_name);
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0040));
    expect(await check('proposals_kind_allowed')).toContain("'repository_app'");
    expect(await check('audit_events_action_allowed')).toContain("'app.added_from_source'");
    const workspaceId = (await t.client.query<{id: string}>(`select id from workspaces limit 1`)).rows[0].id;
    await t.client.query(
      `insert into proposals (id, workspace_id, app_id, source, kind, subject_key, subject_name, evidence, proposed_at) values ($1, $2, null, 'github', 'repository_app', 'github:octo-org/portal', 'portal', 'repository octo-org/portal', now())`,
      [newId(), workspaceId],
    );
    expect(await columns()).toEqual(expect.arrayContaining(['organization', 'project']));
    await rollBackThrough(t, ROLLBACK_0040);
    expect((await tables()).filter((name) => TABLES_0040.includes(name))).toEqual([]);
    expect(await columns()).not.toContain('organization');
    expect(await check('proposals_kind_allowed')).not.toContain("'repository_app'");
    // The open candidate the old code cannot decide is kept, marked ignored by the system.
    expect((await t.client.query<{status: string; decided_by: string}>(`select status, decided_by from proposals`)).rows).toEqual([{status: PROPOSAL_STATUS.ignored, decided_by: ACTOR_SYSTEM_NAME}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0040));
  });

  it('[86] migration 0038 only adds the Azure connection and resource tables and widens the source, kind and audit checks; its rollback drops just those tables and keeps every fact', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const check = async (name: string) => (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1`, [name])).rows[0].definition;
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0038));
    expect(await check('change_log_entries_kind_allowed')).toContain("'runtime_changed'");
    expect(await check('proposals_kind_allowed')).toContain("'azure_environment'");
    const {appId} = await seedWorkspace(t, t.workspaceId);
    await t.client.query(`insert into change_log_entries (id, workspace_id, app_id, source, kind, subject, from_value, to_value, occurred_at) values ($1, $2, $3, 'azure', 'runtime_changed', 'quay-tracker-prod', 'Node.js 18', 'Node.js 20', now())`, [newId(), t.workspaceId, appId]);
    await rollBackThrough(t, ROLLBACK_0038);
    expect((await tables()).filter((name) => TABLES_0038.includes(name))).toEqual([]);
    expect(await check('change_log_entries_kind_allowed')).not.toContain("'runtime_changed'");
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from change_log_entries where kind = 'runtime_changed'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0038));
  });

  it('[83] migration 0035 only adds a nullable plan (no row written: existing workspaces stay unlimited); its rollback drops just that and keeps the events', async () => {
    const plans = async () => (await t.client.query<{plan: string | null}>(`select plan from workspaces`)).rows.map((row) => row.plan);
    expect(await plans()).toEqual([null]);
    await t.client.query(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, from_value, to_value) values ($1, $2, now(), 'Operator', 'workspace.plan_changed', 'workspace', $2, null, 'free')`, [newId(), t.workspaceId]);
    await rollBackThrough(t, ROLLBACK_0035);
    expect((await t.client.query(`select column_name from information_schema.columns where table_name = 'workspaces' and column_name = 'plan'`)).rows).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'workspace.plan_changed'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await plans()).toEqual([null]);
  });

  it('[90] migration 0034 only adds the share links table and widens the audit and idempotency checks; its rollback drops just that table and keeps users and events', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const userId = newId();
    await t.client.query(`insert into users (id, name, email, password_hash) values ($1, 'Avery Quinn', 'avery@example.test', 'scrypt$x')`, [userId]);
    await t.client.query(`insert into share_links (id, workspace_id, token_hash, created_by_user_id, expires_at) values ($1, $2, 'hash', $3, now() + interval '14 days')`, [newId(), t.workspaceId, userId]);
    await expect(
      t.client.query(`insert into share_links (id, workspace_id, token_hash, created_by_user_id, expires_at) values ($1, $2, 'other', $3, now() + interval '91 days')`, [newId(), t.workspaceId, userId]),
    ).rejects.toThrow(/share_links_expiry_at_most_max_days/);
    await rollBackThrough(t, ROLLBACK_0034);
    expect((await tables()).filter((name) => TABLES_0034.includes(name))).toEqual([]);
    expect((await t.client.query(`select id from users`)).rows).toEqual([{id: userId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0034));
  });

  it('migration 0033 widens idempotency resource kinds for source credentials; its rollback narrows the check again', async () => {
    const resourceKinds = async () =>
      (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'idempotency_keys_resource_kind_allowed'`)).rows[0].definition;
    expect(await resourceKinds()).toContain("'source_credential'");
    await rollBackThrough(t, ROLLBACK_0033);
    expect(await resourceKinds()).not.toContain("'source_credential'");
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await resourceKinds()).toContain("'source_credential'");
  });

  it('[54] migration 0060 numbers existing score snapshots by created_at, then computed_at, changing no other column, and new ones above them; its rollback drops only seq and keeps every snapshot', async () => {
    const columns = async () =>
      (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'score_snapshots'`)).rows.map((row) => row.column_name);
    const insertSnapshot = (id: string, appId: string, score: number, computedAt: string, createdAt: string) =>
      t.client.query(
        `insert into score_snapshots (id, workspace_id, app_id, score, status, coverage_checked, coverage_total, scoring_version, cause, computed_at, created_at)
         values ($1, $2, $3, $4, 'ok', 1, 1, 'v1', 'dependency_edit', $5, $6)`,
        [id, t.workspaceId, appId, score, computedAt, createdAt],
      );
    const otherColumns = async () =>
      (
        await t.client.query(
          `select id, workspace_id, app_id, score, status, coverage_checked, coverage_total, scoring_version, cause, computed_at, created_at from score_snapshots order by id`,
        )
      ).rows;
    const count = async () => (await t.client.query<{n: number}>(`select count(*)::int as n from score_snapshots`)).rows[0].n;
    const {appId} = await seedWorkspace(t, t.workspaceId);
    const keptId = newId();
    await insertSnapshot(keptId, appId, 80, '2026-11-28T07:00:00Z', '2026-11-28T07:00:00Z');
    const countBefore = await count();
    expect(await columns()).toEqual(expect.arrayContaining(SCORE_SNAPSHOT_COLUMNS_0060));

    await rollBackThrough(t, ROLLBACK_0060);
    expect(await columns()).not.toEqual(expect.arrayContaining(SCORE_SNAPSHOT_COLUMNS_0060));
    expect(await count()).toBe(countBefore);
    // Safe to run twice: nothing it drops is still needed by a later line.
    await t.client.exec(rollbackSql(ROLLBACK_0060));
    expect(await count()).toBe(countBefore);

    // Written in this order, but the second has the earlier created_at: the backfill follows created_at.
    const firstId = newId();
    const secondId = newId();
    await insertSnapshot(firstId, appId, 100, '2026-11-28T10:00:00Z', '2026-11-28T09:00:00Z');
    await insertSnapshot(secondId, appId, 90, '2026-11-28T11:00:00Z', '2026-11-28T08:00:00Z');
    // Two written in one transaction share created_at: computed_at breaks the tie, ahead of id.
    const [lowId, highId] = [newId(), newId()].sort();
    await insertSnapshot(lowId, appId, 70, '2026-11-28T12:30:00Z', '2026-11-28T12:00:00Z');
    await insertSnapshot(highId, appId, 60, '2026-11-28T12:10:00Z', '2026-11-28T12:00:00Z');
    const before = await otherColumns();

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(expect.arrayContaining(SCORE_SNAPSHOT_COLUMNS_0060));
    expect(await otherColumns()).toEqual(before);
    const ordered = await t.client.query<{id: string; seq: number}>(`select id, seq from score_snapshots where app_id = $1 order by seq`, [appId]);
    expect(ordered.rows.map((row) => row.id)).toEqual([keptId, secondId, firstId, highId, lowId]);
    const backfilled = (await t.client.query<{seq: number}>(`select max(seq)::int as seq from score_snapshots`)).rows[0].seq;

    const newerId = newId();
    await insertSnapshot(newerId, appId, 50, '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z');
    const newer = await t.client.query<{seq: number}>(`select seq::int from score_snapshots where id = $1`, [newerId]);
    expect(newer.rows[0].seq).toBeGreaterThan(backfilled);
  });

  it('migration 0025 adds the relationships table, its audit actions and its idempotency resource; its rollback drops only that table and keeps the events', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    const resourceKinds = async () =>
      (await t.client.query<{definition: string}>(`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'idempotency_keys_resource_kind_allowed'`)).rows[0].definition;
    expect(await tables()).toContain('app_relationships');
    expect(await resourceKinds()).toContain("'relationship'");
    await t.client.query(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'Morgan Admin', 'app.relationship_added', 'app', $2)`, [newId(), t.workspaceId]);
    await rollBackThrough(t, ROLLBACK_0025);
    expect(await tables()).not.toContain('app_relationships');
    expect(await resourceKinds()).not.toContain("'relationship'");
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'app.relationship_added'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toContain('app_relationships');
  });

  it('migration 0024 only adds Azure DevOps as a code host and an empty project column; its rollback drops just those', async () => {
    const columns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'app_repositories'`)).rows.map((row) => row.column_name);
    expect(await columns()).toContain('project');
    await rollBackThrough(t, ROLLBACK_0024);
    expect(await columns()).not.toContain('project');
    await expect(t.client.query(`insert into source_credentials (id, workspace_id, provider, label, secret_ciphertext, secret_iv, secret_tag, secret_hint) values ($1, $2, 'azure_devops', 'x', 'c', 'i', 't', 'hint')`, [newId(), t.workspaceId])).rejects.toThrow(/source_credentials_provider_allowed/);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toContain('project');
  });

  it('the 0024 rollback stops before changing anything while an Azure DevOps token remains', async () => {
    await t.client.query(`insert into source_credentials (id, workspace_id, provider, label, secret_ciphertext, secret_iv, secret_tag, secret_hint) values ($1, $2, 'azure_devops', 'x', 'c', 'i', 't', 'hint')`, [newId(), t.workspaceId]);
    await expect(rollBackThrough(t, ROLLBACK_0024)).rejects.toThrow(/Azure DevOps repositories or tokens remain/);
    await t.client.exec('ROLLBACK');
    const columns = (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'app_repositories'`)).rows.map((row) => row.column_name);
    expect(columns).toContain('project');
  });

  it('migration 0023 adds the source token and linked repository tables; its rollback drops only those and keeps token events', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0023));
    await t.client.query(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, to_value) values ($1, $2, now(), 'Morgan Admin', 'source.credential_changed', 'workspace', $2, 'added')`, [newId(), t.workspaceId]);
    await rollBackThrough(t, ROLLBACK_0023);
    expect((await tables()).filter((name) => TABLES_0023.includes(name))).toEqual([]);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'source.credential_changed'`)).rows[0].n).toBe(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(TABLES_0023));
  });

  it('migration 0022 only widens the audit checks for removed personal data; its rollback keeps those events and refuses new ones', async () => {
    const insert = () =>
      t.client.query(
        `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id) values ($1, $2, now(), 'Morgan Admin', 'person.data_removed', 'person', $3)`,
        [newId(), t.workspaceId, newId()],
      );
    await insert();
    await rollBackThrough(t, ROLLBACK_0022);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = 'person.data_removed'`)).rows[0].n).toBe(1);
    await expect(insert()).rejects.toThrow(/audit_events_(action|subject_kind)_allowed/);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    await insert();
  });

  it('migration 0021 adds the digest tables and workspace settings (off by default); its rollback drops only those', async () => {
    const tables = async () => (await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((row) => row.table_name);
    expect((await t.client.query(`select digest_sending_enabled, digest_when_empty, digest_time_zone from workspaces where id = $1`, [t.workspaceId])).rows).toEqual([
      {digest_sending_enabled: false, digest_when_empty: false, digest_time_zone: 'UTC'},
    ]);
    expect(await tables()).toEqual(expect.arrayContaining(['digest_recipients', 'digest_deliveries']));
    await rollBackThrough(t, ROLLBACK_0021);
    expect((await tables()).filter((name) => name.startsWith('digest_'))).toEqual([]);
    expect((await t.client.query(`select id from workspaces where id = $1`, [t.workspaceId])).rows).toHaveLength(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(expect.arrayContaining(['digest_recipients', 'digest_deliveries']));
  });

  it('migration 0020 only adds two empty timestamps to workspaces; its rollback drops just those and keeps the workspace', async () => {
    const columns = async () => (await t.client.query<{column_name: string}>(`select column_name from information_schema.columns where table_name = 'workspaces'`)).rows.map((row) => row.column_name);
    expect((await t.client.query<{demo: string | null; dismissed: string | null}>(`select demo_loaded_at as demo, checklist_dismissed_at as dismissed from workspaces where id = $1`, [t.workspaceId])).rows).toEqual([{demo: null, dismissed: null}]);
    await rollBackThrough(t, ROLLBACK_0020);
    expect((await columns()).filter((name) => ['demo_loaded_at', 'checklist_dismissed_at'].includes(name))).toEqual([]);
    expect((await t.client.query(`select id from workspaces where id = $1`, [t.workspaceId])).rows).toHaveLength(1);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(expect.arrayContaining(['demo_loaded_at', 'checklist_dismissed_at']));
  });

  it('migration 0019 only widens the Idempotency-Key checks for CSV imports; its rollback keeps stored keys and refuses new import keys', async () => {
    const insert = () =>
      t.client.query(
        `insert into idempotency_keys (workspace_id, key, request_hash, status_code, resource_kind, resource_id, count_added, count_updated, count_unchanged, count_removed) values ($1, $2, 'h', 200, 'app_import', $1, 1, 0, 0, 0)`,
        [t.workspaceId, newId()],
      );
    await insert();
    await rollBackThrough(t, ROLLBACK_0019);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from idempotency_keys where resource_kind = 'app_import'`)).rows[0].n).toBe(1);
    await expect(insert()).rejects.toThrow(/idempotency_keys_(resource_kind_allowed|counts_only_for_import)/);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    await insert();
  });

  it('migration 0018 gives each notice a source reported its opened event and each one it stopped reporting its resolved event; entered notices and matches closed by archiving get none; its rollback keeps them and refuses new owner changes', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    await rollBackThrough(t, ROLLBACK_0018);
    const notice = async (category: string, severity: string) => {
      const id = newId();
      await t.client.query(
        `insert into notices (id, workspace_id, dedupe_key, category, severity, title, source, source_name, origin, first_seen_at, last_seen_at) values ($1, $2, $3, $4, $5, 'A notice', 'osv', 'OSV', 'external', now(), now())`,
        [id, t.workspaceId, `demo:${id}`, category, severity],
      );
      return id;
    };
    const match = async (noticeId: string, appId: string, firstSeen: string, resolvedAt: string | null) => {
      const id = newId();
      await t.client.query(
        `insert into app_notice_matches (id, workspace_id, notice_id, app_id, component, match_reason, confidence, first_seen_at, last_seen_at, resolved_at) values ($1, $2, $3, $4, 'left-pad', 'left-pad 1.0.0 is affected', 'high', $5, $5, $6)`,
        [id, t.workspaceId, noticeId, appId, firstSeen, resolvedAt],
      );
      return id;
    };
    const open = await match(await notice('security', 'critical'), w.appId, '2026-11-01T09:00:00Z', null);
    const fixed = await match(await notice('security', 'high'), w.appId, '2026-11-02T09:00:00Z', '2026-11-05T09:00:00Z');
    await match(await notice('pricing', 'high'), w.appId, '2026-11-03T09:00:00Z', null);
    const archivedApp = newId();
    await t.client.query(`insert into apps (id, workspace_id, name, kind, owner_id, archived_at) values ($1, $2, 'Old portal', 'saas', $3, '2026-11-10T00:00:00Z')`, [archivedApp, t.workspaceId, w.ownerId]);
    const closedByArchive = await match(await notice('security', 'low'), archivedApp, '2026-11-04T09:00:00Z', '2026-11-10T00:00:01Z');

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    const events = await t.client.query<{action: string; subject_id: string; occurred_at: string; to_value: string; note: string}>(
      `select action, subject_id, to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as occurred_at, to_value, note from audit_events where action in ('notice.opened', 'notice.resolved') order by occurred_at, action`,
    );
    expect(events.rows.map((row) => [row.action, row.subject_id, row.occurred_at, row.to_value])).toEqual([
      ['notice.opened', open, '2026-11-01 09:00', 'critical'],
      ['notice.opened', fixed, '2026-11-02 09:00', 'high'],
      ['notice.opened', closedByArchive, '2026-11-04 09:00', 'low'],
      ['notice.resolved', fixed, '2026-11-05 09:00', 'high'],
    ]);
    expect(events.rows[0].note).toBe('left-pad 1.0.0 is affected');

    const insertOwnerChange = () =>
      t.client.query(
        `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id, from_value, to_value) values ($1, $2, now(), 'System', $3, 'app', $4, $4, $5, $5)`,
        [newId(), t.workspaceId, AUDIT_ACTION.appOwnerChanged, w.appId, w.ownerId],
      );
    await insertOwnerChange();
    await rollBackThrough(t, ROLLBACK_0018);
    expect((await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action in ('notice.opened', 'notice.resolved', 'app.owner_changed')`)).rows[0].n).toBe(5);
    await expect(insertOwnerChange()).rejects.toThrow(/audit_events_action_allowed/);
  });

  it('migration 0016 only widens the audit actions for entered notices; its rollback keeps every event and refuses new ones', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const insert = () =>
      t.client.query(
        `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id) values ($1, $2, now(), 'System', $3, 'app', $4, $4)`,
        [newId(), t.workspaceId, AUDIT_ACTION.noticeEntered, w.appId],
      );
    await insert();

    await rollBackThrough(t, ROLLBACK_0016);
    const count = async () => (await t.client.query<{n: number}>(`select count(*)::int as n from audit_events where action = $1`, [AUDIT_ACTION.noticeEntered])).rows[0].n;
    expect(await count()).toBe(1);
    await expect(insert()).rejects.toThrow(/audit_events_action_allowed/);

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    await insert();
    expect(await count()).toBe(2);
  });

  it('migration 0010 only widens the audit actions (app.unarchived); its rollback keeps every event and refuses new unarchive events', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const insert = (action: string) =>
      t.client.query(
        `insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id) values ($1, $2, now(), 'System', $3, 'app', $4, $4)`,
        [newId(), t.workspaceId, action, w.appId],
      );
    await insert(AUDIT_ACTION.appArchived);
    await insert(AUDIT_ACTION.appUnarchived);

    await rollBackThrough(t, ROLLBACK_0010);
    const count = async () => (await t.client.query<{n: number}>(`select count(*)::int as n from audit_events`)).rows[0].n;
    expect(await count()).toBe(2);
    await expect(insert(AUDIT_ACTION.appUnarchived)).rejects.toThrow(/audit_events_action_allowed/);

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    await insert(AUDIT_ACTION.appUnarchived);
    expect(await count()).toBe(3);
  });

  it('rolling back migration 0008 removes only the notice tables; apps stay and migrating again restores them', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const tables = async () =>
      (
        await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public' order by 1`)
      ).rows.map((r) => r.table_name);
    const before = await tables();
    await rollBackThrough(t, ROLLBACK_0008);
    expect(await tables()).toEqual(before.filter((name) => ![...TABLES_0008, ...TABLES_0009, ...TABLES_0011, ...TABLES_0013, ...TABLES_0014, ...TABLES_0015, ...TABLES_0017, ...TABLES_0021, ...TABLES_0023, ...TABLES_0025, ...TABLES_0027, ...TABLES_0028, ...TABLES_0029, ...TABLES_0030, ...TABLES_0034, ...TABLES_0036, ...TABLES_0037, ...TABLES_0038, ...TABLES_0039, ...TABLES_0040, ...TABLES_0041, ...TABLES_0042, ...TABLES_0043, ...TABLES_0044, ...TABLES_0045, ...TABLES_0046, ...TABLES_0047, ...TABLES_0048, ...TABLES_0049, ...TABLES_0050, ...TABLES_0051, ...TABLES_0052, ...TABLES_0053, ...TABLES_0056, ...TABLES_0057, ...TABLES_0058, ...TABLES_0062].includes(name)));
    expect((await t.client.query<{id: string}>(`select id from apps`)).rows).toEqual([{id: w.appId}]);
    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await tables()).toEqual(before);
  });

  it('rolling back migration 0007 removes criticality, repository URL and environments; apps stay and migrating again restores them', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    const columns = async () =>
      (
        await t.client.query<{column_name: string}>(
          `select column_name from information_schema.columns where table_name = 'apps' order by 1`,
        )
      ).rows.map((r) => r.column_name);
    const tables = async () =>
      (
        await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public' order by 1`)
      ).rows.map((r) => r.table_name);
    const beforeColumns = await columns();
    const beforeTables = await tables();

    await rollBackThrough(t, ROLLBACK_0007);
    expect(await columns()).toEqual(beforeColumns.filter((name) => ![...COLUMNS_0007, ...COLUMNS_0029].includes(name)));
    expect(await tables()).toEqual(beforeTables.filter((name) => ![...TABLES_0007, ...TABLES_0008, ...TABLES_0009, ...TABLES_0011, ...TABLES_0013, ...TABLES_0014, ...TABLES_0015, ...TABLES_0017, ...TABLES_0021, ...TABLES_0023, ...TABLES_0025, ...TABLES_0027, ...TABLES_0028, ...TABLES_0029, ...TABLES_0030, ...TABLES_0034, ...TABLES_0036, ...TABLES_0037, ...TABLES_0038, ...TABLES_0039, ...TABLES_0040, ...TABLES_0041, ...TABLES_0042, ...TABLES_0043, ...TABLES_0044, ...TABLES_0045, ...TABLES_0046, ...TABLES_0047, ...TABLES_0048, ...TABLES_0049, ...TABLES_0050, ...TABLES_0051, ...TABLES_0052, ...TABLES_0053, ...TABLES_0056, ...TABLES_0057, ...TABLES_0058, ...TABLES_0062].includes(name)));
    const kept = await t.client.query<{id: string}>(`select id from apps`);
    expect(kept.rows).toEqual([{id: w.appId}]);

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(beforeColumns);
    expect(await tables()).toEqual(beforeTables);
  });

  it('rolling back migration 0006 removes scopes and expiry columns; existing keys stay and migrating again restores the columns', async () => {
    const columns = async () =>
      (
        await t.client.query<{column_name: string}>(
          `select column_name from information_schema.columns where table_name = 'api_keys' order by 1`,
        )
      ).rows.map((r) => r.column_name);
    const tables = async () =>
      (
        await t.client.query<{table_name: string}>(`select table_name from information_schema.tables where table_schema = 'public' order by 1`)
      ).rows.map((r) => r.table_name);
    const beforeColumns = await columns();
    const beforeTables = await tables();

    await rollBackThrough(t, ROLLBACK_0006);
    expect(await columns()).toEqual(beforeColumns.filter((name) => ![...COLUMNS_0006, ...API_KEY_COLUMNS_0037].includes(name)));
    expect(await tables()).toEqual(beforeTables.filter((name) => ![...TABLES_0006, ...TABLES_0007, ...TABLES_0008, ...TABLES_0009, ...TABLES_0011, ...TABLES_0013, ...TABLES_0014, ...TABLES_0015, ...TABLES_0017, ...TABLES_0021, ...TABLES_0023, ...TABLES_0025, ...TABLES_0027, ...TABLES_0028, ...TABLES_0029, ...TABLES_0030, ...TABLES_0034, ...TABLES_0036, ...TABLES_0037, ...TABLES_0038, ...TABLES_0039, ...TABLES_0040, ...TABLES_0041, ...TABLES_0042, ...TABLES_0043, ...TABLES_0044, ...TABLES_0045, ...TABLES_0046, ...TABLES_0047, ...TABLES_0048, ...TABLES_0049, ...TABLES_0050, ...TABLES_0051, ...TABLES_0052, ...TABLES_0053, ...TABLES_0056, ...TABLES_0057, ...TABLES_0058, ...TABLES_0062].includes(name)));

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(beforeColumns);
    expect(await tables()).toEqual(beforeTables);
  });

  it('rolling back migration 0002 removes only the dependency monitoring columns and keeps the dependencies, and migrating again restores them', async () => {
    const w = await seedWorkspace(t, t.workspaceId);
    await t.db.insert(appDependencies).values({id: newId(), workspaceId: w.workspaceId, appId: w.appId, name: 'left-pad', currentVersion: '1.3.0'});
    const columns = async () =>
      (
        await t.client.query<{column_name: string}>(
          `select column_name from information_schema.columns where table_name = 'app_dependencies' order by 1`,
        )
      ).rows.map((r) => r.column_name);
    const before = await columns();

    await rollBackThrough(t, ROLLBACK_0003);
    const at0002 = await columns();
    await t.client.exec(rollbackSql(ROLLBACK_0002));
    expect(await columns()).toEqual(at0002.filter((name) => !COLUMNS_0002.includes(name)));
    const kept = await t.client.query<{name: string}>(`select name from app_dependencies`);
    expect(kept.rows).toEqual([{name: 'left-pad'}]);

    await migrate(drizzle(t.client), {migrationsFolder: MIGRATIONS_FOLDER});
    expect(await columns()).toEqual(before);
  });

  it('every rollback names the hash of the migration file it undoes, so migrating again re-applies it', () => {
    for (const file of [ROLLBACK_0063, ROLLBACK_0062, ROLLBACK_0061, ROLLBACK_0060, ROLLBACK_0059, ROLLBACK_0058, ROLLBACK_0057, ROLLBACK_0056, ROLLBACK_0055, ROLLBACK_0054, ROLLBACK_0053, ROLLBACK_0052, ROLLBACK_0051, ROLLBACK_0050, ROLLBACK_0049, ROLLBACK_0048, ROLLBACK_0047, ROLLBACK_0046, ROLLBACK_0045, ROLLBACK_0044, ROLLBACK_0043, ROLLBACK_0042, ROLLBACK_0041, ROLLBACK_0040, ROLLBACK_0039, ROLLBACK_0038, ROLLBACK_0037, ROLLBACK_0036, ROLLBACK_0035, ROLLBACK_0034, ROLLBACK_0033, ROLLBACK_0031, ROLLBACK_0030, ROLLBACK_0029, ROLLBACK_0009, ROLLBACK_0008, ROLLBACK_0007, ROLLBACK_0006, ROLLBACK_0005, ROLLBACK_0004, ROLLBACK_0003, ROLLBACK_0002, ROLLBACK_0001]) {
      const migration = readFileSync(path.join(MIGRATIONS_FOLDER, file.replace('.down.sql', '.sql')));
      const down = readFileSync(path.join(MIGRATIONS_FOLDER, 'rollback', file), 'utf8');
      expect(down, file).toContain(createHash('sha256').update(migration).digest('hex'));
    }
  });

  it('unit tests run on in-process PGlite with the real migrations, no Docker needed', async () => {
    expect(t.client).toBeInstanceOf(PGlite);
    const result = await t.client.query<{version: string}>('select version()');
    expect(result.rows[0].version).toMatch(/wasm/);
  });
});
