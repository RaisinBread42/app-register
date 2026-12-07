import {sql, type SQL} from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  CALENDAR_KINDS,
  CALENDAR_REMINDER_KIND,
  CALENDAR_REMINDER_KINDS,
  CALENDAR_REMINDER_MAX_DAYS,
  CALENDAR_SOURCES,
  type CalendarKind,
  type CalendarReminderKind,
  type CalendarSource,
  CIMA_REPORT_KINDS,
  REPORT_FORMAT,
  REPORT_FORMATS,
  type CimaReportKind,
  type ReportFormat,
} from '../constants';
import {
  DISPOSAL_METHODS,
  EXERCISE_RESULTS,
  EXIT_TASK_KIND,
  EXIT_TASK_KINDS,
  EXIT_TASK_STATUS,
  EXIT_TASK_STATUSES,
  RECOVERY_MINUTES_MAX,
  type DisposalMethod,
  type ExerciseResult,
  type ExitTaskKind,
  type ExitTaskStatus,
} from '../constants';
import {
  CIMA_INCIDENT_AFFECTED_KINDS,
  CIMA_INCIDENT_CHECK_STATUS,
  CIMA_INCIDENT_CHECK_STATUSES,
  CIMA_INCIDENT_CORRECTION_FIELDS,
  CIMA_INCIDENT_MATERIALITIES,
  CIMA_INCIDENT_MATERIALITY,
  CIMA_INCIDENT_SEVERITIES,
  CIMA_INCIDENT_SEVERITY,
  NOTIFICATION_KINDS,
  NOTIFICATION_METHODS,
  NOTIFICATION_STATUS,
  NOTIFICATION_STATUSES,
  type IncidentAffectedKind,
  type IncidentCheckStatus,
  type IncidentCorrectionField,
  type IncidentMateriality,
  type IncidentSeverity,
  type NotificationKind,
  type NotificationMethod,
  type NotificationStatus,
} from '../constants';
import {
  ASSESSMENT_DOCUMENT_PURPOSES,
  ASSESSMENT_PARTS,
  ASSESSMENT_STATUS,
  ASSESSMENT_STATUSES,
  ATTESTATION_RESULTS,
  BOARD_ACTION_STATUS,
  BOARD_ACTION_STATUSES,
  EVIDENCE_STATE,
  type AssessmentDocumentPurpose,
  type AssessmentPart,
  type AssessmentStatus,
  type AttestationResult,
  type BoardActionStatus,
  type EvidenceState,
} from '../constants';
import {
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_RESULTS,
  DUE_DILIGENCE_RESULTS_WITH_NOTE,
  EXCEPTION_COVERED_GAPS,
  RISK_RATING_MAX,
  RISK_RATING_MIN,
  RISK_SCORE_MAX,
  RISK_TREATMENTS,
  REVIEW_MONTHS_MAX,
  REVIEW_MONTHS_MIN,
  type ArrangementGap,
  type DueDiligenceArea,
  type DueDiligenceResult,
  type RiskTreatment,
} from '../constants';
import {
  ACCESS_SOURCES,
  ADVISORY_SEVERITIES,
  ADVISORY_SOURCES,
  AGENT_CONNECTION_STATUS,
  AGENT_CONNECTION_STATUSES,
  API_KEY_SCOPES,
  APP_CRITICALITIES,
  APP_ENVIRONMENTS,
  APP_KINDS,
  AUDIT_ACTIONS,
  AUDIT_SUBJECTS,
  CHANGE_KINDS,
  CONTRACT_DECISIONS,
  CONTRACT_DECISION_NOTE_MAX_LENGTH,
  CONTRACT_NOTICE_PERIOD_MAX_DAYS,
  COUNTED_RESOURCE_KINDS,
  DEFAULT_CONTRACT_TIME_ZONE,
  DEFAULT_DIGEST_TIME_ZONE,
  DEFAULT_ENTITY_TIME_ZONE,
  CLAUSE_SOURCES,
  CLAUSE_STATUS,
  CLAUSE_STATUSES,
  CONTRACT_CLAUSES,
  CONTRACT_REMINDER_MAX_DAYS,
  OBLIGATION_STATUS,
  OBLIGATION_STATUSES,
  RENEWAL_TYPES,
  ARRANGEMENT_CRITICALITIES,
  ARRANGEMENT_STATUS,
  ARRANGEMENT_STATUSES,
  DUE_DILIGENCE_STATUSES,
  LOCATION_KINDS,
  MATERIALITIES,
  ENTITY_RISK_PROFILES,
  ENTITY_ROLES,
  ASSET_LIFECYCLES,
  DATA_CLASSIFICATIONS,
  RECOVERY_HOURS_MAX,
  APPLICABILITIES,
  CONTROL_CADENCES,
  CONTROL_COVERAGES,
  OBLIGATION_TYPES,
  PACK_CHANGES,
  PACK_KEYS,
  PACK_STATUS,
  PACK_STATUSES,
  SOURCE_CLASSIFICATIONS,
  EVIDENCE_CONTENT_TYPES,
  EVIDENCE_FILE_MAX_BYTES,
  EVIDENCE_KIND,
  EVIDENCE_KINDS,
  FINDING_CLOSURES,
  FINDING_SEVERITIES,
  FINDING_STATUS,
  FINDING_STATUSES,
  RETENTION_MEASURES,
  RETENTION_MONTHS_MAX,
  RETEST_RESULTS,
  SCAN_STATUSES,
  CADENCE_BASES,
  SECURITY_AREAS,
  SECURITY_CADENCE_MONTHS_MAX,
  SECURITY_RESULT,
  SECURITY_RESULTS,
  type CadenceBasis,
  type SecurityArea,
  type SecurityResult,
  type EvidenceKind,
  type FindingClosure,
  type FindingSeverity,
  type FindingStatus,
  type RetentionMeasure,
  type RetestResult,
  type ScanStatus,
  type Applicability,
  type ControlCadence,
  type ControlCoverage,
  type ObligationType,
  type PackChange,
  type PackKey,
  type PackStatus,
  type SourceClassification,
  LICENCE_TYPES,
  REGULATED_STATUSES,
  DEFAULT_SCORING_VERSION,
  DELIVERY_ERROR_MAX_LENGTH,
  DELIVERY_STATUS,
  DELIVERY_STATUSES,
  DEPENDENCY_CHECK_ERRORS,
  MANIFEST_FILES,
  PACKAGE_FILE_SKIPS,
  DEPENDENCY_SOURCE,
  DEPENDENCY_SOURCES,
  DEPLOY_COMPONENT_DEFAULT,
  EMAIL_PROVIDERS,
  END_OF_SUPPORT_SOURCE,
  END_OF_SUPPORT_SOURCES,
  HEALTH_DIMENSIONS,
  HEALTH_STATUSES,
  HOSTING_CHECK_ERROR_MAX_LENGTH,
  HOURS_PER_DAY,
  ICON_FAILURES,
  ICON_MAX_BYTES,
  ICON_TYPES,
  INCIDENT_IMPACTS,
  INCIDENT_SCOPES,
  MATCH_CONFIDENCES,
  MATCH_STATUS,
  MATCH_STATUSES,
  MEMBER_ROLES,
  NOTICE_ALERT_STATUS,
  NOTICE_ALERT_STATUSES,
  NOTICE_CATEGORIES,
  NOTICE_ORIGINS,
  NOTICE_SEVERITIES,
  NOTICE_SOURCES,
  OWNERSHIP_CHANGE_REASONS,
  OWNERSHIP_ROLES,
  PACKAGE_ECOSYSTEMS,
  PERSON_STATUS,
  PERSON_STATUSES,
  PLANS,
  PROPOSAL_KINDS,
  PROPOSAL_STATUS,
  PROPOSAL_STATUSES,
  RELATIONSHIP_TARGET,
  RELATIONSHIP_TARGETS,
  RELATIONSHIP_VERIFICATIONS,
  RESOURCE_KINDS,
  SCORE_CAUSES,
  NOT_AFFECTED_REASON_MAX_LENGTH,
  NOT_AFFECTED_REASON_MIN_LENGTH,
  SCORING_VERSIONS,
  SHARE_LINK_MAX_DAYS,
  SOURCE_PROVIDERS,
  LEFT_OUT_REASONS,
  STACK_CHECK_FINDINGS,
  STACK_CHECK_PROJECT_NAME_MAX_LENGTH,
  SYNC_SOURCES,
  AZURE_LINKS,
  AZURE_RESOURCE_KINDS,
  type AzureLink,
  type AzureResourceKind,
  type AccessSource,
  type AdvisorySeverity,
  type AdvisorySource,
  type AgentConnectionStatus,
  type ApiKeyScope,
  type ChangeKind,
  type ContractDecision,
  type DeliveryStatus,
  type EmailProvider,
  type EndOfSupportSource,
  type EntityRiskProfile,
  type ClauseSource,
  type ClauseStatus,
  type ContractClause,
  type ObligationStatus,
  type RenewalType,
  type ArrangementCriticality,
  type ArrangementStatus,
  type DueDiligenceStatus,
  type LocationKind,
  type Materiality,
  type EntityRole,
  type AssetLifecycle,
  type DataClassification,
  type LicenceType,
  type RegulatedStatus,
  type HealthDimension,
  type HealthStatus,
  type IncidentImpact,
  type IncidentScope,
  type MemberRole,
  type PackageEcosystem,
  type Plan,
  type ProposalKind,
  type ProposalStatus,
  type RelationshipTarget,
  type RelationshipVerification,
  type ResourceKind,
  type ScoreCause,
  type ScoringVersion,
  type SourceProvider,
  type LeftOutReason,
  type StackCheckFinding,
  type SyncSource,
} from '../constants';

/** CHECK (column IN (...)) built from a constants array, so TS and DB share one list. */
function oneOf(column: AnyPgColumn, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

const id = () => uuid('id').primaryKey();
const createdAt = () =>
  timestamp('created_at', {withTimezone: true}).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', {withTimezone: true})
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
/** [80] Raw bytes (an icon image): a binary column, never JSON or text. */
const bytea = customType<{data: Uint8Array; driverData: Uint8Array}>({dataType: () => 'bytea'});

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, {onDelete: 'cascade'});

export const workspaces = pgTable(
  'workspaces',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique('workspaces_slug_unique'),
    /** [32] Which health scoring the workspace shows; v1 until a stakeholder approves v2. */
    scoringVersion: text('scoring_version').$type<ScoringVersion>().notNull().default(DEFAULT_SCORING_VERSION),
    /** [35] Who deadline alerts go to (owner and backup by default, plus alert_recipients), and whether they are sent at all. */
    alertsToOwner: boolean('alerts_to_owner').notNull().default(true),
    alertsToBackup: boolean('alerts_to_backup').notNull().default(true),
    /** Off until someone turns it on, which needs a dry run since the recipients last changed. */
    alertsSendingEnabled: boolean('alerts_sending_enabled').notNull().default(false),
    alertsDryRunAt: timestamp('alerts_dry_run_at', {withTimezone: true}),
    /** [38] When demo data was loaded in the app; while set, the workspace holds demo data only (D14). */
    demoLoadedAt: timestamp('demo_loaded_at', {withTimezone: true}),
    /** [38] When someone dismissed the first-run checklist for the workspace. */
    checklistDismissedAt: timestamp('checklist_dismissed_at', {withTimezone: true}),
    /** [40] Whether the daily job sends the weekly digest; off until someone turns it on. */
    digestSendingEnabled: boolean('digest_sending_enabled').notNull().default(false),
    /** [40] Whether a recipient with nothing new still gets the digest (off: no email for an empty week). */
    digestWhenEmpty: boolean('digest_when_empty').notNull().default(false),
    /** [46] Long notices get a generated, extractive summary. Off by default. */
    noticeSummariesEnabled: boolean('notice_summaries_enabled').notNull().default(false),
    /** [40] The IANA time zone whose Monday-to-Sunday weeks the digest covers. */
    digestTimeZone: text('digest_time_zone').notNull().default(DEFAULT_DIGEST_TIME_ZONE),
    /**
     * [81] Who created the workspace in the app, and the Idempotency-Key of that request: a repeat of it by the same
     * person answers with this workspace, even after their session moved into it. Null for workspaces made before.
     */
    createdByUserId: uuid('created_by_user_id').references((): AnyPgColumn => users.id),
    creationKey: text('creation_key'),
    /** [83] Free or paid. Null for a workspace from before plans: never limited, it counts as paid. */
    plan: text('plan').$type<Plan>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('workspaces_scoring_version_allowed', oneOf(t.scoringVersion, SCORING_VERSIONS)),
    check('workspaces_plan_allowed', oneOf(t.plan, PLANS)),
    uniqueIndex('workspaces_creator_key_unique').on(t.createdByUserId, t.creationKey),
  ],
);

/**
 * [37] Someone who signs in (D8: email and password). Users are not workspace data: one
 * user can belong to several workspaces through memberships. Never deleted, so the audit
 * history keeps who acted; a user leaves a workspace by losing the membership.
 */
export const users = pgTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    email: text('email').notNull().unique('users_email_unique'),
    /** scrypt, as `scrypt$N$r$p$salt$hash` (base64); never the password. */
    passwordHash: text('password_hash').notNull(),
    /** [82] The Cognito user's `sub` once they have signed in with Cognito: who they are there, whatever their email. */
    authSubject: text('auth_subject').unique('users_auth_subject_unique'),
    /** [82] The Cognito user pool (its issuer URL) that `auth_subject` belongs to: a replaced pool re-links by verified email. */
    authIssuer: text('auth_issuer'),
    /** Failed sign-ins in a row; the account locks for a while at SIGN_IN_MAX_FAILURES. */
    failedSignIns: integer('failed_sign_ins').notNull().default(0),
    lockedUntil: timestamp('locked_until', {withTimezone: true}),
    /**
     * [81] When an identity provider last confirmed that this person controls the email ([82]: Cognito with
     * email_verified). Null for password accounts: an email an Admin typed is not proof, so invitations wait for this.
     */
    emailVerifiedAt: timestamp('email_verified_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('users_name_not_blank', sql`btrim(${t.name}) <> ''`),
    check('users_failed_sign_ins_not_negative', sql`${t.failedSignIns} >= 0`),
  ],
);

/** [37] A user's role in one workspace (Admin or Member). Removing it removes the user's access there. */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, {onDelete: 'cascade'}),
    role: text('role').notNull().$type<MemberRole>(),
    /** [81] When the user last switched to or created this workspace: a new session starts in the latest one. */
    lastUsedAt: timestamp('last_used_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('memberships_workspace_user_unique').on(t.workspaceId, t.userId),
    check('memberships_role_allowed', oneOf(t.role, MEMBER_ROLES)),
  ],
);

/**
 * [81] An Admin's invitation for an email that has no account yet. It becomes a membership with this role the first
 * time someone signs in with that email; until then it can be revoked. Kept after it is accepted or revoked, as history.
 * At most one open invitation per workspace and email.
 */
export const workspaceInvitations = pgTable(
  'workspace_invitations',
  {
    id: id(),
    workspaceId: workspaceId(),
    email: text('email').notNull(),
    role: text('role').notNull().$type<MemberRole>(),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id),
    createdAt: createdAt(),
    acceptedAt: timestamp('accepted_at', {withTimezone: true}),
    revokedAt: timestamp('revoked_at', {withTimezone: true}),
  },
  (t) => [
    check('workspace_invitations_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('workspace_invitations_role_allowed', oneOf(t.role, MEMBER_ROLES)),
    check('workspace_invitations_accepted_or_revoked', sql`${t.acceptedAt} is null or ${t.revokedAt} is null`),
    uniqueIndex('workspace_invitations_open_unique')
      .on(t.workspaceId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
    index('workspace_invitations_email_idx').on(t.email),
  ],
);

/**
 * [90] A read-only share link to the workspace summary. Only the SHA-256 hash of its random token is stored; the token
 * is shown once, to the Admin who made it. It works until `expires_at` (at most SHARE_LINK_MAX_DAYS after it was made)
 * or until revoked, and only while the person who made it is still a member of the workspace.
 */
export const shareLinks = pgTable(
  'share_links',
  {
    id: id(),
    workspaceId: workspaceId(),
    tokenHash: text('token_hash').notNull().unique(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, {onDelete: 'cascade'}),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
    revokedAt: timestamp('revoked_at', {withTimezone: true}),
  },
  (t) => [
    check('share_links_expiry_after_creation', sql`${t.expiresAt} > ${t.createdAt}`),
    check('share_links_expiry_at_most_max_days', sql`${t.expiresAt} <= ${t.createdAt} + interval '${sql.raw(String(SHARE_LINK_MAX_DAYS * HOURS_PER_DAY))} hours'`),
    index('share_links_workspace_idx').on(t.workspaceId),
  ],
);

/**
 * [37] A signed-in session in one workspace. Only the token's hash is stored; the token
 * itself lives in the user's httpOnly cookie. It ends at `expires_at` or when revoked
 * (sign-out, or the membership removed).
 */
export const userSessions = pgTable(
  'user_sessions',
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, {onDelete: 'cascade'}),
    tokenHash: text('token_hash').notNull().unique('user_sessions_token_hash_unique'),
    expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
    revokedAt: timestamp('revoked_at', {withTimezone: true}),
    /** [59] Set when an AI agent holds this session for the user: it acts as them, with fewer rights, for a short while. */
    agentName: text('agent_name'),
    createdAt: createdAt(),
  },
  (t) => [index('user_sessions_user_idx').on(t.userId)],
);

/**
 * [59] An AI agent's request to act for a user. The agent holds the poll secret (only its hash is kept) and shows the
 * user the short code; a signed-in user approves or denies it, which ties it to their workspace; the agent then picks up
 * a session once. Requests expire after AGENT_REQUEST_MINUTES whatever their status.
 */
export const agentConnections = pgTable(
  'agent_connections',
  {
    id: id(),
    userCode: text('user_code').notNull().unique('agent_connections_user_code_unique'),
    pollTokenHash: text('poll_token_hash').notNull().unique('agent_connections_poll_token_hash_unique'),
    agentName: text('agent_name').notNull(),
    status: text('status').$type<AgentConnectionStatus>().notNull().default(AGENT_CONNECTION_STATUS.pending),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, {onDelete: 'cascade'}),
    userId: uuid('user_id').references(() => users.id, {onDelete: 'cascade'}),
    sessionId: uuid('session_id').references(() => userSessions.id, {onDelete: 'set null'}),
    expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
    decidedAt: timestamp('decided_at', {withTimezone: true}),
    deliveredAt: timestamp('delivered_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    check('agent_connections_status_allowed', oneOf(t.status, AGENT_CONNECTION_STATUSES)),
    // A decided request names who decided it, in which workspace; a pending one names no one.
    check('agent_connections_decided_by_someone', sql`(${t.status} = ${sql.raw(`'${AGENT_CONNECTION_STATUS.pending}'`)}) = (${t.userId} is null and ${t.workspaceId} is null and ${t.decidedAt} is null)`),
  ],
);

export const people = pgTable(
  'people',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    status: text('status').notNull().default(PERSON_STATUS.active),
    leftOn: date('left_on', {mode: 'string'}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('people_id_workspace_unique').on(t.id, t.workspaceId),
    unique('people_workspace_email_unique').on(t.workspaceId, t.email),
    check('people_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('people_status_allowed', oneOf(t.status, PERSON_STATUSES)),
    check(
      'people_left_on_matches_status',
      sql`(${t.status} = ${sql.raw(`'${PERSON_STATUS.left}'`)}) = (${t.leftOn} is not null)`,
    ),
  ],
);

export const apps = pgTable(
  'apps',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    category: text('category'),
    vendor: text('vendor'),
    description: text('description'),
    ownerId: uuid('owner_id').notNull(),
    /** Optional since spec v1.0 (decision D6): a missing backup owner is a setup item, not an error. */
    backupOwnerId: uuid('backup_owner_id'),
    renewalDate: date('renewal_date', {mode: 'string'}),
    noticeDeadline: date('notice_deadline', {mode: 'string'}),
    billingCycle: text('billing_cycle'),
    costCents: integer('cost_cents'),
    runtimeLocation: text('runtime_location'),
    dataAndKeys: text('data_and_keys'),
    whatBreaksIfStopped: text('what_breaks_if_stopped'),
    /** low … critical; null until someone sets it. */
    criticality: text('criticality'),
    /** Where the code lives (https only). */
    repositoryUrl: text('repository_url'),
    /** [80] The application's own website (http or https); its icon is fetched from there. */
    websiteUrl: text('website_url'),
    archivedAt: timestamp('archived_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('apps_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'apps_owner_fk',
      columns: [t.ownerId, t.workspaceId],
      foreignColumns: [people.id, people.workspaceId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'apps_backup_owner_fk',
      columns: [t.backupOwnerId, t.workspaceId],
      foreignColumns: [people.id, people.workspaceId],
    }).onDelete('restrict'),
    check('apps_kind_allowed', oneOf(t.kind, APP_KINDS)),
    check('apps_criticality_allowed', oneOf(t.criticality, APP_CRITICALITIES)),
    check('apps_owner_not_backup', sql`${t.ownerId} <> ${t.backupOwnerId}`),
    check(
      'apps_notice_before_renewal',
      sql`${t.noticeDeadline} <= ${t.renewalDate}`,
    ),
    check('apps_cost_not_negative', sql`${t.costCents} >= 0`),
    uniqueIndex('apps_workspace_name_active_unique')
      .on(t.workspaceId, sql`lower(${t.name})`)
      .where(sql`${t.archivedAt} is null`),
    index('apps_workspace_notice_deadline_active_idx')
      .on(t.workspaceId, t.noticeDeadline)
      .where(sql`${t.archivedAt} is null`),
    index('apps_owner_idx').on(t.ownerId),
    index('apps_backup_owner_idx').on(t.backupOwnerId),
  ],
);

/**
 * [80] The icon fetched from an app's website: one row per app, written by the last fetch. `website_url` is the site it
 * was fetched for, so a changed website is fetched again. With `bytes`, the icon is shown; with `failure`, the fetch
 * failed and the initials stay; with neither, someone chose the initials.
 */
export const appIcons = pgTable(
  'app_icons',
  {
    appId: uuid('app_id').primaryKey(),
    workspaceId: workspaceId(),
    websiteUrl: text('website_url'),
    contentType: text('content_type'),
    bytes: bytea('bytes'),
    /** The address the image was read from, after redirects. */
    sourceUrl: text('source_url'),
    fetchedAt: timestamp('fetched_at', {withTimezone: true}).notNull().defaultNow(),
    failure: text('failure'),
  },
  (t) => [
    foreignKey({
      name: 'app_icons_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    check('app_icons_content_type_allowed', oneOf(t.contentType, ICON_TYPES)),
    check('app_icons_failure_allowed', oneOf(t.failure, ICON_FAILURES)),
    check('app_icons_bytes_have_type', sql`(${t.bytes} is null) = (${t.contentType} is null)`),
    check('app_icons_bytes_or_failure', sql`${t.bytes} is null or ${t.failure} is null`),
    check('app_icons_size', sql`octet_length(${t.bytes}) <= ${sql.raw(String(ICON_MAX_BYTES))}`),
  ],
);

/** The environments an app runs in: one row per environment (no array column). */
/**
 * [34] An app's contract, one row per version: a change adds a row, so the history is
 * kept. The newest row is the contract now. `apps.renewal_date` and `apps.notice_deadline`
 * stay, holding the newest version's renewal date and cancellation deadline, so
 * everything that reads them keeps working.
 */
export const appContracts = pgTable(
  'app_contracts',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Assigned at insert: the order versions were written in, even when two saves overlap. */
    seq: bigint('seq', {mode: 'number'}).generatedAlwaysAsIdentity(),
    appId: uuid('app_id').notNull(),
    renewalDate: date('renewal_date', {mode: 'string'}),
    isAutoRenew: boolean('is_auto_renew').notNull().default(false),
    noticePeriodDays: integer('notice_period_days'),
    /** IANA name; the deadline passes at the end of its day in this zone. */
    timeZone: text('time_zone').notNull().default(DEFAULT_CONTRACT_TIME_ZONE),
    /** A cancellation deadline a person set by hand, used instead of the worked-out one. */
    deadlineOverride: date('deadline_override', {mode: 'string'}),
    createdBy: text('created_by').notNull(),
    /** [37] The signed-in user who saved it, when it was one (names are not unique). */
    createdByUserId: uuid('created_by_user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('app_contracts_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({name: 'app_contracts_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    index('app_contracts_app_idx').on(t.appId, t.seq),
    check('app_contracts_notice_period_range', sql`${t.noticePeriodDays} is null or ${t.noticePeriodDays} between 0 and ${sql.raw(String(CONTRACT_NOTICE_PERIOD_MAX_DAYS))}`),
    check('app_contracts_override_before_renewal', sql`${t.deadlineOverride} is null or ${t.renewalDate} is null or ${t.deadlineOverride} <= ${t.renewalDate}`),
  ],
);

/** [34] What someone decided at a cancellation deadline; the deadline is kept, so a new one needs its own decision. */
export const contractDecisions = pgTable(
  'contract_decisions',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    contractId: uuid('contract_id').notNull(),
    deadline: date('deadline', {mode: 'string'}).notNull(),
    decision: text('decision').$type<ContractDecision>().notNull(),
    note: text('note').notNull(),
    decidedBy: text('decided_by').notNull(),
    /** [37] The signed-in user who decided, when it was one (names are not unique). */
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id),
    decidedAt: timestamp('decided_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'contract_decisions_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'contract_decisions_contract_fk', columns: [t.contractId, t.workspaceId], foreignColumns: [appContracts.id, appContracts.workspaceId]}).onDelete('cascade'),
    index('contract_decisions_app_idx').on(t.appId, t.decidedAt),
    check('contract_decisions_decision_allowed', oneOf(t.decision, CONTRACT_DECISIONS)),
    check('contract_decisions_note_length', sql`char_length(${t.note}) between 1 and ${sql.raw(String(CONTRACT_DECISION_NOTE_MAX_LENGTH))}`),
  ],
);

export const appEnvironments = pgTable(
  'app_environments',
  {
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    environment: text('environment').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({name: 'app_environments_pk', columns: [t.appId, t.environment]}),
    foreignKey({
      name: 'app_environments_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    check('app_environments_environment_allowed', oneOf(t.environment, APP_ENVIRONMENTS)),
  ],
);

export const noticeAlerts = pgTable(
  'notice_alerts',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    noticeDeadline: date('notice_deadline', {mode: 'string'}).notNull(),
    offsetDays: integer('offset_days').notNull(),
    dueOn: date('due_on', {mode: 'string'}).notNull(),
    status: text('status').notNull().default(NOTICE_ALERT_STATUS.scheduled),
    sentAt: timestamp('sent_at', {withTimezone: true}),
    acknowledgedAt: timestamp('acknowledged_at', {withTimezone: true}),
    acknowledgedById: uuid('acknowledged_by_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'notice_alerts_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'notice_alerts_acknowledged_by_fk',
      columns: [t.acknowledgedById, t.workspaceId],
      foreignColumns: [people.id, people.workspaceId],
    }).onDelete('restrict'),
    unique('notice_alerts_app_deadline_offset_unique').on(
      t.appId,
      t.noticeDeadline,
      t.offsetDays,
    ),
    check('notice_alerts_offset_positive', sql`${t.offsetDays} > 0`),
    check('notice_alerts_status_allowed', oneOf(t.status, NOTICE_ALERT_STATUSES)),
    check(
      'notice_alerts_sent_has_sent_at',
      sql`${t.status} <> ${sql.raw(`'${NOTICE_ALERT_STATUS.sent}'`)} or ${t.sentAt} is not null`,
    ),
    check(
      'notice_alerts_acknowledged_has_acknowledged_at',
      sql`${t.status} <> ${sql.raw(`'${NOTICE_ALERT_STATUS.acknowledged}'`)} or ${t.acknowledgedAt} is not null`,
    ),
    index('notice_alerts_workspace_status_due_idx').on(
      t.workspaceId,
      t.status,
      t.dueOn,
    ),
    index('notice_alerts_scheduled_due_idx')
      .on(t.dueOn)
      .where(sql`${t.status} = ${sql.raw(`'${NOTICE_ALERT_STATUS.scheduled}'`)}`),
    index('notice_alerts_acknowledged_by_idx').on(t.acknowledgedById),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: bigint('size_bytes', {mode: 'number'}).notNull(),
    storageKey: text('storage_key').notNull().unique('attachments_storage_key_unique'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'attachments_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    check('attachments_size_not_negative', sql`${t.sizeBytes} >= 0`),
    index('attachments_app_idx').on(t.appId),
  ],
);

/**
 * Append-only history: no updated_at, and a hand-written trigger in
 * drizzle/0000_init.sql refuses UPDATE (drizzle-kit cannot generate triggers).
 */
export const ownershipChanges = pgTable(
  'ownership_changes',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    role: text('role').notNull(),
    fromPersonId: uuid('from_person_id'),
    toPersonId: uuid('to_person_id').notNull(),
    reason: text('reason').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'ownership_changes_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'ownership_changes_from_person_fk',
      columns: [t.fromPersonId, t.workspaceId],
      foreignColumns: [people.id, people.workspaceId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'ownership_changes_to_person_fk',
      columns: [t.toPersonId, t.workspaceId],
      foreignColumns: [people.id, people.workspaceId],
    }).onDelete('restrict'),
    check('ownership_changes_role_allowed', oneOf(t.role, OWNERSHIP_ROLES)),
    check(
      'ownership_changes_reason_allowed',
      oneOf(t.reason, OWNERSHIP_CHANGE_REASONS),
    ),
    check(
      'ownership_changes_from_differs_from_to',
      sql`${t.fromPersonId} is distinct from ${t.toPersonId}`,
    ),
    index('ownership_changes_app_created_idx').on(t.appId, t.createdAt),
    index('ownership_changes_from_person_idx').on(t.fromPersonId),
    index('ownership_changes_to_person_idx').on(t.toPersonId),
  ],
);

export const reviewCycles = pgTable(
  'review_cycles',
  {
    id: id(),
    workspaceId: workspaceId(),
    quarter: text('quarter').notNull(),
    startedOn: date('started_on', {mode: 'string'}).notNull(),
    closedOn: date('closed_on', {mode: 'string'}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('review_cycles_id_workspace_unique').on(t.id, t.workspaceId),
    unique('review_cycles_workspace_quarter_unique').on(t.workspaceId, t.quarter),
    check(
      'review_cycles_closed_after_started',
      sql`${t.closedOn} >= ${t.startedOn}`,
    ),
  ],
);

/** still_used / still_owned stay null until the reviewer answers. */
export const reviewItems = pgTable(
  'review_items',
  {
    id: id(),
    workspaceId: workspaceId(),
    cycleId: uuid('cycle_id').notNull(),
    appId: uuid('app_id').notNull(),
    stillUsed: boolean('still_used'),
    stillOwned: boolean('still_owned'),
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'review_items_cycle_fk',
      columns: [t.cycleId, t.workspaceId],
      foreignColumns: [reviewCycles.id, reviewCycles.workspaceId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'review_items_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    unique('review_items_cycle_app_unique').on(t.cycleId, t.appId),
    index('review_items_app_idx').on(t.appId),
  ],
);

/**
 * [130] When a lockfile (an import, a repository read or a production deploy report with an indirect list) last gave an
 * app's indirect packages. No row: none has, so the Dependencies tab shows the gap, never "none" as a pass.
 */
export const appIndirectReads = pgTable(
  'app_indirect_reads',
  {
    workspaceId: workspaceId(),
    appId: uuid('app_id').primaryKey(),
    readAt: timestamp('read_at', {withTimezone: true}).notNull(),
  },
  (t) => [
    foreignKey({
      name: 'app_indirect_reads_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
  ],
);

/**
 * [132] The package file an app's dependencies were last read from, by an import or a repository read: which file and
 * when, so the Dependencies tab can name it ("49 packages from pnpm-lock.yaml · read 2 min ago").
 */
export const appPackageFiles = pgTable(
  'app_package_files',
  {
    workspaceId: workspaceId(),
    appId: uuid('app_id').primaryKey(),
    fileName: text('file_name').notNull(),
    readAt: timestamp('read_at', {withTimezone: true}).notNull(),
  },
  (t) => [
    foreignKey({
      name: 'app_package_files_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    check('app_package_files_file_name_allowed', oneOf(t.fileName, MANIFEST_FILES)),
  ],
);

/**
 * [132] What the app's last package file read left aside, one row each, in order: another lockfile the repository has
 * (the one read was changed more recently), or a project of a pnpm workspace other than the root one. Replaced by each read.
 */
export const appPackageFileSkips = pgTable(
  'app_package_file_skips',
  {
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({name: 'app_package_file_skips_pk', columns: [t.appId, t.kind, t.position]}),
    foreignKey({
      name: 'app_package_file_skips_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    check('app_package_file_skips_kind_allowed', oneOf(t.kind, PACKAGE_FILE_SKIPS)),
  ],
);

/**
 * [130] A runtime package an app's lockfile installs that is not a direct dependency: one row per name and version.
 * Checked against OSV only (no npm "latest": a version lag here is noise). Replaced as a whole by each lockfile, except
 * that a production deploy report replaces only what its own pipeline component reported (`deploy_component`).
 */
export const appIndirectPackages = pgTable(
  'app_indirect_packages',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    name: text('name').notNull(),
    version: text('version').notNull(),
    deployComponent: text('deploy_component'),
    /** [157] The host it was downloaded from when not the npm registry (a vendor's CDN, a git host); null for the registry or not known. */
    sourceHost: text('source_host'),
    /** How many of the app's direct runtime packages bring it in; the first INDIRECT_VIA_MAX are rows of `app_indirect_package_vias`. */
    viaCount: integer('via_count').notNull().default(0),
    /** When OSV last answered for it; null until then. */
    checkedAt: timestamp('checked_at', {withTimezone: true}),
    checkError: text('check_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('app_indirect_packages_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'app_indirect_packages_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    // Also serves "an app's indirect packages".
    uniqueIndex('app_indirect_packages_app_name_version_unique').on(t.appId, sql`lower(${t.name})`, t.version),
    check('app_indirect_packages_check_error_allowed', oneOf(t.checkError, DEPENDENCY_CHECK_ERRORS)),
  ],
);

/** [130] A direct runtime package of the app that brings an indirect package in, by name, in name order. */
export const appIndirectPackageVias = pgTable(
  'app_indirect_package_vias',
  {
    workspaceId: workspaceId(),
    packageId: uuid('package_id').notNull(),
    directName: text('direct_name').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({name: 'app_indirect_package_vias_pk', columns: [t.packageId, t.position]}),
    foreignKey({
      name: 'app_indirect_package_vias_package_fk',
      columns: [t.packageId, t.workspaceId],
      foreignColumns: [appIndirectPackages.id, appIndirectPackages.workspaceId],
    }).onDelete('cascade'),
  ],
);

/**
 * [130] An advisory OSV lists for an indirect package's version, with the first version OSV says fixes it (null when it
 * names none). Rows of what the check found, replaced by each answer, as `dependency_advisories` are.
 */
export const indirectPackageAdvisories = pgTable(
  'indirect_package_advisories',
  {
    id: id(),
    workspaceId: workspaceId(),
    packageId: uuid('package_id').notNull(),
    advisoryId: text('advisory_id').notNull(),
    severity: text('severity').$type<AdvisorySeverity>().notNull(),
    summary: text('summary').notNull().default(''),
    fixedVersion: text('fixed_version'),
    /** [150] The highest version OSV lists as fixing it, over every affected range: a repository at or above it has the fix. */
    highestFixedVersion: text('highest_fixed_version'),
    position: integer('position').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('indirect_package_advisories_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'indirect_package_advisories_package_fk',
      columns: [t.packageId, t.workspaceId],
      foreignColumns: [appIndirectPackages.id, appIndirectPackages.workspaceId],
    }).onDelete('cascade'),
    // Also serves "a package's advisories".
    unique('indirect_package_advisories_package_advisory_unique').on(t.packageId, t.advisoryId),
    check('indirect_package_advisories_severity_allowed', oneOf(t.severity, ADVISORY_SEVERITIES)),
  ],
);

/** [130] Another id for an indirect package's advisory (the CVE for a GHSA), so its notice reads as a direct one's does. */
export const indirectAdvisoryAliases = pgTable(
  'indirect_advisory_aliases',
  {
    workspaceId: workspaceId(),
    advisoryRowId: uuid('advisory_row_id').notNull(),
    alias: text('alias').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({name: 'indirect_advisory_aliases_pk', columns: [t.advisoryRowId, t.alias]}),
    foreignKey({
      name: 'indirect_advisory_aliases_advisory_fk',
      columns: [t.advisoryRowId, t.workspaceId],
      foreignColumns: [indirectPackageAdvisories.id, indirectPackageAdvisories.workspaceId],
    }).onDelete('cascade'),
  ],
);

/**
 * [130] AC8: a person's Not affected record on an indirect package's advisory, with [129]'s rules. Kept by the app, package
 * name and version rather than a package row, since a lockfile read replaces rows: it applies while the app has that
 * name and version installed, and again if they come back.
 */
export const indirectNotAffected = pgTable(
  'indirect_not_affected',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    /** The advisory's id as monitoring found it, such as GHSA-xxxx-xxxx-xxxx. */
    advisoryId: text('advisory_id').notNull(),
    packageName: text('package_name').notNull(),
    version: text('version').notNull(),
    reason: text('reason').notNull(),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    decidedByName: text('decided_by_name').notNull(),
    decidedAt: timestamp('decided_at', {withTimezone: true}).notNull(),
    withdrawnByUserId: uuid('withdrawn_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    withdrawnAt: timestamp('withdrawn_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    unique('indirect_not_affected_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'indirect_not_affected_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    // One record in force per app, package name, version and advisory; also serves "an app's records in force".
    uniqueIndex('indirect_not_affected_active_unique').on(t.appId, t.packageName, t.version, t.advisoryId).where(sql`${t.withdrawnAt} is null`),
    check(
      'indirect_not_affected_reason_length',
      sql`char_length(${t.reason}) between ${sql.raw(String(NOT_AFFECTED_REASON_MIN_LENGTH))} and ${sql.raw(String(NOT_AFFECTED_REASON_MAX_LENGTH))}`,
    ),
    check('indirect_not_affected_withdrawn_by_someone', sql`${t.withdrawnByUserId} is null or ${t.withdrawnAt} is not null`),
  ],
);

/** What an app runs on or pulls in: a library or SDK, added by hand or imported from a package file. */
export const appDependencies = pgTable(
  'app_dependencies',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    name: text('name').notNull(),
    currentVersion: text('current_version').notNull(),
    latestVersion: text('latest_version'),
    recommendedAction: text('recommended_action'),
    /** `import` rows came from a package file and are removed when a later import no longer lists them. */
    source: text('source').notNull().default(DEPENDENCY_SOURCE.manual),
    isDev: boolean('is_dev').notNull().default(false),
    /** [85] The pipeline component whose production deploy report last listed this package; a report removes only its own. */
    deployComponent: text('deploy_component'),
    /** [157] The host its lockfile downloaded it from when not the npm registry (a vendor's CDN, a git host); null for the registry or not known. */
    sourceHost: text('source_host'),
    /** When monitoring last checked this row; null until the first check. */
    checkedAt: timestamp('checked_at', {withTimezone: true}),
    checkError: text('check_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('app_dependencies_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'app_dependencies_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    // Also serves "an app's dependencies".
    uniqueIndex('app_dependencies_app_name_unique').on(t.appId, sql`lower(${t.name})`),
    check('app_dependencies_source_allowed', oneOf(t.source, DEPENDENCY_SOURCES)),
    check('app_dependencies_check_error_allowed', oneOf(t.checkError, DEPENDENCY_CHECK_ERRORS)),
  ],
);

/**
 * One advisory known for a dependency's tracked version: an id a person recorded
 * by hand (`manual`, severity unknown) or one the OSV check found (`osv`).
 * `position` keeps the order the ids were given in.
 */
export const dependencyAdvisories = pgTable(
  'dependency_advisories',
  {
    id: id(),
    workspaceId: workspaceId(),
    dependencyId: uuid('dependency_id').notNull(),
    /** The advisory's own id, such as CVE-2026-1234 or GHSA-xxxx-xxxx-xxxx. */
    advisoryId: text('advisory_id').notNull(),
    source: text('source').$type<AdvisorySource>().notNull(),
    severity: text('severity').$type<AdvisorySeverity>().notNull(),
    summary: text('summary').notNull().default(''),
    /** [150] The first version OSV says fixes it for this dependency's version; null when it names none, or recorded by hand. */
    fixedVersion: text('fixed_version'),
    /** [150] The highest version OSV lists as fixing it, over every affected range: a repository at or above it has the fix. */
    highestFixedVersion: text('highest_fixed_version'),
    position: integer('position').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('dependency_advisories_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'dependency_advisories_dependency_fk',
      columns: [t.dependencyId, t.workspaceId],
      foreignColumns: [appDependencies.id, appDependencies.workspaceId],
    }).onDelete('cascade'),
    // Also serves "a dependency's advisories".
    unique('dependency_advisories_dependency_advisory_source_unique').on(t.dependencyId, t.advisoryId, t.source),
    check('dependency_advisories_source_allowed', oneOf(t.source, ADVISORY_SOURCES)),
    check('dependency_advisories_severity_allowed', oneOf(t.severity, ADVISORY_SEVERITIES)),
  ],
);

/** Another id for the same advisory (e.g. the CVE for a GHSA), so an id recorded by hand is counted once. */
export const dependencyAdvisoryAliases = pgTable(
  'dependency_advisory_aliases',
  {
    workspaceId: workspaceId(),
    advisoryRowId: uuid('advisory_row_id').notNull(),
    alias: text('alias').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    // Also serves "an advisory's aliases".
    primaryKey({name: 'dependency_advisory_aliases_pk', columns: [t.advisoryRowId, t.alias]}),
    foreignKey({
      name: 'dependency_advisory_aliases_advisory_fk',
      columns: [t.advisoryRowId, t.workspaceId],
      foreignColumns: [dependencyAdvisories.id, dependencyAdvisories.workspaceId],
    }).onDelete('cascade'),
  ],
);

/**
 * [129] A person's record that one advisory monitoring found does not affect one version of a package: why, who and when.
 * Who is the signed-in user's id, with their name copied beside it as the CIMA records do ([94]), so personal-data removal
 * ([41]) can make it read "Removed person". It applies while it is not withdrawn and the package in use is still
 * `packageName` at `version`; while it applies the advisory counts nowhere (status, score, notices). A rename or a version
 * change lapses it; withdrawing it keeps the row as history.
 */
export const dependencyNotAffected = pgTable(
  'dependency_not_affected',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    dependencyId: uuid('dependency_id').notNull(),
    /** The advisory's id as monitoring found it, such as GHSA-xxxx-xxxx-xxxx. */
    advisoryId: text('advisory_id').notNull(),
    /** The package's name and version in use when it was recorded: it covers that package at that version only. */
    packageName: text('package_name').notNull(),
    version: text('version').notNull(),
    reason: text('reason').notNull(),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    decidedByName: text('decided_by_name').notNull(),
    decidedAt: timestamp('decided_at', {withTimezone: true}).notNull(),
    withdrawnByUserId: uuid('withdrawn_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    withdrawnAt: timestamp('withdrawn_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    unique('dependency_not_affected_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'dependency_not_affected_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'dependency_not_affected_dependency_fk',
      columns: [t.dependencyId, t.workspaceId],
      foreignColumns: [appDependencies.id, appDependencies.workspaceId],
    }).onDelete('cascade'),
    // One record in force per advisory, package name and version; also serves "a dependency's records in force".
    uniqueIndex('dependency_not_affected_active_unique').on(t.dependencyId, t.advisoryId, t.packageName, t.version).where(sql`${t.withdrawnAt} is null`),
    check(
      'dependency_not_affected_reason_length',
      sql`char_length(${t.reason}) between ${sql.raw(String(NOT_AFFECTED_REASON_MIN_LENGTH))} and ${sql.raw(String(NOT_AFFECTED_REASON_MAX_LENGTH))}`,
    ),
    check('dependency_not_affected_withdrawn_by_someone', sql`${t.withdrawnByUserId} is null or ${t.withdrawnAt} is not null`),
  ],
);

/**
 * [44] A verified relationship (spec §3 P1, "only where verified"): the app depends on another app, an API, a data store
 * or a service, and says how that is known (entered by a person, or imported from a named source). Nothing inferred is
 * stored. Removing one sets removed_at, so archiving an app or removing a link keeps the record and its audit history.
 */
export const appRelationships = pgTable(
  'app_relationships',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    targetKind: text('target_kind').$type<RelationshipTarget>().notNull(),
    /** When the target is another app. */
    targetAppId: uuid('target_app_id'),
    /** When the target is an API, a data store or a service. */
    targetName: text('target_name'),
    description: text('description'),
    verification: text('verification').$type<RelationshipVerification>().notNull(),
    /** Who entered it, or which source it was imported from. */
    verifiedBy: text('verified_by').notNull(),
    removedAt: timestamp('removed_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({name: 'app_relationships_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'app_relationships_target_app_fk', columns: [t.targetAppId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    check('app_relationships_target_kind_allowed', oneOf(t.targetKind, RELATIONSHIP_TARGETS)),
    check('app_relationships_verification_allowed', oneOf(t.verification, RELATIONSHIP_VERIFICATIONS)),
    check(
      'app_relationships_target_shape',
      sql`(${t.targetKind} = ${sql.raw(`'${RELATIONSHIP_TARGET.app}'`)} and ${t.targetAppId} is not null and ${t.targetName} is null) or (${t.targetKind} <> ${sql.raw(`'${RELATIONSHIP_TARGET.app}'`)} and ${t.targetAppId} is null and ${t.targetName} is not null)`,
    ),
    check('app_relationships_not_self', sql`${t.targetAppId} is distinct from ${t.appId}`),
    index('app_relationships_app_idx').on(t.workspaceId, t.appId),
    index('app_relationships_target_app_idx').on(t.workspaceId, t.targetAppId),
  ],
);

/**
 * [79] Who has access to an application, in some role (no role levels): a person in People, how it was recorded and by
 * whom. App Register tracks access, it never grants or revokes it: marking it removed sets removed_at with who and why,
 * so the row stays as history. At most one active row per application and person.
 */
export const appAccess = pgTable(
  'app_access',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    personId: uuid('person_id').notNull(),
    note: text('note'),
    source: text('source').$type<AccessSource>().notNull(),
    addedAt: timestamp('added_at', {withTimezone: true}).notNull().defaultNow(),
    /** Who recorded it, by name as the audit trail shows them (a user, an API key, or a user via their AI agent). */
    addedBy: text('added_by').notNull(),
    addedByUserId: uuid('added_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    removedAt: timestamp('removed_at', {withTimezone: true}),
    removedBy: text('removed_by'),
    removedByUserId: uuid('removed_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    removalReason: text('removal_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({name: 'app_access_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'app_access_person_fk', columns: [t.personId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('restrict'),
    check('app_access_source_allowed', oneOf(t.source, ACCESS_SOURCES)),
    // Removed means who, when and why are all known; active means none of them is.
    check('app_access_removal_complete', sql`(${t.removedAt} is null) = (${t.removedBy} is null and ${t.removalReason} is null)`),
    uniqueIndex('app_access_one_active_per_person').on(t.workspaceId, t.appId, t.personId).where(sql`${t.removedAt} is null`),
    index('app_access_person_idx').on(t.workspaceId, t.personId),
  ],
);

/**
 * [42] A token for a code host (decision D11): a fine-grained, read-only token, stored only encrypted (AES-256-GCM under
 * CREDENTIALS_KEY) as three base64 columns, with its last four characters so a person can tell tokens apart. Revoked
 * tokens stay for the history but are never used again.
 */
export const sourceCredentials = pgTable(
  'source_credentials',
  {
    id: id(),
    workspaceId: workspaceId(),
    provider: text('provider').$type<SourceProvider>().notNull(),
    label: text('label').notNull(),
    secretCiphertext: text('secret_ciphertext').notNull(),
    secretIv: text('secret_iv').notNull(),
    secretTag: text('secret_tag').notNull(),
    secretHint: text('secret_hint').notNull(),
    revokedAt: timestamp('revoked_at', {withTimezone: true}),
    /** [84] The GitHub organisation or Azure DevOps organization whose repositories are found as applications; null: a token for linking only. */
    organization: text('organization'),
    /** [84] The Azure DevOps project whose repositories are found (GitHub has none). */
    project: text('project'),
    /** [84] How many repositories the last "Find my applications" read listed; null: not read yet. */
    discoveryReadCount: integer('discovery_read_count'),
    /** [84] The last read stopped at DISCOVERY_MAX_REPOSITORIES with more left unread: the review says so. */
    isDiscoveryCapped: boolean('is_discovery_capped').notNull().default(false),
    /** [84] How many repositories the organisation or project has in all, when the code host says; null: not known. */
    discoveryTotalCount: integer('discovery_total_count'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('source_credentials_id_workspace_unique').on(t.id, t.workspaceId),
    check('source_credentials_provider_allowed', oneOf(t.provider, SOURCE_PROVIDERS)),
  ],
);

/**
 * [150] The exact versions the linked repository's lockfile listed at its last read: direct and indirect, one row per
 * name and version. Says whether the repository already has a fix for what production runs. Replaced by each read; a
 * read that gives no lockfile leaves none, and linking another repository or unlinking it removes them.
 */
export const appRepositoryPackages = pgTable(
  'app_repository_packages',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    name: text('name').notNull(),
    version: text('version').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'app_repository_packages_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    // Also serves "an app's repository versions of a package".
    uniqueIndex('app_repository_packages_app_name_version_unique').on(t.appId, sql`lower(${t.name})`, t.version),
  ],
);

/**
 * [42] The repository an application's dependencies are read from, and what was last read of it: metadata only
 * (default branch, last push, archived) and which manifest file the dependencies came from. One per application.
 */
export const appRepositories = pgTable(
  'app_repositories',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    provider: text('provider').$type<SourceProvider>().notNull(),
    /** GitHub: the account or organization. Azure DevOps: the organization. */
    owner: text('owner').notNull(),
    /** [43] Azure DevOps only: the project the repository is in (null for GitHub). */
    project: text('project'),
    name: text('name').notNull(),
    credentialId: uuid('credential_id').notNull(),
    defaultBranch: text('default_branch'),
    lastPushAt: timestamp('last_push_at', {withTimezone: true}),
    isArchived: boolean('is_archived'),
    manifestFile: text('manifest_file'),
    syncedAt: timestamp('synced_at', {withTimezone: true}),
    syncError: text('sync_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('app_repositories_app_unique').on(t.workspaceId, t.appId),
    foreignKey({name: 'app_repositories_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'app_repositories_credential_fk', columns: [t.credentialId, t.workspaceId], foreignColumns: [sourceCredentials.id, sourceCredentials.workspaceId]}).onDelete('restrict'),
    check('app_repositories_provider_allowed', oneOf(t.provider, SOURCE_PROVIDERS)),
    check('app_repositories_error_length', sql`char_length(${t.syncError}) <= ${sql.raw(String(DELIVERY_ERROR_MAX_LENGTH))}`),
  ],
);

/**
 * Where an app runs: one row per provider service, e.g. Azure SQL Server in uksouth.
 * The columns from `endOfSupportSource` down are written by the hosting check
 * (`services/hosting-monitor.ts`); the incidents it finds are rows in `hosting_incidents`.
 */
export const appHosting = pgTable(
  'app_hosting',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    provider: text('provider').notNull(),
    service: text('service').notNull(),
    region: text('region'),
    version: text('version'),
    /** Language runtime the service runs, e.g. Node.js 22. */
    runtime: text('runtime'),
    runtimeVersion: text('runtime_version'),
    endOfSupportOn: date('end_of_support_on', {mode: 'string'}),
    /** Who set the date: a person (`manual`, never overwritten) or a check. */
    endOfSupportSource: text('end_of_support_source').$type<EndOfSupportSource>(),
    /** The version matched more than one release, so the date is the earliest among them. Only ever true for a looked-up date. */
    isVersionInexact: boolean('is_version_inexact').notNull().default(false),
    /** When the check last ran, whether or not every source answered. */
    healthCheckedAt: timestamp('health_checked_at', {withTimezone: true}),
    /** Which sources could not be read on the last check; null when all answered. */
    healthError: text('health_error'),
    /** [31] The last check every source answered: the reading shown is from then. Null until one does. */
    lastGoodCheckAt: timestamp('last_good_check_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('app_hosting_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({
      name: 'app_hosting_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    // Also serves "an app's hosting".
    unique('app_hosting_app_service_unique')
      .on(t.appId, t.provider, t.service, t.region)
      .nullsNotDistinct(),
    check('app_hosting_end_of_support_source_allowed', oneOf(t.endOfSupportSource, END_OF_SUPPORT_SOURCES)),
    check(
      'app_hosting_end_of_support_has_source',
      sql`(${t.endOfSupportOn} is null) = (${t.endOfSupportSource} is null)`,
    ),
    check(
      'app_hosting_version_inexact_only_looked_up',
      sql`not ${t.isVersionInexact} or coalesce(${t.endOfSupportSource}, '') = ${sql.raw(`'${END_OF_SUPPORT_SOURCE.endOfLifeDate}'`)}`,
    ),
  ],
);

/**
 * One provider incident or maintenance notice that reaches a hosting row, as the
 * last hosting check found it. `position` keeps the order the check put them in
 * (heaviest first). A check replaces all of a row's incidents at once.
 */
export const hostingIncidents = pgTable(
  'hosting_incidents',
  {
    id: id(),
    workspaceId: workspaceId(),
    hostingId: uuid('hosting_id').notNull(),
    title: text('title').notNull(),
    impact: text('impact').$type<IncidentImpact>().notNull(),
    scope: text('scope').$type<IncidentScope>().notNull(),
    /** The provider's own status page for the incident; null when the feed gave no usable link. */
    url: text('url'),
    startedAt: timestamp('started_at', {withTimezone: true}),
    position: integer('position').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'hosting_incidents_hosting_fk',
      columns: [t.hostingId, t.workspaceId],
      foreignColumns: [appHosting.id, appHosting.workspaceId],
    }).onDelete('cascade'),
    // Also serves "a hosting row's incidents", in order.
    unique('hosting_incidents_hosting_position_unique').on(t.hostingId, t.position),
    check('hosting_incidents_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('hosting_incidents_impact_allowed', oneOf(t.impact, INCIDENT_IMPACTS)),
    check('hosting_incidents_scope_allowed', oneOf(t.scope, INCIDENT_SCOPES)),
  ],
);

/**
 * A notice: something that changed or is due (an advisory, an end-of-support date, a provider
 * incident). One row per thing, however many apps it affects; `dedupe_key` makes a repeat check
 * update the row instead of adding another. Rows are never deleted by a check: when the source
 * stops reporting it, `resolved_upstream_at` is set and the history stays (spec §8).
 */
export const notices = pgTable(
  'notices',
  {
    id: id(),
    workspaceId: workspaceId(),
    dedupeKey: text('dedupe_key').notNull(),
    category: text('category').notNull(),
    severity: text('severity').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    /** Where it came from, as a key, plus the name shown to people (e.g. "Azure status"). */
    source: text('source').notNull(),
    sourceName: text('source_name').notNull(),
    sourceUrl: text('source_url'),
    /** The source's own id: an advisory id, or null when the source gives none. */
    externalId: text('external_id'),
    origin: text('origin').notNull(),
    publishedAt: timestamp('published_at', {withTimezone: true}),
    /** For deadline and end-of-support notices: the date it is about. */
    dueOn: date('due_on', {mode: 'string'}),
    firstSeenAt: timestamp('first_seen_at', {withTimezone: true}).notNull(),
    lastSeenAt: timestamp('last_seen_at', {withTimezone: true}).notNull(),
    resolvedUpstreamAt: timestamp('resolved_upstream_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('notices_id_workspace_unique').on(t.id, t.workspaceId),
    unique('notices_workspace_dedupe_unique').on(t.workspaceId, t.dedupeKey),
    check('notices_category_allowed', oneOf(t.category, NOTICE_CATEGORIES)),
    check('notices_severity_allowed', oneOf(t.severity, NOTICE_SEVERITIES)),
    check('notices_source_allowed', oneOf(t.source, NOTICE_SOURCES)),
    check('notices_origin_allowed', oneOf(t.origin, NOTICE_ORIGINS)),
    check('notices_title_not_blank', sql`btrim(${t.title}) <> ''`),
    index('notices_workspace_severity_idx').on(t.workspaceId, t.severity),
  ],
);

/**
 * Why a notice concerns an app: the component, version, service or region of that app it
 * matched on, the reason in words, and how sure the match is. `resolved_at` is set when the
 * app no longer has what was matched or the source stopped reporting it.
 */
export const appNoticeMatches = pgTable(
  'app_notice_matches',
  {
    id: id(),
    workspaceId: workspaceId(),
    noticeId: uuid('notice_id').notNull(),
    appId: uuid('app_id').notNull(),
    /** What on the app matched: a dependency name, or a hosting service such as "Azure App Service". */
    component: text('component').notNull(),
    version: text('version'),
    region: text('region'),
    matchReason: text('match_reason').notNull(),
    confidence: text('confidence').notNull(),
    firstSeenAt: timestamp('first_seen_at', {withTimezone: true}).notNull(),
    lastSeenAt: timestamp('last_seen_at', {withTimezone: true}).notNull(),
    resolvedAt: timestamp('resolved_at', {withTimezone: true}),
    /** Where it stands for this app ([26]); a check never changes these columns. */
    status: text('status').notNull().default(MATCH_STATUS.new),
    /** The reason for a snooze or the evidence for handled. */
    statusNote: text('status_note'),
    snoozedUntil: date('snoozed_until', {mode: 'string'}),
    statusChangedAt: timestamp('status_changed_at', {withTimezone: true}),
    assigneeId: uuid('assignee_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('app_notice_matches_id_workspace_unique').on(t.id, t.workspaceId),
    check('app_notice_matches_status_allowed', oneOf(t.status, MATCH_STATUSES)),
    check(
      'app_notice_matches_snooze_has_date',
      sql`(${t.status} = ${sql.raw(`'${MATCH_STATUS.snoozed}'`)}) = (${t.snoozedUntil} is not null)`,
    ),
    foreignKey({
      name: 'app_notice_matches_assignee_fk',
      columns: [t.assigneeId, t.workspaceId],
      foreignColumns: [people.id, people.workspaceId],
    }).onDelete('restrict'),
    unique('app_notice_matches_notice_app_component_unique').on(t.noticeId, t.appId, t.component),
    foreignKey({
      name: 'app_notice_matches_notice_fk',
      columns: [t.noticeId, t.workspaceId],
      foreignColumns: [notices.id, notices.workspaceId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'app_notice_matches_app_fk',
      columns: [t.appId, t.workspaceId],
      foreignColumns: [apps.id, apps.workspaceId],
    }).onDelete('cascade'),
    check('app_notice_matches_confidence_allowed', oneOf(t.confidence, MATCH_CONFIDENCES)),
    index('app_notice_matches_app_idx').on(t.appId),
  ],
);

/**
 * Append-only history of what people and jobs did (spec §3 P0): who, what, when, before,
 * after and the note. Hand-written triggers in drizzle/0009 refuse UPDATE, TRUNCATE and direct DELETE. No foreign keys
 * to the subjects, so history outlives what it describes; `app_id` and `notice_id` let a
 * page list an app's or a notice's activity.
 */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Assigned by the database at insert: the order things happened in, with no clock ties (history, undo, paging). */
    seq: bigint('seq', {mode: 'number'}).generatedAlwaysAsIdentity(),
    occurredAt: timestamp('occurred_at', {withTimezone: true}).notNull(),
    actor: text('actor').notNull(),
    /** The API key that acted (names are not unique); null for System and for a signed-in user. */
    actorKeyId: uuid('actor_key_id'),
    /** [37] The signed-in user who acted; null for an API key and for System. */
    actorUserId: uuid('actor_user_id').references(() => users.id),
    action: text('action').notNull(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: uuid('subject_id').notNull(),
    appId: uuid('app_id'),
    noticeId: uuid('notice_id'),
    fromValue: text('from_value'),
    toValue: text('to_value'),
    /** The snooze date the change set, so an undo can bring a snooze back. */
    snoozedUntil: date('snoozed_until', {mode: 'string'}),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    check('audit_events_action_allowed', oneOf(t.action, AUDIT_ACTIONS)),
    check('audit_events_subject_kind_allowed', oneOf(t.subjectKind, AUDIT_SUBJECTS)),
    unique('audit_events_seq_unique').on(t.seq),
    index('audit_events_workspace_seq_idx').on(t.workspaceId, t.seq),
    index('audit_events_subject_idx').on(t.subjectId, t.seq),
    index('audit_events_app_idx').on(t.appId, t.seq),
  ],
);

/** [35] People who get every deadline alert, besides each app's owner and backup. */
export const alertRecipients = pgTable(
  'alert_recipients',
  {
    workspaceId: workspaceId(),
    personId: uuid('person_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({name: 'alert_recipients_pk', columns: [t.workspaceId, t.personId]}),
    foreignKey({name: 'alert_recipients_person_fk', columns: [t.personId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('cascade'),
  ],
);

/**
 * [35] One email to one recipient for one alert checkpoint. The key (app, deadline,
 * checkpoint, recipient) is unique, so a retry or a second run never queues it twice;
 * the status says where it is, so a crash mid-send is never silently lost. The address
 * is not stored: it is read from the person when sending.
 */
export const alertDeliveries = pgTable(
  'alert_deliveries',
  {
    id: id(),
    workspaceId: workspaceId(),
    alertId: uuid('alert_id').notNull(),
    appId: uuid('app_id').notNull(),
    personId: uuid('person_id').notNull(),
    deadline: date('deadline', {mode: 'string'}).notNull(),
    offsetDays: integer('offset_days').notNull(),
    deliveryKey: text('delivery_key').notNull(),
    status: text('status').$type<DeliveryStatus>().notNull().default(DELIVERY_STATUS.pending),
    attempts: integer('attempts').notNull().default(0),
    claimedAt: timestamp('claimed_at', {withTimezone: true}),
    nextAttemptAt: timestamp('next_attempt_at', {withTimezone: true}),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', {withTimezone: true}),
    /** Which email backend took it: `sink` means recorded only, never delivered (no provider set up yet). */
    provider: text('provider').$type<EmailProvider>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('alert_deliveries_key_unique').on(t.workspaceId, t.deliveryKey),
    foreignKey({name: 'alert_deliveries_alert_fk', columns: [t.alertId], foreignColumns: [noticeAlerts.id]}).onDelete('cascade'),
    foreignKey({name: 'alert_deliveries_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'alert_deliveries_person_fk', columns: [t.personId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('cascade'),
    index('alert_deliveries_status_idx').on(t.workspaceId, t.status),
    check('alert_deliveries_status_allowed', oneOf(t.status, DELIVERY_STATUSES)),
    check('alert_deliveries_error_length', sql`char_length(${t.lastError}) <= ${sql.raw(String(DELIVERY_ERROR_MAX_LENGTH))}`),
    check('alert_deliveries_provider_allowed', oneOf(t.provider, EMAIL_PROVIDERS)),
  ],
);

/** [40] The people who get the weekly digest (they opt in through Settings › Notifications). */
export const digestRecipients = pgTable(
  'digest_recipients',
  {
    workspaceId: workspaceId(),
    personId: uuid('person_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({name: 'digest_recipients_pk', columns: [t.workspaceId, t.personId]}),
    foreignKey({name: 'digest_recipients_person_fk', columns: [t.personId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('cascade'),
  ],
);

/**
 * [40] One weekly digest to one person for one week. The key (person, week) is unique, so a retry
 * or a second run in the same week never sends it twice. The address is not stored: it is read
 * from the person when sending.
 */
export const digestDeliveries = pgTable(
  'digest_deliveries',
  {
    id: id(),
    workspaceId: workspaceId(),
    personId: uuid('person_id').notNull(),
    /** The Monday of the week the digest covers, in the workspace's digest time zone. */
    weekStart: date('week_start', {mode: 'string'}).notNull(),
    status: text('status').$type<DeliveryStatus>().notNull().default(DELIVERY_STATUS.sending),
    /** How many things the digest listed (new notices, deadlines, out-of-date sources, handled). */
    itemCount: integer('item_count').notNull().default(0),
    attempts: integer('attempts').notNull().default(1),
    claimedAt: timestamp('claimed_at', {withTimezone: true}),
    nextAttemptAt: timestamp('next_attempt_at', {withTimezone: true}),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', {withTimezone: true}),
    provider: text('provider').$type<EmailProvider>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('digest_deliveries_person_week_unique').on(t.workspaceId, t.personId, t.weekStart),
    foreignKey({name: 'digest_deliveries_person_fk', columns: [t.personId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('cascade'),
    index('digest_deliveries_week_idx').on(t.workspaceId, t.weekStart),
    check('digest_deliveries_status_allowed', oneOf(t.status, DELIVERY_STATUSES)),
    check('digest_deliveries_error_length', sql`char_length(${t.lastError}) <= ${sql.raw(String(DELIVERY_ERROR_MAX_LENGTH))}`),
    check('digest_deliveries_provider_allowed', oneOf(t.provider, EMAIL_PROVIDERS)),
    check('digest_deliveries_item_count_not_negative', sql`${t.itemCount} >= 0`),
  ],
);

/**
 * [33] An app's score each time it changed (spec §9 ScoreSnapshot), with what made it
 * change. The deductions behind it are child rows, so the rationale stays in the history
 * after a finding is handled or goes away.
 * [54] `seq` is assigned at insert under the app lock: history order, not `created_at`
 * (a waiter can begin earlier than the snapshot it compared against).
 */
export const scoreSnapshots = pgTable(
  'score_snapshots',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Assigned by the database at insert: write order under the lock, with no clock ties. */
    seq: bigint('seq', {mode: 'number'}).generatedAlwaysAsIdentity(),
    appId: uuid('app_id').notNull(),
    score: integer('score'),
    status: text('status').$type<HealthStatus>().notNull(),
    coverageChecked: integer('coverage_checked').notNull(),
    coverageTotal: integer('coverage_total').notNull(),
    scoringVersion: text('scoring_version').$type<ScoringVersion>().notNull(),
    cause: text('cause').$type<ScoreCause>().notNull(),
    computedAt: timestamp('computed_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('score_snapshots_id_workspace_unique').on(t.id, t.workspaceId),
    unique('score_snapshots_seq_unique').on(t.seq),
    foreignKey({name: 'score_snapshots_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    index('score_snapshots_app_idx').on(t.appId, t.computedAt),
    index('score_snapshots_app_seq_idx').on(t.appId, t.seq),
    check('score_snapshots_status_allowed', oneOf(t.status, HEALTH_STATUSES)),
    check('score_snapshots_version_allowed', oneOf(t.scoringVersion, SCORING_VERSIONS)),
    check('score_snapshots_cause_allowed', oneOf(t.cause, SCORE_CAUSES)),
  ],
);

/** [33] One deduction behind a snapshot's score, in the order the score lists them. */
export const scoreSnapshotDeductions = pgTable(
  'score_snapshot_deductions',
  {
    id: id(),
    workspaceId: workspaceId(),
    snapshotId: uuid('snapshot_id').notNull(),
    position: integer('position').notNull(),
    dimension: text('dimension').$type<HealthDimension>().notNull(),
    label: text('label').notNull(),
    detail: text('detail').notNull(),
    points: integer('points').notNull(),
  },
  (t) => [
    foreignKey({name: 'score_snapshot_deductions_snapshot_fk', columns: [t.snapshotId, t.workspaceId], foreignColumns: [scoreSnapshots.id, scoreSnapshots.workspaceId]}).onDelete('cascade'),
    unique('score_snapshot_deductions_position_unique').on(t.snapshotId, t.position),
    check('score_snapshot_deductions_dimension_allowed', oneOf(t.dimension, HEALTH_DIMENSIONS)),
  ],
);

/**
 * [31] What each outside source did on its last check, per workspace: when it was
 * last asked, when it last answered, and the last error. A source that has never
 * been asked has no row. Findings from a source whose last attempt failed are
 * stale: the last good reading is kept and labelled, never shown as healthy.
 */
export const sourceChecks = pgTable(
  'source_checks',
  {
    workspaceId: workspaceId(),
    /** A monitoring source id: npm_registry, osv, endoflife_date, or status_<kind>_<feed>. */
    sourceId: text('source_id').notNull(),
    lastAttemptAt: timestamp('last_attempt_at', {withTimezone: true}).notNull(),
    lastSuccessAt: timestamp('last_success_at', {withTimezone: true}),
    /** Why the last attempt failed; null when it answered. */
    lastError: text('last_error'),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({name: 'source_checks_pk', columns: [t.workspaceId, t.sourceId]}),
    check('source_checks_error_length', sql`char_length(${t.lastError}) <= ${sql.raw(String(HOSTING_CHECK_ERROR_MAX_LENGTH))}`),
  ],
);

/** Bearer API keys. Only the SHA-256 hash is stored; the key is shown once at creation. */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    keyHash: text('key_hash').notNull().unique('api_keys_key_hash_unique'),
    /** First characters of the key, so a person can tell keys apart. Not secret. */
    keyPrefix: text('key_prefix').notNull(),
    /** Null = no expiry. Existing keys keep null (full access, never expire). */
    expiresAt: timestamp('expires_at', {withTimezone: true}),
    lastUsedAt: timestamp('last_used_at', {withTimezone: true}),
    revokedAt: timestamp('revoked_at', {withTimezone: true}),
    /** [85] A deploy key reports for this one application only; null for every other key. */
    appId: uuid('app_id'),
    createdAt: createdAt(),
  },
  // Listing and revoking a workspace's keys.
  (t) => [
    index('api_keys_workspace_idx').on(t.workspaceId),
    unique('api_keys_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({name: 'api_keys_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
  ],
);

/**
 * One permission a scoped API key holds. Keys with no rows here are unrestricted
 * (CLI-created keys and the UI server's APP_REGISTER_API_KEY). Settings-created
 * keys get the applications-register scopes as rows.
 */
export const apiKeyScopes = pgTable(
  'api_key_scopes',
  {
    apiKeyId: uuid('api_key_id').notNull(),
    workspaceId: workspaceId(),
    scope: text('scope').notNull().$type<ApiKeyScope>(),
  },
  (t) => [
    primaryKey({name: 'api_key_scopes_pk', columns: [t.apiKeyId, t.scope]}),
    foreignKey({
      name: 'api_key_scopes_key_fk',
      columns: [t.apiKeyId, t.workspaceId],
      foreignColumns: [apiKeys.id, apiKeys.workspaceId],
    }).onDelete('cascade'),
    check('api_key_scopes_scope_allowed', oneOf(t.scope, API_KEY_SCOPES)),
  ],
);

/**
 * What the first request with each Idempotency-Key answered about, so a repeat
 * is answered by reading that row again. No response body is stored.
 * `resource_id` has no foreign key: it points at one of several tables, and the
 * row may be deleted later (a repeat then answers 404).
 */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    workspaceId: workspaceId(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    statusCode: integer('status_code').notNull(),
    /** Kind and id are null only while the write is still running, inside its own transaction. */
    resourceKind: text('resource_kind').$type<ResourceKind>(),
    resourceId: uuid('resource_id'),
    /** What a dependency import did; null for every other kind. */
    countAdded: integer('count_added'),
    countUpdated: integer('count_updated'),
    countUnchanged: integer('count_unchanged'),
    countRemoved: integer('count_removed'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({name: 'idempotency_keys_pk', columns: [t.workspaceId, t.key]}),
    check('idempotency_keys_resource_kind_allowed', oneOf(t.resourceKind, RESOURCE_KINDS)),
    check('idempotency_keys_resource_kind_with_id', sql`(${t.resourceKind} is null) = (${t.resourceId} is null)`),
    check(
      'idempotency_keys_counts_only_for_import',
      sql`num_nonnulls(${t.countAdded}, ${t.countUpdated}, ${t.countUnchanged}, ${t.countRemoved}) = case when ${t.resourceKind} in (${sql.raw(COUNTED_RESOURCE_KINDS.map((kind) => `'${kind}'`).join(', '))}) then 4 else 0 end`,
    ),
    // Expiry sweep: keys older than the TTL.
    index('idempotency_keys_created_idx').on(t.createdAt),
  ],
);

/**
 * [91] One run of the free public stack check, in no workspace: nobody signed in ran it. Its share token is random and
 * only its hash is kept. It holds the packages and what the public sources said, never who asked; it is deleted
 * STACK_CHECK_RESULT_DAYS after it ran (with its packages and findings).
 */
export const stackChecks = pgTable(
  'stack_checks',
  {
    id: id(),
    tokenHash: text('token_hash').notNull().unique('stack_checks_token_hash_unique'),
    /** The package.json `name`, or the repository's name; null when it has neither. */
    projectName: text('project_name'),
    /** The Node.js version `engines.node` asks for; null when it names none. */
    nodeVersion: text('node_version'),
    checkedAt: timestamp('checked_at', {withTimezone: true}).notNull(),
    expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
  },
  (t) => [
    check('stack_checks_project_name_length', sql`char_length(${t.projectName}) <= ${sql.raw(String(STACK_CHECK_PROJECT_NAME_MAX_LENGTH))}`),
    index('stack_checks_expires_idx').on(t.expiresAt),
  ],
);

/** [91] A package a stack check looked up, in the file's order. `isOnNpm`: the public npm registry knew it. */
export const stackCheckPackages = pgTable(
  'stack_check_packages',
  {
    id: id(),
    checkId: uuid('check_id')
      .notNull()
      .references(() => stackChecks.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    version: text('version').notNull(),
    isDev: boolean('is_dev').notNull(),
    isOnNpm: boolean('is_on_npm').notNull(),
    /** OSV.dev was asked about this exact version; false for a range (`0.18.x`, `*`) or tag, which nothing is matched to. */
    isVersionChecked: boolean('is_version_checked').notNull().default(false),
    /** OSV.dev knows only low-severity advisories for this version: not counted as findings, but never shown as clean. */
    hasLowAdvisories: boolean('has_low_advisories').notNull().default(false),
  },
  (t) => [unique('stack_check_packages_position_unique').on(t.checkId, t.position)],
);

/** [91] Something to fix that a stack check found, with the public page it comes from. Worst first by `position`. */
export const stackCheckFindings = pgTable(
  'stack_check_findings',
  {
    id: id(),
    checkId: uuid('check_id')
      .notNull()
      .references(() => stackChecks.id, {onDelete: 'cascade'}),
    position: integer('position').notNull(),
    kind: text('kind').$type<StackCheckFinding>().notNull(),
    /** The package (or `engines.node`) and its version. */
    subject: text('subject').notNull(),
    version: text('version').notNull(),
    /** What people call it ("Angular", "Node.js"); null for a plain package. */
    label: text('label'),
    severity: text('severity').$type<AdvisorySeverity>(),
    advisoryId: text('advisory_id'),
    summary: text('summary'),
    endOfSupportOn: date('end_of_support_on', {mode: 'string'}),
    latestVersion: text('latest_version'),
    sourceUrl: text('source_url').notNull(),
  },
  (t) => [
    unique('stack_check_findings_position_unique').on(t.checkId, t.position),
    check('stack_check_findings_kind_allowed', oneOf(t.kind, STACK_CHECK_FINDINGS)),
    check('stack_check_findings_severity_allowed', oneOf(t.severity, ADVISORY_SEVERITIES)),
  ],
);

/**
 * [91] The stack check's rate limit: checks per visitor per day (UTC). A visitor is only a salted hash of their
 * address (the salt is the day's row in `stack_check_salts`); rows of earlier days are deleted with their salt.
 */
export const stackCheckRateLimits = pgTable(
  'stack_check_rate_limits',
  {
    day: date('day', {mode: 'string'}).notNull(),
    /** HMAC-SHA-256 of the address with the day's salt, or STACK_CHECK_ALL_VISITORS for everyone's total. */
    visitor: text('visitor').notNull(),
    checks: integer('checks').notNull().default(0),
  },
  (t) => [primaryKey({name: 'stack_check_rate_limits_pk', columns: [t.day, t.visitor]})],
);

/** [91] One random salt per day for the rate limit's address hashes; deleted the next day, so hashes cannot be linked across days. */
export const stackCheckSalts = pgTable('stack_check_salts', {
  day: date('day', {mode: 'string'}).primaryKey(),
  salt: text('salt').notNull(),
});

/**
 * [85] A deploy report a CI pipeline posted for an application: one row per build, so the same build sent twice is
 * recorded once and changes nothing the second time. The packages it listed are applied to `app_dependencies`, and
 * what changed is in `change_log_entries`.
 */
export const deployReports = pgTable(
  'deploy_reports',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    buildId: text('build_id').notNull(),
    environment: text('environment').notNull(),
    /** Which pipeline of the application sent it (several can deploy one app); `main` unless said. */
    component: text('component').notNull().default(DEPLOY_COMPONENT_DEFAULT),
    commitSha: text('commit_sha').notNull(),
    /** [150] The branch the build came from, when the report names one (older reports do not). */
    branch: text('branch'),
    packageCount: integer('package_count').notNull(),
    receivedAt: timestamp('received_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('deploy_reports_id_workspace_unique').on(t.id, t.workspaceId),
    // One run deploys stage after stage under one build id: one report per app, build and environment.
    unique('deploy_reports_app_build_environment_unique').on(t.workspaceId, t.appId, t.buildId, t.environment),
    foreignKey({name: 'deploy_reports_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
  ],
);

/**
 * [85] The change log: facts a source recorded about an application, applied for you (nothing to decide). Each says
 * what changed (`kind`, `subject`), from what to what, which source said so and when, and the build when a deploy did.
 * Append-only by use: no service updates or deletes a row.
 */
export const changeLogEntries = pgTable(
  'change_log_entries',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id').notNull(),
    source: text('source').$type<SyncSource>().notNull(),
    kind: text('kind').$type<ChangeKind>().notNull(),
    /** What changed: a package name, or the component of a resolved notice. */
    subject: text('subject').notNull(),
    ecosystem: text('ecosystem').$type<PackageEcosystem>(),
    fromValue: text('from_value'),
    toValue: text('to_value'),
    /** The build that brought it, when a deploy did; `deploy_report_id` names its report. */
    buildId: text('build_id'),
    deployReportId: uuid('deploy_report_id'),
    /** For a resolved notice: which one. */
    noticeId: uuid('notice_id'),
    occurredAt: timestamp('occurred_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'change_log_entries_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'change_log_entries_report_fk', columns: [t.deployReportId, t.workspaceId], foreignColumns: [deployReports.id, deployReports.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'change_log_entries_notice_fk', columns: [t.noticeId, t.workspaceId], foreignColumns: [notices.id, notices.workspaceId]}).onDelete('cascade'),
    check('change_log_entries_source_allowed', oneOf(t.source, SYNC_SOURCES)),
    check('change_log_entries_kind_allowed', oneOf(t.kind, CHANGE_KINDS)),
    check('change_log_entries_ecosystem_allowed', oneOf(t.ecosystem, PACKAGE_ECOSYSTEMS)),
    index('change_log_entries_workspace_time_idx').on(t.workspaceId, t.occurredAt),
  ],
);

/**
 * [85] A judgement a source will not make for you, such as a new third-party service: open until a person accepts or
 * ignores it, with who decided and when. One per application, kind and subject, ever: an ignored one is not proposed
 * again. `subject_key` is the stable key (a vendor's), `subject_name` and `subject_detail` what is shown, and `evidence`
 * what the source saw (a package name).
 * [87] A new SaaS app is about no application yet: its `app_id` is null until it is accepted (then the app it became),
 * and it is one per kind and subject in the workspace, ever.
 */
export const proposals = pgTable(
  'proposals',
  {
    id: id(),
    workspaceId: workspaceId(),
    appId: uuid('app_id'),
    source: text('source').$type<SyncSource>().notNull(),
    kind: text('kind').$type<ProposalKind>().notNull(),
    subjectKey: text('subject_key').notNull(),
    subjectName: text('subject_name').notNull(),
    subjectDetail: text('subject_detail'),
    evidence: text('evidence').notNull(),
    buildId: text('build_id'),
    status: text('status').$type<ProposalStatus>().notNull().default(PROPOSAL_STATUS.open),
    decidedBy: text('decided_by'),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id),
    decidedByKeyId: uuid('decided_by_key_id'),
    decidedAt: timestamp('decided_at', {withTimezone: true}),
    proposedAt: timestamp('proposed_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('proposals_app_subject_unique').on(t.workspaceId, t.appId, t.kind, t.subjectKey),
    uniqueIndex('proposals_workspace_subject_unique').on(t.workspaceId, t.kind, t.subjectKey).where(sql`${t.appId} is null`),
    foreignKey({name: 'proposals_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    check('proposals_source_allowed', oneOf(t.source, SYNC_SOURCES)),
    check('proposals_kind_allowed', oneOf(t.kind, PROPOSAL_KINDS)),
    check('proposals_status_allowed', oneOf(t.status, PROPOSAL_STATUSES)),
    check('proposals_decided_shape', sql`(${t.status} = ${sql.raw(`'${PROPOSAL_STATUS.open}'`)}) = (${t.decidedAt} is null)`),
    index('proposals_workspace_status_idx').on(t.workspaceId, t.status),
  ],
);

/**
 * [86] The workspace's Azure connection: a service principal (tenant id, client id) whose client secret is stored only
 * encrypted (AES-256-GCM under CREDENTIALS_KEY, like a code-host token), with its last four characters. It should hold
 * the Reader role only. The last read's outcome is kept here: when it was tried, when it last answered, and why not.
 */
export const azureConnections = pgTable(
  'azure_connections',
  {
    id: id(),
    workspaceId: workspaceId().unique('azure_connections_workspace_unique'),
    tenantId: text('tenant_id').notNull(),
    clientId: text('client_id').notNull(),
    secretCiphertext: text('secret_ciphertext').notNull(),
    secretIv: text('secret_iv').notNull(),
    secretTag: text('secret_tag').notNull(),
    secretHint: text('secret_hint').notNull(),
    lastAttemptAt: timestamp('last_attempt_at', {withTimezone: true}),
    lastSuccessAt: timestamp('last_success_at', {withTimezone: true}),
    lastError: text('last_error'),
    /** How many subscriptions the last good read could see. */
    subscriptionCount: integer('subscription_count'),
    /** How many rows the last good read skipped because their values were not ones Azure could have. */
    skippedCount: integer('skipped_count'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('azure_connections_error_length', sql`char_length(${t.lastError}) <= ${sql.raw(String(DELIVERY_ERROR_MAX_LENGTH))}`)],
);

/**
 * [86] An Azure resource Resource Graph listed (App Service, Function App, Container App or database) and what was last
 * read of it: where it is, its runtime and environment. Linked to an app by its `app-register` tag or by a person
 * accepting a proposal; only a linked resource's runtime changes become facts. Never deleted by a read: a resource that
 * stops being listed keeps its `last_seen_at`.
 */
export const azureResources = pgTable(
  'azure_resources',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** The Azure resource id, in lower case (Azure ids are not case-sensitive). */
    resourceId: text('resource_id').notNull(),
    kind: text('kind').$type<AzureResourceKind>().notNull(),
    name: text('name').notNull(),
    resourceGroup: text('resource_group').notNull(),
    subscriptionId: text('subscription_id').notNull(),
    subscriptionName: text('subscription_name'),
    location: text('location'),
    runtime: text('runtime'),
    environment: text('environment'),
    appId: uuid('app_id'),
    linkedBy: text('linked_by').$type<AzureLink>(),
    firstSeenAt: timestamp('first_seen_at', {withTimezone: true}).notNull(),
    lastSeenAt: timestamp('last_seen_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('azure_resources_resource_unique').on(t.workspaceId, t.resourceId),
    foreignKey({name: 'azure_resources_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    check('azure_resources_kind_allowed', oneOf(t.kind, AZURE_RESOURCE_KINDS)),
    check('azure_resources_environment_allowed', oneOf(t.environment, APP_ENVIRONMENTS)),
    check('azure_resources_linked_by_allowed', oneOf(t.linkedBy, AZURE_LINKS)),
    check('azure_resources_link_shape', sql`(${t.appId} is null) = (${t.linkedBy} is null)`),
  ],
);

/**
 * [87] The workspace's Microsoft Entra ID connection: an app registration's tenant and client ids, and its client secret
 * encrypted like a source token (never logged or answered; only its last four characters are shown). One per workspace;
 * disconnecting wipes the secret. It also keeps the last read's outcome, so a failure shows as stale, never as "nothing
 * found": `last_success_at` is the last read that answered, `last_error` why the latest one failed, and
 * `sign_ins_counted_at` / `sign_ins_error` the same for the sign-in counts (which need a licence and their own permission).
 */
export const entraConnections = pgTable(
  'entra_connections',
  {
    id: id(),
    workspaceId: workspaceId(),
    tenantId: text('tenant_id').notNull(),
    clientId: text('client_id').notNull(),
    secretCiphertext: text('secret_ciphertext').notNull(),
    secretIv: text('secret_iv').notNull(),
    secretTag: text('secret_tag').notNull(),
    secretHint: text('secret_hint').notNull(),
    lastAttemptAt: timestamp('last_attempt_at', {withTimezone: true}),
    lastSuccessAt: timestamp('last_success_at', {withTimezone: true}),
    lastError: text('last_error'),
    signInsCountedAt: timestamp('sign_ins_counted_at', {withTimezone: true}),
    signInsError: text('sign_ins_error'),
    disconnectedAt: timestamp('disconnected_at', {withTimezone: true}),
    /** When the credentials were last set; cleared by the first good read with them (until then, not checked). */
    credentialsChangedAt: timestamp('credentials_changed_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('entra_connections_workspace_unique').on(t.workspaceId)],
);

/**
 * [87] A SaaS app Microsoft Entra ID lists for the workspace (an enterprise application, by its application id), and the
 * register app it is, once a person accepted it or it matched one by name. Counts only (AC4): how many people signed in
 * to it in the last 30 days, never who; null until counted.
 */
export const entraApps = pgTable(
  'entra_apps',
  {
    id: id(),
    workspaceId: workspaceId(),
    entraAppId: text('entra_app_id').notNull(),
    name: text('name').notNull(),
    appId: uuid('app_id'),
    signedInPeople: integer('signed_in_people'),
    countedAt: timestamp('counted_at', {withTimezone: true}),
    firstSeenAt: timestamp('first_seen_at', {withTimezone: true}).notNull(),
    lastSeenAt: timestamp('last_seen_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('entra_apps_workspace_entra_app_unique').on(t.workspaceId, t.entraAppId),
    foreignKey({name: 'entra_apps_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    check('entra_apps_signed_in_people_not_negative', sql`${t.signedInPeople} >= 0`),
  ],
);

/**
 * [84] A repository a connected GitHub organisation or Azure DevOps project lists, found as a candidate application (an
 * open `repository_app` proposal with the same `subject_key`), and the register app it became once added. Only what the
 * review shows is kept: the name and description (checked and cut), whether it is archived or a fork, why it starts
 * unticked, how many packages its manifest declares, and the person whose email matched its latest commit or push (never
 * the email itself). `read_error` says why its packages or owner could not be read, so that never reads as "none".
 */
export const discoveredRepositories = pgTable(
  'discovered_repositories',
  {
    id: id(),
    workspaceId: workspaceId(),
    credentialId: uuid('credential_id').notNull(),
    provider: text('provider').$type<SourceProvider>().notNull(),
    subjectKey: text('subject_key').notNull(),
    owner: text('owner').notNull(),
    project: text('project'),
    name: text('name').notNull(),
    description: text('description'),
    isArchived: boolean('is_archived').notNull(),
    isFork: boolean('is_fork').notNull(),
    leftOutReason: text('left_out_reason').$type<LeftOutReason>(),
    packageCount: integer('package_count'),
    readError: text('read_error'),
    guessedOwnerId: uuid('guessed_owner_id'),
    appId: uuid('app_id'),
    firstSeenAt: timestamp('first_seen_at', {withTimezone: true}).notNull(),
    lastSeenAt: timestamp('last_seen_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('discovered_repositories_subject_unique').on(t.workspaceId, t.subjectKey),
    foreignKey({name: 'discovered_repositories_credential_fk', columns: [t.credentialId, t.workspaceId], foreignColumns: [sourceCredentials.id, sourceCredentials.workspaceId]}).onDelete('restrict'),
    foreignKey({name: 'discovered_repositories_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    check('discovered_repositories_provider_allowed', oneOf(t.provider, SOURCE_PROVIDERS)),
    check('discovered_repositories_left_out_allowed', oneOf(t.leftOutReason, LEFT_OUT_REASONS)),
    check('discovered_repositories_package_count_not_negative', sql`${t.packageCount} >= 0`),
  ],
);

/**
 * [93] A legal entity the workspace keeps CIMA readiness records for, with its regulatory profile (spec F01, C1). Every
 * CIMA record belongs to a workspace and one of these, and only a workspace Admin or someone with a role on it
 * (legal_entity_roles) sees it. A value nobody has recorded yet is null and shows as a gap. Archived, never deleted.
 */
export const legalEntities = pgTable(
  'legal_entities',
  {
    id: id(),
    workspaceId: workspaceId(),
    legalName: text('legal_name').notNull(),
    licenceType: text('licence_type').$type<LicenceType>().notNull(),
    regulatedStatus: text('regulated_status').$type<RegulatedStatus>(),
    /** C9: the IANA time zone its dates and deadlines are worked out in. */
    timeZone: text('time_zone').notNull().default(DEFAULT_ENTITY_TIME_ZONE),
    riskProfile: text('risk_profile').$type<EntityRiskProfile>(),
    governingBody: text('governing_body'),
    archivedAt: timestamp('archived_at', {withTimezone: true}),
    /** [107] Made by the demo data: "Remove demo data" removes only these. An entity someone added is real (false). */
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('legal_entities_id_workspace_unique').on(t.id, t.workspaceId),
    check('legal_entities_legal_name_not_blank', sql`btrim(${t.legalName}) <> ''`),
    check('legal_entities_licence_type_allowed', oneOf(t.licenceType, LICENCE_TYPES)),
    check('legal_entities_regulated_status_allowed', oneOf(t.regulatedStatus, REGULATED_STATUSES)),
    check('legal_entities_risk_profile_allowed', oneOf(t.riskProfile, ENTITY_RISK_PROFILES)),
    index('legal_entities_workspace_idx').on(t.workspaceId),
  ],
);

/** [93] The people (from People) a legal entity names as its reporting contacts: one row each. */
export const legalEntityContacts = pgTable(
  'legal_entity_contacts',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    personId: uuid('person_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'legal_entity_contacts_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    // Removing demo data deletes its people (D14); a contact is only a link to one.
    foreignKey({name: 'legal_entity_contacts_person_fk', columns: [t.personId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('cascade'),
    unique('legal_entity_contacts_entity_person_unique').on(t.entityId, t.personId),
  ],
);

/**
 * [93] A signed-in person's role on one legal entity (C2). Nobody but a workspace Admin sees an entity's CIMA data
 * without one, and a role grants nothing once its holder is no longer a member of the workspace. At most one active role
 * per person and entity. Removed, never deleted: the row stays as history.
 */
export const legalEntityRoles = pgTable(
  'legal_entity_roles',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, {onDelete: 'cascade'}),
    role: text('role').$type<EntityRole>().notNull(),
    createdAt: createdAt(),
    removedAt: timestamp('removed_at', {withTimezone: true}),
  },
  (t) => [
    foreignKey({name: 'legal_entity_roles_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('legal_entity_roles_role_allowed', oneOf(t.role, ENTITY_ROLES)),
    uniqueIndex('legal_entity_roles_one_active_per_user').on(t.entityId, t.userId).where(sql`${t.removedAt} is null`),
    index('legal_entity_roles_user_idx').on(t.workspaceId, t.userId),
  ],
);

/**
 * [97] An outside party a legal entity depends on (spec F03): one record per provider and entity, whatever apps and
 * arrangements it covers. An affiliate is a provider in the same group. [98] contracts and [99] risks point at it by
 * (id, entity_id, workspace_id), so a record can never name another entity's provider. Kept, never deleted.
 */
export const cimaProviders = pgTable(
  'cima_providers',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    legalName: text('legal_name').notNull(),
    services: text('services'),
    isAffiliate: boolean('is_affiliate').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_providers_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_providers_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('cima_providers_legal_name_not_blank', sql`btrim(${t.legalName}) <> ''`),
    uniqueIndex('cima_providers_entity_name_unique').on(t.entityId, sql`lower(${t.legalName})`),
  ],
);

/** [97] An application from the register that relies on a provider, linked by a person (AC4): one row per provider and app. */
export const cimaProviderApps = pgTable(
  'cima_provider_apps',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    providerId: uuid('provider_id').notNull(),
    appId: uuid('app_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_provider_apps_provider_fk', columns: [t.providerId, t.entityId, t.workspaceId], foreignColumns: [cimaProviders.id, cimaProviders.entityId, cimaProviders.workspaceId]}).onDelete('cascade'),
    // Removing demo data deletes its apps (D14); a link is only a link to one.
    foreignKey({name: 'cima_provider_apps_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    unique('cima_provider_apps_provider_app_unique').on(t.providerId, t.appId),
    index('cima_provider_apps_app_idx').on(t.appId),
  ],
);

/**
 * [97] One outsourcing arrangement with a provider (spec F03): what is outsourced, the materiality decision with its
 * rationale (null is unknown, never not material), criticality, accountable owner (from People), dates, due diligence,
 * exit and recovery. Terminating it keeps the row and its history, and asks for exit and data-return evidence.
 */
export const cimaArrangements = pgTable(
  'cima_arrangements',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    providerId: uuid('provider_id').notNull(),
    service: text('service').notNull(),
    isNonIt: boolean('is_non_it').notNull().default(false),
    /** Null: unknown. */
    hasCyberExposure: boolean('has_cyber_exposure'),
    materiality: text('materiality').$type<Materiality>(),
    materialityRationale: text('materiality_rationale'),
    criticality: text('criticality').$type<ArrangementCriticality>(),
    ownerId: uuid('owner_id'),
    subcontractors: text('subcontractors'),
    startOn: date('start_on', {mode: 'string'}),
    endOn: date('end_on', {mode: 'string'}),
    status: text('status').$type<ArrangementStatus>().notNull().default(ARRANGEMENT_STATUS.active),
    dueDiligenceStatus: text('due_diligence_status').$type<DueDiligenceStatus>(),
    dueDiligenceOn: date('due_diligence_on', {mode: 'string'}),
    nextReviewOn: date('next_review_on', {mode: 'string'}),
    exitPlan: text('exit_plan'),
    recoveryCommitments: text('recovery_commitments'),
    /** Where the contract is kept, until [98] records contracts. */
    contractUrl: text('contract_url'),
    terminatedOn: date('terminated_on', {mode: 'string'}),
    exitEvidence: text('exit_evidence'),
    dataReturnEvidence: text('data_return_evidence'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // [98] and [99] pin to an arrangement of one entity, as the locations do.
    unique('cima_arrangements_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_arrangements_provider_fk', columns: [t.providerId, t.entityId, t.workspaceId], foreignColumns: [cimaProviders.id, cimaProviders.entityId, cimaProviders.workspaceId]}).onDelete('cascade'),
    // Removing a person (demo data) leaves the arrangement with no owner, shown as a gap. The migration's SQL nulls
    // owner_id only (ON DELETE SET NULL ("owner_id")), never workspace_id; Drizzle cannot express the column list.
    foreignKey({name: 'cima_arrangements_owner_fk', columns: [t.ownerId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('set null'),
    check('cima_arrangements_service_not_blank', sql`btrim(${t.service}) <> ''`),
    check('cima_arrangements_materiality_allowed', oneOf(t.materiality, MATERIALITIES)),
    check('cima_arrangements_criticality_allowed', oneOf(t.criticality, ARRANGEMENT_CRITICALITIES)),
    check('cima_arrangements_status_allowed', oneOf(t.status, ARRANGEMENT_STATUSES)),
    check('cima_arrangements_due_diligence_allowed', oneOf(t.dueDiligenceStatus, DUE_DILIGENCE_STATUSES)),
    check('cima_arrangements_end_after_start', sql`${t.endOn} >= ${t.startOn}`),
    check('cima_arrangements_terminated_has_date', sql`(${t.status} = ${sql.raw(`'${ARRANGEMENT_STATUS.terminated}'`)}) = (${t.terminatedOn} is not null)`),
    index('cima_arrangements_entity_idx').on(t.entityId),
    index('cima_arrangements_provider_idx').on(t.providerId),
    index('cima_arrangements_owner_idx').on(t.ownerId),
  ],
);

/** [97] A country an arrangement names (ISO 3166-1 alpha-2): where the service runs from, or where its data is held. */
export const cimaArrangementLocations = pgTable(
  'cima_arrangement_locations',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    arrangementId: uuid('arrangement_id').notNull(),
    kind: text('kind').$type<LocationKind>().notNull(),
    countryCode: text('country_code').notNull(),
  },
  (t) => [
    foreignKey({name: 'cima_arrangement_locations_arrangement_fk', columns: [t.arrangementId, t.entityId, t.workspaceId], foreignColumns: [cimaArrangements.id, cimaArrangements.entityId, cimaArrangements.workspaceId]}).onDelete('cascade'),
    check('cima_arrangement_locations_kind_allowed', oneOf(t.kind, LOCATION_KINDS)),
    check('cima_arrangement_locations_country_code', sql`${t.countryCode} ~ '^[A-Z]{2}$'`),
    unique('cima_arrangement_locations_unique').on(t.arrangementId, t.kind, t.countryCode),
  ],
);

/**
 * [98] A contract agreement with a provider (spec F04): its title and accountable owner (from People); its terms are
 * kept as versions. [95] evidence and [102] the calendar pin to it by (id, entity_id, workspace_id). Kept, never deleted.
 */
export const cimaAgreements = pgTable(
  'cima_agreements',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    providerId: uuid('provider_id').notNull(),
    title: text('title').notNull(),
    ownerId: uuid('owner_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_agreements_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_agreements_provider_fk', columns: [t.providerId, t.entityId, t.workspaceId], foreignColumns: [cimaProviders.id, cimaProviders.entityId, cimaProviders.workspaceId]}).onDelete('cascade'),
    // Removing a person leaves the agreement with no owner, a gap. The migration nulls owner_id only, as [97] does.
    foreignKey({name: 'cima_agreements_owner_fk', columns: [t.ownerId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('set null'),
    check('cima_agreements_title_not_blank', sql`btrim(${t.title}) <> ''`),
    index('cima_agreements_entity_idx').on(t.entityId),
    index('cima_agreements_provider_idx').on(t.providerId),
    index('cima_agreements_owner_idx').on(t.ownerId),
  ],
);

/**
 * [98] One version of an agreement's terms, numbered by `seq` as app contract versions are ([34]): a new version never
 * overwrites an earlier one or its clause review. The notice deadline is worked out from the end date and the notice
 * period (contract-dates.ts), never stored.
 */
export const cimaAgreementVersions = pgTable(
  'cima_agreement_versions',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    agreementId: uuid('agreement_id').notNull(),
    /** Assigned at insert: the order versions were written in, even when two saves overlap. */
    seq: bigint('seq', {mode: 'number'}).generatedAlwaysAsIdentity(),
    reference: text('reference'),
    startsOn: date('starts_on', {mode: 'string'}),
    /** When the agreement expires or renews. */
    endsOn: date('ends_on', {mode: 'string'}),
    renewalType: text('renewal_type').$type<RenewalType>(),
    noticePeriodDays: integer('notice_period_days'),
    /** ISO 4217. */
    currency: text('currency'),
    annualCostCents: bigint('annual_cost_cents', {mode: 'number'}),
    createdBy: text('created_by').notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_agreement_versions_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_agreement_versions_agreement_fk', columns: [t.agreementId, t.entityId, t.workspaceId], foreignColumns: [cimaAgreements.id, cimaAgreements.entityId, cimaAgreements.workspaceId]}).onDelete('cascade'),
    check('cima_agreement_versions_renewal_type_allowed', oneOf(t.renewalType, RENEWAL_TYPES)),
    check('cima_agreement_versions_notice_period_range', sql`${t.noticePeriodDays} between 0 and ${sql.raw(String(CONTRACT_NOTICE_PERIOD_MAX_DAYS))}`),
    check('cima_agreement_versions_currency_code', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('cima_agreement_versions_cost_not_negative', sql`${t.annualCostCents} >= 0`),
    check('cima_agreement_versions_end_after_start', sql`${t.endsOn} >= ${t.startsOn}`),
    index('cima_agreement_versions_agreement_idx').on(t.agreementId, t.seq),
  ],
);

/** [98] An outsourcing arrangement ([97]) an agreement covers: what it is for, and so which service. One row per pair. */
export const cimaAgreementArrangements = pgTable(
  'cima_agreement_arrangements',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    agreementId: uuid('agreement_id').notNull(),
    arrangementId: uuid('arrangement_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_agreement_arrangements_agreement_fk', columns: [t.agreementId, t.entityId, t.workspaceId], foreignColumns: [cimaAgreements.id, cimaAgreements.entityId, cimaAgreements.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_agreement_arrangements_arrangement_fk', columns: [t.arrangementId, t.entityId, t.workspaceId], foreignColumns: [cimaArrangements.id, cimaArrangements.entityId, cimaArrangements.workspaceId]}).onDelete('cascade'),
    unique('cima_agreement_arrangements_unique').on(t.agreementId, t.arrangementId),
    index('cima_agreement_arrangements_arrangement_idx').on(t.arrangementId),
  ],
);

/**
 * [98] One clause of a version's checklist (F04): present, missing, not applicable or pending, with its page, evidence and
 * who read it. An AI extraction, or anything recorded without a signed-in person, is unverified until a person approves it.
 * Copied names read "Removed person" once that person's data is removed; the user ids stay.
 */
export const cimaAgreementClauses = pgTable(
  'cima_agreement_clauses',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    versionId: uuid('version_id').notNull(),
    clause: text('clause').$type<ContractClause>().notNull(),
    status: text('status').$type<ClauseStatus>().notNull().default(CLAUSE_STATUS.pending),
    pageReference: text('page_reference'),
    evidence: text('evidence'),
    source: text('source').$type<ClauseSource>(),
    recordedBy: text('recorded_by'),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    recordedAt: timestamp('recorded_at', {withTimezone: true}),
    approvedBy: text('approved_by'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedAt: timestamp('approved_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_agreement_clauses_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_agreement_clauses_version_fk', columns: [t.versionId, t.entityId, t.workspaceId], foreignColumns: [cimaAgreementVersions.id, cimaAgreementVersions.entityId, cimaAgreementVersions.workspaceId]}).onDelete('cascade'),
    unique('cima_agreement_clauses_version_clause_unique').on(t.versionId, t.clause),
    check('cima_agreement_clauses_clause_allowed', oneOf(t.clause, CONTRACT_CLAUSES)),
    check('cima_agreement_clauses_status_allowed', oneOf(t.status, CLAUSE_STATUSES)),
    check('cima_agreement_clauses_source_allowed', oneOf(t.source, CLAUSE_SOURCES)),
  ],
);

/** [98] Something a contract obliges someone to do, with an owner (from People) and a due date (F04). Met is one way. */
export const cimaAgreementObligations = pgTable(
  'cima_agreement_obligations',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    agreementId: uuid('agreement_id').notNull(),
    description: text('description').notNull(),
    ownerId: uuid('owner_id'),
    dueOn: date('due_on', {mode: 'string'}).notNull(),
    status: text('status').$type<ObligationStatus>().notNull().default(OBLIGATION_STATUS.open),
    metOn: date('met_on', {mode: 'string'}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_agreement_obligations_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_agreement_obligations_agreement_fk', columns: [t.agreementId, t.entityId, t.workspaceId], foreignColumns: [cimaAgreements.id, cimaAgreements.entityId, cimaAgreements.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_agreement_obligations_owner_fk', columns: [t.ownerId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('set null'),
    check('cima_agreement_obligations_description_not_blank', sql`btrim(${t.description}) <> ''`),
    check('cima_agreement_obligations_status_allowed', oneOf(t.status, OBLIGATION_STATUSES)),
    check('cima_agreement_obligations_met_has_date', sql`(${t.status} = ${sql.raw(`'${OBLIGATION_STATUS.met}'`)}) = (${t.metOn} is not null)`),
    index('cima_agreement_obligations_agreement_idx').on(t.agreementId),
    index('cima_agreement_obligations_owner_idx').on(t.ownerId),
  ],
);

/**
 * [98] How many days before an agreement's notice deadline its reminders fall, per legal entity (AC4). No rows: the
 * notice alerts' default (NOTICE_ALERT_OFFSET_DAYS, 90/60/30). [102] sends them; one row per offset.
 */
export const cimaContractReminderOffsets = pgTable(
  'cima_contract_reminder_offsets',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    offsetDays: integer('offset_days').notNull(),
  },
  (t) => [
    foreignKey({name: 'cima_contract_reminder_offsets_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('cima_contract_reminder_offsets_unique').on(t.entityId, t.offsetDays),
    check('cima_contract_reminder_offsets_range', sql`${t.offsetDays} between 1 and ${sql.raw(String(CONTRACT_REMINDER_MAX_DAYS))}`),
  ],
);

/**
 * [96] An application of the register linked to one legal entity as its asset (spec F02), with the CIMA facts the
 * entity records about it. The application itself (owner, criticality, environments, hosting, dependencies) stays in
 * the register and is edited there. A null fact is a gap. Removed, never deleted, and kept when the application is
 * archived, so what a report said stays traceable.
 */
export const entityAssets = pgTable(
  'entity_assets',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    appId: uuid('app_id').notNull(),
    businessFunction: text('business_function'),
    lifecycle: text('lifecycle').$type<AssetLifecycle>(),
    dataClassification: text('data_classification').$type<DataClassification>(),
    /** Recovery time and point objectives, in hours. */
    rtoHours: integer('rto_hours'),
    rpoHours: integer('rpo_hours'),
    lastReviewedOn: date('last_reviewed_on', {mode: 'string'}),
    /** Where the item is also listed outside App Register: the system, its id there and a link. */
    inventorySystem: text('inventory_system'),
    inventoryRef: text('inventory_ref'),
    inventoryUrl: text('inventory_url'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    removedAt: timestamp('removed_at', {withTimezone: true}),
  },
  (t) => [
    unique('entity_assets_id_workspace_unique').on(t.id, t.workspaceId),
    // [95] So evidence can link to an asset of its own entity only.
    unique('entity_assets_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'entity_assets_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'entity_assets_app_fk', columns: [t.appId, t.workspaceId], foreignColumns: [apps.id, apps.workspaceId]}).onDelete('cascade'),
    check('entity_assets_lifecycle_allowed', oneOf(t.lifecycle, ASSET_LIFECYCLES)),
    check('entity_assets_data_classification_allowed', oneOf(t.dataClassification, DATA_CLASSIFICATIONS)),
    check('entity_assets_rto_range', sql`${t.rtoHours} between 0 and ${sql.raw(String(RECOVERY_HOURS_MAX))}`),
    check('entity_assets_rpo_range', sql`${t.rpoHours} between 0 and ${sql.raw(String(RECOVERY_HOURS_MAX))}`),
    uniqueIndex('entity_assets_one_active_per_app').on(t.entityId, t.appId).where(sql`${t.removedAt} is null`),
    index('entity_assets_app_idx').on(t.workspaceId, t.appId),
  ],
);

/** [96] A link to evidence about one entity asset (a recovery test, a review record): kept as a link, never a file. */
export const entityAssetEvidence = pgTable(
  'entity_asset_evidence',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    url: text('url').notNull(),
    label: text('label').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'entity_asset_evidence_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'entity_asset_evidence_asset_fk', columns: [t.assetId, t.workspaceId], foreignColumns: [entityAssets.id, entityAssets.workspaceId]}).onDelete('cascade'),
    index('entity_asset_evidence_asset_idx').on(t.assetId),
  ],
);

/**
 * [100] A CIMA incident (spec F09). `discoveredAt` is the original discovery time and is never changed: a correction is
 * appended (cima_incident_corrections), and the clock runs from the earliest of the original and every correction, so a
 * correction never buys time.
 * Classifying it later never resets the clock. Closing needs each recovery check done or not applicable with a note.
 */
export const cimaIncidents = pgTable(
  'cima_incidents',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    title: text('title').notNull(),
    discoveredAt: timestamp('discovered_at', {withTimezone: true}).notNull(),
    correctedDiscoveredAt: timestamp('corrected_discovered_at', {withTimezone: true}),
    severity: text('severity').$type<IncidentSeverity>().notNull().default(CIMA_INCIDENT_SEVERITY.unknown),
    materiality: text('materiality').$type<IncidentMateriality>().notNull().default(CIMA_INCIDENT_MATERIALITY.unknown),
    /** When the immediate alert email went to the compliance owners; null until it has gone. */
    alertedAt: timestamp('alerted_at', {withTimezone: true}),
    /** When it was reclassified not material after its 72-hour limit had passed with nothing sent: the miss stands. */
    missedAt: timestamp('missed_at', {withTimezone: true}),
    impact: text('impact'),
    ownerPersonId: uuid('owner_person_id').references(() => people.id, {onDelete: 'set null'}),
    response: text('response'),
    recovery: text('recovery'),
    findings: text('findings'),
    systemsRecoveryCheck: text('systems_recovery_check').$type<IncidentCheckStatus>().notNull().default(CIMA_INCIDENT_CHECK_STATUS.unresolved),
    systemsRecoveryNote: text('systems_recovery_note'),
    integrityCheck: text('integrity_check').$type<IncidentCheckStatus>().notNull().default(CIMA_INCIDENT_CHECK_STATUS.unresolved),
    integrityNote: text('integrity_note'),
    dataRecoveryCheck: text('data_recovery_check').$type<IncidentCheckStatus>().notNull().default(CIMA_INCIDENT_CHECK_STATUS.unresolved),
    dataRecoveryNote: text('data_recovery_note'),
    closedAt: timestamp('closed_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_incidents_id_workspace_unique').on(t.id, t.workspaceId),
    unique('cima_incidents_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_incidents_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('cima_incidents_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('cima_incidents_severity_allowed', oneOf(t.severity, CIMA_INCIDENT_SEVERITIES)),
    check('cima_incidents_materiality_allowed', oneOf(t.materiality, CIMA_INCIDENT_MATERIALITIES)),
    check('cima_incidents_systems_recovery_check_allowed', oneOf(t.systemsRecoveryCheck, CIMA_INCIDENT_CHECK_STATUSES)),
    check('cima_incidents_integrity_check_allowed', oneOf(t.integrityCheck, CIMA_INCIDENT_CHECK_STATUSES)),
    check('cima_incidents_data_recovery_check_allowed', oneOf(t.dataRecoveryCheck, CIMA_INCIDENT_CHECK_STATUSES)),
    index('cima_incidents_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/** [100] An asset or provider an incident affected: an application from the register, or named. The name is kept either way. */
export const cimaIncidentAffected = pgTable(
  'cima_incident_affected',
  {
    id: id(),
    workspaceId: workspaceId(),
    incidentId: uuid('incident_id').notNull(),
    entityId: uuid('entity_id').notNull(),
    kind: text('kind').$type<IncidentAffectedKind>().notNull(),
    appId: uuid('app_id').references(() => apps.id, {onDelete: 'set null'}),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_incident_affected_incident_fk', columns: [t.incidentId, t.entityId, t.workspaceId], foreignColumns: [cimaIncidents.id, cimaIncidents.entityId, cimaIncidents.workspaceId]}).onDelete('cascade'),
    check('cima_incident_affected_kind_allowed', oneOf(t.kind, CIMA_INCIDENT_AFFECTED_KINDS)),
    check('cima_incident_affected_name_not_blank', sql`btrim(${t.name}) <> ''`),
    index('cima_incident_affected_incident_idx').on(t.incidentId),
  ],
);

/** [100] One line of an incident's chronology: what happened when, appended and never edited. */
export const cimaIncidentChronology = pgTable(
  'cima_incident_chronology',
  {
    id: id(),
    workspaceId: workspaceId(),
    incidentId: uuid('incident_id').notNull(),
    entityId: uuid('entity_id').notNull(),
    occurredAt: timestamp('occurred_at', {withTimezone: true}).notNull(),
    description: text('description').notNull(),
    recordedBy: text('recorded_by').notNull(),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_incident_chronology_incident_fk', columns: [t.incidentId, t.entityId, t.workspaceId], foreignColumns: [cimaIncidents.id, cimaIncidents.entityId, cimaIncidents.workspaceId]}).onDelete('cascade'),
    check('cima_incident_chronology_description_not_blank', sql`btrim(${t.description}) <> ''`),
    index('cima_incident_chronology_incident_idx').on(t.incidentId),
  ],
);

/** [100] A correction to what was recorded: the value before and after, who made it and why. Appended, never edited. */
export const cimaIncidentCorrections = pgTable(
  'cima_incident_corrections',
  {
    id: id(),
    workspaceId: workspaceId(),
    incidentId: uuid('incident_id').notNull(),
    entityId: uuid('entity_id').notNull(),
    field: text('field').$type<IncidentCorrectionField>().notNull(),
    fromValue: text('from_value').notNull(),
    toValue: text('to_value').notNull(),
    reason: text('reason').notNull(),
    recordedBy: text('recorded_by').notNull(),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_incident_corrections_incident_fk', columns: [t.incidentId, t.entityId, t.workspaceId], foreignColumns: [cimaIncidents.id, cimaIncidents.entityId, cimaIncidents.workspaceId]}).onDelete('cascade'),
    check('cima_incident_corrections_field_allowed', oneOf(t.field, CIMA_INCIDENT_CORRECTION_FIELDS)),
    check('cima_incident_corrections_reason_not_blank', sql`btrim(${t.reason}) <> ''`),
    index('cima_incident_corrections_incident_idx').on(t.incidentId),
  ],
);

/**
 * [100] A notification to CIMA about an incident, drafted from its record. App Register never sends it: a person approves
 * it, sends it themselves and records when and how. Exporting it changes nothing.
 */
export const cimaIncidentNotifications = pgTable(
  'cima_incident_notifications',
  {
    id: id(),
    workspaceId: workspaceId(),
    incidentId: uuid('incident_id').notNull(),
    entityId: uuid('entity_id').notNull(),
    kind: text('kind').$type<NotificationKind>().notNull(),
    body: text('body').notNull(),
    status: text('status').$type<NotificationStatus>().notNull().default(NOTIFICATION_STATUS.draft),
    draftedBy: text('drafted_by').notNull(),
    draftedByUserId: uuid('drafted_by_user_id').references(() => users.id),
    approvedBy: text('approved_by'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', {withTimezone: true}),
    sentAt: timestamp('sent_at', {withTimezone: true}),
    sentMethod: text('sent_method').$type<NotificationMethod>(),
    sentRecordedBy: text('sent_recorded_by'),
    sentRecordedByUserId: uuid('sent_recorded_by_user_id').references(() => users.id),
    sentRecordedAt: timestamp('sent_recorded_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({name: 'cima_incident_notifications_incident_fk', columns: [t.incidentId, t.entityId, t.workspaceId], foreignColumns: [cimaIncidents.id, cimaIncidents.entityId, cimaIncidents.workspaceId]}).onDelete('cascade'),
    check('cima_incident_notifications_kind_allowed', oneOf(t.kind, NOTIFICATION_KINDS)),
    check('cima_incident_notifications_status_allowed', oneOf(t.status, NOTIFICATION_STATUSES)),
    check('cima_incident_notifications_sent_method_allowed', oneOf(t.sentMethod, NOTIFICATION_METHODS)),
    index('cima_incident_notifications_incident_idx').on(t.incidentId),
  ],
);

export type WorkspaceRow = typeof workspaces.$inferSelect;
export type PersonRow = typeof people.$inferSelect;
export type AppAccessRow = typeof appAccess.$inferSelect;
export type AppRow = typeof apps.$inferSelect;
export type NoticeAlertRow = typeof noticeAlerts.$inferSelect;
export type AppDependencyRow = typeof appDependencies.$inferSelect;
/** [130] An indirect runtime package of an app (`app_indirect_packages`). */
export type AppIndirectPackageRow = typeof appIndirectPackages.$inferSelect;
export type IndirectNotAffectedRow = typeof indirectNotAffected.$inferSelect;
export type AppHostingRow = typeof appHosting.$inferSelect;
export type NoticeRow = typeof notices.$inferSelect;
export type AppNoticeMatchRow = typeof appNoticeMatches.$inferSelect;

/**
 * [94] One version of a control pack loaded for a legal entity (spec F01, F13; C4). It starts unreviewed; a compliance
 * owner or an Admin reviews its source mapping (who and when kept here), then publishes it, which makes it the active
 * version and supersedes the one before. Nothing is deleted: superseded versions and their controls stay as history.
 */
export const controlPacks = pgTable(
  'control_packs',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    packKey: text('pack_key').$type<PackKey>().notNull(),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    /** T13: a proposal not in force, shown with a draft watermark and never counted in readiness. */
    isPreview: boolean('is_preview').notNull().default(false),
    status: text('status').$type<PackStatus>().notNull().default(PACK_STATUS.unreviewed),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    reviewedByName: text('reviewed_by_name'),
    reviewedAt: timestamp('reviewed_at', {withTimezone: true}),
    reviewNote: text('review_note'),
    publishedByUserId: uuid('published_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    publishedByName: text('published_by_name'),
    publishedAt: timestamp('published_at', {withTimezone: true}),
    supersededAt: timestamp('superseded_at', {withTimezone: true}),
    /** What publishing changed against the version it replaced, in words; its rows are pack_changes. */
    changeSummary: text('change_summary'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('control_packs_id_workspace_unique').on(t.id, t.workspaceId),
    // [101] An assessment pins the pack version it assessed, on the same entity.
    unique('control_packs_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'control_packs_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('control_packs_entity_pack_version_unique').on(t.entityId, t.packKey, t.version),
    uniqueIndex('control_packs_one_active').on(t.entityId, t.packKey).where(sql`${t.status} = 'active'`),
    check('control_packs_pack_key_allowed', oneOf(t.packKey, PACK_KEYS)),
    check('control_packs_status_allowed', oneOf(t.status, PACK_STATUSES)),
    check('control_packs_version_positive', sql`${t.version} > 0`),
  ],
);

/**
 * [94] One control of a pack version: one source clause, with its source metadata (title, version, URL, retrieval and
 * effective dates), the exact clause and its classification, and the mapping to a feature, cadence, evidence and coverage.
 * Copied from the pack definition when the version is loaded, so a version stays as it was reviewed.
 */
export const packControls = pgTable(
  'pack_controls',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    packId: uuid('pack_id').notNull(),
    controlRef: text('control_ref').notNull(),
    sourceId: text('source_id').notNull(),
    docTitle: text('doc_title').notNull(),
    docVersion: text('doc_version').notNull(),
    sourceUrl: text('source_url').notNull(),
    retrievedOn: date('retrieved_on', {mode: 'string'}),
    effectiveDate: date('effective_date', {mode: 'string'}),
    clauseRef: text('clause_ref').notNull(),
    clauseHeading: text('clause_heading').notNull(),
    clauseText: text('clause_text').notNull(),
    classification: text('classification').$type<SourceClassification>().notNull(),
    obligationType: text('obligation_type').$type<ObligationType>().notNull(),
    featureId: text('feature_id').notNull(),
    cadence: text('cadence').$type<ControlCadence>().notNull(),
    cadenceBasis: text('cadence_basis').notNull(),
    requiredEvidence: text('required_evidence').notNull(),
    coverage: text('coverage').$type<ControlCoverage>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('pack_controls_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({name: 'pack_controls_pack_fk', columns: [t.packId, t.workspaceId], foreignColumns: [controlPacks.id, controlPacks.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'pack_controls_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('pack_controls_pack_ref_unique').on(t.packId, t.controlRef),
    check('pack_controls_classification_allowed', oneOf(t.classification, SOURCE_CLASSIFICATIONS)),
    check('pack_controls_obligation_type_allowed', oneOf(t.obligationType, OBLIGATION_TYPES)),
    check('pack_controls_cadence_allowed', oneOf(t.cadence, CONTROL_CADENCES)),
    check('pack_controls_coverage_allowed', oneOf(t.coverage, CONTROL_COVERAGES)),
  ],
);

/**
 * [94] T01, T13: the change report of a published version, one row per control added, changed or removed against the
 * version it replaced. [105] With its migration: the entity's decision on the control once the version was published
 * (null: still to decide), and whether publishing cleared an approved not-applicable rationale.
 */
export const packChanges = pgTable(
  'pack_changes',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    packId: uuid('pack_id').notNull(),
    controlRef: text('control_ref').notNull(),
    change: text('change').$type<PackChange>().notNull(),
    applicability: text('applicability').$type<Applicability>(),
    isApprovalCleared: boolean('is_approval_cleared').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'pack_changes_pack_fk', columns: [t.packId, t.workspaceId], foreignColumns: [controlPacks.id, controlPacks.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'pack_changes_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('pack_changes_pack_ref_unique').on(t.packId, t.controlRef),
    check('pack_changes_change_allowed', oneOf(t.change, PACK_CHANGES)),
    check('pack_changes_applicability_allowed', oneOf(t.applicability, APPLICABILITIES)),
  ],
);

/**
 * [94] AC3: an entity's own decisions on one control, by its control reference, so they carry over to a new pack
 * version: whether it applies (not applicable only with a rationale another person approved), and who owns it.
 */
export const entityControls = pgTable(
  'entity_controls',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    controlRef: text('control_ref').notNull(),
    applicability: text('applicability').$type<Applicability>().notNull(),
    rationale: text('rationale'),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    decidedByName: text('decided_by_name'),
    decidedAt: timestamp('decided_at', {withTimezone: true}),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', {withTimezone: true}),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {onDelete: 'set null'}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('entity_controls_id_workspace_unique').on(t.id, t.workspaceId),
    foreignKey({name: 'entity_controls_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('entity_controls_entity_ref_unique').on(t.entityId, t.controlRef),
    check('entity_controls_applicability_allowed', oneOf(t.applicability, APPLICABILITIES)),
  ],
);

/**
 * [95] An evidence record of a legal entity (spec F10): what it is, where it came from, what it covers, who owns it and
 * how sensitive it is. Its files or links are its versions (evidence_versions): replacing it adds a version, so an older
 * one keeps its checksum. Archived, never deleted. On legal hold its files cannot be deleted.
 */
export const evidenceItems = pgTable(
  'evidence_items',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    title: text('title').notNull(),
    /** Where the evidence came from (a system, a provider, a test). Null is a gap. */
    source: text('source'),
    /** What it covers. Null is a gap. */
    scope: text('scope'),
    /** A member of the workspace accountable for it; null (or someone no longer a member) is a gap. */
    ownerUserId: uuid('owner_user_id').references(() => users.id, {onDelete: 'set null'}),
    classification: text('classification').$type<DataClassification>(),
    isOnLegalHold: boolean('is_on_legal_hold').notNull().default(false),
    legalHoldReason: text('legal_hold_reason'),
    legalHoldByUserId: uuid('legal_hold_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    legalHoldByName: text('legal_hold_by_name'),
    legalHoldAt: timestamp('legal_hold_at', {withTimezone: true}),
    archivedAt: timestamp('archived_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('evidence_items_id_workspace_unique').on(t.id, t.workspaceId),
    unique('evidence_items_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'evidence_items_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('evidence_items_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('evidence_items_classification_allowed', oneOf(t.classification, DATA_CLASSIFICATIONS)),
    index('evidence_items_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/**
 * [95] One version of an evidence record: a file (its cleaned name, type, size, SHA-256 and bytes, kept like an app's
 * icon, C5) or a link, with when it was collected and when it expires. A file is downloadable only once its malware scan
 * is clean. Who added it and who reviewed it are kept: an added file alone never verifies a control. Never changed after
 * the fact but for its scan, its review and, once its files are deleted, its bytes; the checksum always stays.
 */
export const evidenceVersions = pgTable(
  'evidence_versions',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
    version: integer('version').notNull(),
    kind: text('kind').$type<EvidenceKind>().notNull(),
    collectedOn: date('collected_on', {mode: 'string'}).notNull(),
    expiresOn: date('expires_on', {mode: 'string'}).notNull(),
    url: text('url'),
    fileName: text('file_name'),
    contentType: text('content_type'),
    sizeBytes: integer('size_bytes'),
    sha256: text('sha256'),
    bytes: bytea('bytes'),
    scanStatus: text('scan_status').$type<ScanStatus>(),
    scannedAt: timestamp('scanned_at', {withTimezone: true}),
    /** The signature the scanner named for an infected file. */
    scanSignature: text('scan_signature'),
    addedByUserId: uuid('added_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    addedByName: text('added_by_name').notNull(),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    reviewedByName: text('reviewed_by_name'),
    reviewedAt: timestamp('reviewed_at', {withTimezone: true}),
    /** When its bytes were deleted (past retention, not on legal hold); its checksum and details stay. */
    filesDeletedAt: timestamp('files_deleted_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    unique('evidence_versions_id_workspace_unique').on(t.id, t.workspaceId),
    unique('evidence_versions_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    unique('evidence_versions_evidence_version_unique').on(t.evidenceId, t.version),
    foreignKey({name: 'evidence_versions_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}).onDelete('cascade'),
    check('evidence_versions_version_positive', sql`${t.version} > 0`),
    check('evidence_versions_kind_allowed', oneOf(t.kind, EVIDENCE_KINDS)),
    check('evidence_versions_scan_status_allowed', oneOf(t.scanStatus, SCAN_STATUSES)),
    check('evidence_versions_content_type_allowed', oneOf(t.contentType, EVIDENCE_CONTENT_TYPES)),
    check('evidence_versions_expires_after_collected', sql`${t.expiresOn} > ${t.collectedOn}`),
    check('evidence_versions_link_has_url', sql`(${t.kind} = ${sql.raw(`'${EVIDENCE_KIND.link}'`)}) = (${t.url} is not null)`),
    check(
      'evidence_versions_file_has_details',
      sql`${t.kind} <> ${sql.raw(`'${EVIDENCE_KIND.file}'`)} or num_nonnulls(${t.fileName}, ${t.contentType}, ${t.sizeBytes}, ${t.sha256}, ${t.scanStatus}) = 5`,
    ),
    check('evidence_versions_sha256_hex', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('evidence_versions_size', sql`${t.sizeBytes} between 1 and ${sql.raw(String(EVIDENCE_FILE_MAX_BYTES))} and octet_length(${t.bytes}) <= ${sql.raw(String(EVIDENCE_FILE_MAX_BYTES))}`),
  ],
);

/** [95] AC1: a control an evidence record supports, by its control reference, so the link carries over to a new pack version. */
export const evidenceControls = pgTable(
  'evidence_controls',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
    controlRef: text('control_ref').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'evidence_controls_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}).onDelete('cascade'),
    unique('evidence_controls_evidence_ref_unique').on(t.evidenceId, t.controlRef),
    index('evidence_controls_entity_ref_idx').on(t.entityId, t.controlRef),
  ],
);

/**
 * [95] AC7: every retention measure (R1, R2) an evidence record has ever been linked to through a control. Kept when the
 * link is removed, so unlinking a control never shortens how long its files are kept.
 */
export const evidenceMeasures = pgTable(
  'evidence_measures',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
    measure: text('measure').$type<RetentionMeasure>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'evidence_measures_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}).onDelete('cascade'),
    unique('evidence_measures_evidence_measure_unique').on(t.evidenceId, t.measure),
    check('evidence_measures_measure_allowed', oneOf(t.measure, RETENTION_MEASURES)),
  ],
);

/** [95] AC1: an asset of the same entity an evidence record is about. */
export const evidenceAssets = pgTable(
  'evidence_assets',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'evidence_assets_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'evidence_assets_asset_fk', columns: [t.assetId, t.entityId, t.workspaceId], foreignColumns: [entityAssets.id, entityAssets.entityId, entityAssets.workspaceId]}).onDelete('cascade'),
    unique('evidence_assets_evidence_asset_unique').on(t.evidenceId, t.assetId),
  ],
);

/**
 * [95] AC7: how long an entity keeps evidence for one measure, in months after the evidence expires, as the entity
 * decides (C9: no period is assumed). Evidence files are kept for the longest period of the measures their controls
 * come from; a measure without one keeps them until someone sets it.
 */
export const evidenceRetention = pgTable(
  'evidence_retention',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    measure: text('measure').$type<RetentionMeasure>().notNull(),
    retentionMonths: integer('retention_months').notNull(),
    setByUserId: uuid('set_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    setByName: text('set_by_name').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({name: 'evidence_retention_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('evidence_retention_entity_measure_unique').on(t.entityId, t.measure),
    check('evidence_retention_measure_allowed', oneOf(t.measure, RETENTION_MEASURES)),
    check('evidence_retention_months_range', sql`${t.retentionMonths} between 1 and ${sql.raw(String(RETENTION_MONTHS_MAX))}`),
  ],
);

/**
 * [95] AC4: a short-lived link to download one evidence file, for the person (or API key) who asked for it: only its
 * SHA-256 hash is kept, it works once, and it expires after EVIDENCE_DOWNLOAD_LINK_MS.
 */
export const evidenceDownloadLinks = pgTable(
  'evidence_download_links',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    versionId: uuid('version_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id').references(() => users.id, {onDelete: 'cascade'}),
    keyId: uuid('key_id'),
    expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
    usedAt: timestamp('used_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'evidence_download_links_version_fk', columns: [t.versionId, t.entityId, t.workspaceId], foreignColumns: [evidenceVersions.id, evidenceVersions.entityId, evidenceVersions.workspaceId]}).onDelete('cascade'),
    unique('evidence_download_links_token_hash_unique').on(t.tokenHash),
    check('evidence_download_links_one_holder', sql`num_nonnulls(${t.userId}, ${t.keyId}) = 1`),
  ],
);

/**
 * [95] A finding of a legal entity (spec F10, F07): what was found, how severe, where it came from, the action to take,
 * who owns it and by when. It stays open until someone with the approve role closes it on a passing retest or on a
 * rationale someone else wrote; closed means closed.
 */
export const findings = pgTable(
  'findings',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    title: text('title').notNull(),
    severity: text('severity').$type<FindingSeverity>().notNull(),
    source: text('source').notNull(),
    /** The remediation to take. Null is a gap. */
    action: text('action'),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {onDelete: 'set null'}),
    dueOn: date('due_on', {mode: 'string'}),
    status: text('status').$type<FindingStatus>().notNull().default(FINDING_STATUS.open),
    /** Why it can be closed without a passing retest, and who wrote it: someone else approves it by closing the finding. */
    closureRationale: text('closure_rationale'),
    rationaleByUserId: uuid('rationale_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    rationaleByName: text('rationale_by_name'),
    rationaleAt: timestamp('rationale_at', {withTimezone: true}),
    closedAt: timestamp('closed_at', {withTimezone: true}),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    closedByName: text('closed_by_name'),
    closureBasis: text('closure_basis').$type<FindingClosure>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('findings_id_workspace_unique').on(t.id, t.workspaceId),
    unique('findings_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'findings_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('findings_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('findings_severity_allowed', oneOf(t.severity, FINDING_SEVERITIES)),
    check('findings_status_allowed', oneOf(t.status, FINDING_STATUSES)),
    check('findings_closure_basis_allowed', oneOf(t.closureBasis, FINDING_CLOSURES)),
    check('findings_closed_has_basis', sql`(${t.status} = ${sql.raw(`'${FINDING_STATUS.closed}'`)}) = (${t.closureBasis} is not null and ${t.closedAt} is not null)`),
    index('findings_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/** [95] A control a finding is about, by its control reference: while the finding is open, the control reads as failed. */
export const findingControls = pgTable(
  'finding_controls',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    findingId: uuid('finding_id').notNull(),
    controlRef: text('control_ref').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'finding_controls_finding_fk', columns: [t.findingId, t.entityId, t.workspaceId], foreignColumns: [findings.id, findings.entityId, findings.workspaceId]}).onDelete('cascade'),
    unique('finding_controls_finding_ref_unique').on(t.findingId, t.controlRef),
    index('finding_controls_entity_ref_idx').on(t.entityId, t.controlRef),
  ],
);

/** [95] A retest of a finding: its result, when it was done, any evidence of it, and who recorded it. Kept as history. */
export const findingRetests = pgTable(
  'finding_retests',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    findingId: uuid('finding_id').notNull(),
    result: text('result').$type<RetestResult>().notNull(),
    testedOn: date('tested_on', {mode: 'string'}).notNull(),
    note: text('note'),
    evidenceId: uuid('evidence_id'),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    recordedByName: text('recorded_by_name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'finding_retests_finding_fk', columns: [t.findingId, t.entityId, t.workspaceId], foreignColumns: [findings.id, findings.entityId, findings.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'finding_retests_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}).onDelete('cascade'),
    check('finding_retests_result_allowed', oneOf(t.result, RETEST_RESULTS)),
    index('finding_retests_finding_idx').on(t.findingId),
  ],
);

/** CHECK (column is null or between min and max). */
function between(column: AnyPgColumn, min: number, max: number): SQL {
  return sql`${column} between ${sql.raw(String(min))} and ${sql.raw(String(max))}`;
}

/**
 * [99] A legal entity's risk policy (spec F05; R1 §6.1, R2 §6.5): the risk tolerance its governing body approved, with
 * when and the decision that approved it, and how often due diligence is reassessed (a product policy, annual by
 * default, shorter for high-risk providers). One row per entity, written only once someone sets it.
 */
export const cimaRiskPolicies = pgTable(
  'cima_risk_policies',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    /** A score on the likelihood × impact scale; null: no tolerance approved yet, a gap. */
    tolerance: integer('tolerance'),
    toleranceApprovedOn: date('tolerance_approved_on', {mode: 'string'}),
    /** The governing body's decision that approved it, such as its minutes. */
    toleranceApproval: text('tolerance_approval'),
    reviewMonths: integer('review_months').notNull().default(12),
    /** Null: the same as `review_months`. */
    highRiskReviewMonths: integer('high_risk_review_months'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_risk_policies_entity_unique').on(t.entityId),
    foreignKey({name: 'cima_risk_policies_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('cima_risk_policies_tolerance_range', between(t.tolerance, RISK_RATING_MIN, RISK_SCORE_MAX)),
    check('cima_risk_policies_tolerance_approved', sql`(${t.tolerance} is null) = (${t.toleranceApprovedOn} is null) and (${t.tolerance} is null) = (${t.toleranceApproval} is null)`),
    check('cima_risk_policies_review_months_range', between(t.reviewMonths, REVIEW_MONTHS_MIN, REVIEW_MONTHS_MAX)),
    check('cima_risk_policies_high_risk_months_shorter', sql`${t.highRiskReviewMonths} between ${sql.raw(String(REVIEW_MONTHS_MIN))} and ${t.reviewMonths}`),
  ],
);

/**
 * [99] One risk in a legal entity's risk register (spec F05; R2 §7.2.2): inherent and residual likelihood and impact
 * (1–5, null: not assessed, a gap), rationale, controls, treatment, accountable owner (from People), review date, and
 * the approval of its assessment by a person other than those who changed it (`cima_risk_assessors`). A change to the
 * assessment, its owner or its review date clears the approval. Kept, never deleted; later features pin to it by
 * (id, entity_id, workspace_id).
 */
export const cimaRisks = pgTable(
  'cima_risks',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    title: text('title').notNull(),
    inherentLikelihood: integer('inherent_likelihood'),
    inherentImpact: integer('inherent_impact'),
    residualLikelihood: integer('residual_likelihood'),
    residualImpact: integer('residual_impact'),
    rationale: text('rationale'),
    controls: text('controls'),
    treatment: text('treatment').$type<RiskTreatment>(),
    ownerId: uuid('owner_id'),
    reviewOn: date('review_on', {mode: 'string'}),
    /** Who last changed the assessment, when a person did: they cannot approve it. */
    assessedByUserId: uuid('assessed_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', {withTimezone: true}),
    /** The review date the last approval covered: once it has passed, the review is overdue until someone approves again. */
    approvedReviewOn: date('approved_review_on', {mode: 'string'}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_risks_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_risks_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    // Removing a person (demo data) leaves the risk with no owner, shown as a gap. The migration's SQL nulls owner_id
    // only (ON DELETE SET NULL ("owner_id")), never workspace_id; Drizzle cannot express the column list.
    foreignKey({name: 'cima_risks_owner_fk', columns: [t.ownerId, t.workspaceId], foreignColumns: [people.id, people.workspaceId]}).onDelete('set null'),
    check('cima_risks_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('cima_risks_inherent_likelihood_range', between(t.inherentLikelihood, RISK_RATING_MIN, RISK_RATING_MAX)),
    check('cima_risks_inherent_impact_range', between(t.inherentImpact, RISK_RATING_MIN, RISK_RATING_MAX)),
    check('cima_risks_residual_likelihood_range', between(t.residualLikelihood, RISK_RATING_MIN, RISK_RATING_MAX)),
    check('cima_risks_residual_impact_range', between(t.residualImpact, RISK_RATING_MIN, RISK_RATING_MAX)),
    check('cima_risks_treatment_allowed', oneOf(t.treatment, RISK_TREATMENTS)),
    check('cima_risks_approval_complete', sql`(${t.approvedAt} is null) = (${t.approvedByName} is null)`),
    index('cima_risks_entity_idx').on(t.entityId),
    index('cima_risks_owner_idx').on(t.ownerId),
  ],
);

/**
 * [99] A person who changed a risk's assessment, its owner or its review date since its last approval: none of them may
 * approve it (four eyes). One row per person; the rows are cleared when someone else approves the risk.
 */
export const cimaRiskAssessors = pgTable(
  'cima_risk_assessors',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    riskId: uuid('risk_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, {onDelete: 'cascade'}),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_risk_assessors_risk_fk', columns: [t.riskId, t.entityId, t.workspaceId], foreignColumns: [cimaRisks.id, cimaRisks.entityId, cimaRisks.workspaceId]}).onDelete('cascade'),
    unique('cima_risk_assessors_risk_user_unique').on(t.riskId, t.userId),
  ],
);

/**
 * [99] What due diligence found for one area of an outsourcing arrangement (spec F05; R2 §13.3): one row per area,
 * changed in place, each change kept in the history. An area with no row is unknown. The arrangement's own due
 * diligence status, date and next review are written only from these and the review: one source of truth.
 */
export const cimaDueDiligenceChecks = pgTable(
  'cima_due_diligence_checks',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    arrangementId: uuid('arrangement_id').notNull(),
    area: text('area').$type<DueDiligenceArea>().notNull(),
    result: text('result').$type<DueDiligenceResult>().notNull(),
    notes: text('notes'),
    checkedOn: date('checked_on', {mode: 'string'}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_due_diligence_checks_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_due_diligence_checks_arrangement_fk', columns: [t.arrangementId, t.entityId, t.workspaceId], foreignColumns: [cimaArrangements.id, cimaArrangements.entityId, cimaArrangements.workspaceId]}).onDelete('cascade'),
    unique('cima_due_diligence_checks_arrangement_area_unique').on(t.arrangementId, t.area),
    check('cima_due_diligence_checks_area_allowed', oneOf(t.area, DUE_DILIGENCE_AREAS)),
    check('cima_due_diligence_checks_result_allowed', oneOf(t.result, DUE_DILIGENCE_RESULTS)),
    check('cima_due_diligence_checks_note_when_needed', sql`${t.result} not in (${sql.raw(DUE_DILIGENCE_RESULTS_WITH_NOTE.map((result) => `'${result}'`).join(', '))}) or btrim(coalesce(${t.notes}, '')) <> ''`),
  ],
);

/**
 * [99] A documented exception to the due diligence review of an arrangement (spec F05): why, until when, who asked and
 * the other person who approved it. It covers only the gaps open when it was approved (`cima_exception_gaps`), only
 * while approved and unexpired, and never erases them: once expired the gap is open again. It ends when the review is
 * marked done. Kept, never deleted.
 */
export const cimaDueDiligenceExceptions = pgTable(
  'cima_due_diligence_exceptions',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    arrangementId: uuid('arrangement_id').notNull(),
    reason: text('reason').notNull(),
    expiresOn: date('expires_on', {mode: 'string'}).notNull(),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    requestedByName: text('requested_by_name').notNull(),
    requestedAt: timestamp('requested_at', {withTimezone: true}).notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', {withTimezone: true}),
    /** When the review was marked done: the exception covers nothing from then on. */
    endedAt: timestamp('ended_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_due_diligence_exceptions_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_due_diligence_exceptions_arrangement_fk', columns: [t.arrangementId, t.entityId, t.workspaceId], foreignColumns: [cimaArrangements.id, cimaArrangements.entityId, cimaArrangements.workspaceId]}).onDelete('cascade'),
    check('cima_due_diligence_exceptions_reason_not_blank', sql`btrim(${t.reason}) <> ''`),
    check('cima_due_diligence_exceptions_approval_complete', sql`(${t.approvedAt} is null) = (${t.approvedByName} is null)`),
    index('cima_due_diligence_exceptions_arrangement_idx').on(t.arrangementId),
  ],
);

/** [99] A gap an exception was approved to cover, one row each, written when it is approved. A gap opened later is not covered. */
export const cimaExceptionGaps = pgTable(
  'cima_exception_gaps',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    exceptionId: uuid('exception_id').notNull(),
    gap: text('gap').$type<ArrangementGap>().notNull(),
  },
  (t) => [
    foreignKey({name: 'cima_exception_gaps_exception_fk', columns: [t.exceptionId, t.entityId, t.workspaceId], foreignColumns: [cimaDueDiligenceExceptions.id, cimaDueDiligenceExceptions.entityId, cimaDueDiligenceExceptions.workspaceId]}).onDelete('cascade'),
    unique('cima_exception_gaps_exception_gap_unique').on(t.exceptionId, t.gap),
    check('cima_exception_gaps_gap_allowed', oneOf(t.gap, EXCEPTION_COVERED_GAPS)),
  ],
);

/**
 * [101] A legal entity's approved schedule for its annual cybersecurity self-assessment (spec F06, T06; R2 5.3): the first
 * due date (each later one is its anniversary), whether approving an assessment needs someone who took no part in it, and
 * whether the monthly board pack (a product default, not a CIMA filing) is on. Set and approved by a signed-in person.
 */
export const cimaAssessmentSchedules = pgTable(
  'cima_assessment_schedules',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    firstDueOn: date('first_due_on', {mode: 'string'}).notNull(),
    requiresIndependence: boolean('requires_independence').notNull().default(true),
    hasMonthlyBoardPack: boolean('has_monthly_board_pack').notNull().default(true),
    /**
     * The due date of the cycle that was overdue when the first due date last changed: it stands until an assessment of
     * it is approved, so a schedule change applies from the next cycle and never moves an overdue one.
     */
    heldDueOn: date('held_due_on', {mode: 'string'}),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedByName: text('approved_by_name').notNull(),
    approvedAt: timestamp('approved_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({name: 'cima_assessment_schedules_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('cima_assessment_schedules_entity_unique').on(t.entityId),
  ],
);

/**
 * [101] One annual cybersecurity self-assessment of a legal entity against the pack version active when it started (AC1):
 * its risk appetite, and through its own tables the policy documents and assurance it rests on, the people responsible
 * and each control's attestation. Draft, then submitted, then approved by a signed-in person who took no part in it (see
 * `cimaAssessmentParticipants`). One per cycle (its due date), and one open at a time per entity.
 */
export const cimaAssessments = pgTable(
  'cima_assessments',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    packId: uuid('pack_id').notNull(),
    dueOn: date('due_on', {mode: 'string'}).notNull(),
    status: text('status').$type<AssessmentStatus>().notNull().default(ASSESSMENT_STATUS.draft),
    /** Copied from the schedule when it starts, so changing the schedule never changes who may approve it. */
    requiresIndependence: boolean('requires_independence').notNull().default(true),
    riskAppetite: text('risk_appetite'),
    startedByUserId: uuid('started_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    startedByName: text('started_by_name').notNull(),
    submittedByUserId: uuid('submitted_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    submittedByName: text('submitted_by_name'),
    submittedAt: timestamp('submitted_at', {withTimezone: true}),
    /** Why a reviewer last sent it back to draft. */
    returnNote: text('return_note'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_assessments_id_workspace_unique').on(t.id, t.workspaceId),
    unique('cima_assessments_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_assessments_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_assessments_pack_fk', columns: [t.packId, t.entityId, t.workspaceId], foreignColumns: [controlPacks.id, controlPacks.entityId, controlPacks.workspaceId]}).onDelete('cascade'),
    unique('cima_assessments_entity_due_unique').on(t.entityId, t.dueOn),
    // One open cycle per entity: never a second draft beside the one in progress.
    uniqueIndex('cima_assessments_one_open').on(t.entityId).where(sql`${t.status} <> ${sql.raw(`'${ASSESSMENT_STATUS.approved}'`)}`),
    check('cima_assessments_status_allowed', oneOf(t.status, ASSESSMENT_STATUSES)),
    check('cima_assessments_approved_has_approver', sql`(${t.status} = ${sql.raw(`'${ASSESSMENT_STATUS.approved}'`)}) = (${t.approvedAt} is not null and ${t.approvedByName} is not null)`),
    index('cima_assessments_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/**
 * [101] One control's attestation in an assessment (AC1, T06), by control reference: satisfied, partly or not, with a note
 * and the state of the control's evidence when it was attested. Only a signed-in person attests; satisfied needs current
 * evidence a person reviewed, so an uploaded file alone never satisfies a control.
 */
export const cimaAssessmentAttestations = pgTable(
  'cima_assessment_attestations',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    assessmentId: uuid('assessment_id').notNull(),
    controlRef: text('control_ref').notNull(),
    result: text('result').$type<AttestationResult>().notNull(),
    note: text('note'),
    evidenceState: text('evidence_state').$type<EvidenceState>().notNull().default(EVIDENCE_STATE.missing),
    isEvidenceReviewed: boolean('is_evidence_reviewed').notNull().default(false),
    /** Its clause changed in a newer pack version published since: it must be attested again, and counts as not attested until then. */
    needsReattest: boolean('needs_reattest').notNull().default(false),
    attestedByUserId: uuid('attested_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    attestedByName: text('attested_by_name').notNull(),
    attestedAt: timestamp('attested_at', {withTimezone: true}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_assessment_attestations_assessment_fk', columns: [t.assessmentId, t.entityId, t.workspaceId], foreignColumns: [cimaAssessments.id, cimaAssessments.entityId, cimaAssessments.workspaceId]}).onDelete('cascade'),
    unique('cima_assessment_attestations_assessment_ref_unique').on(t.assessmentId, t.controlRef),
    check('cima_assessment_attestations_result_allowed', oneOf(t.result, ATTESTATION_RESULTS)),
    check('cima_assessment_attestations_evidence_state_allowed', oneOf(t.evidenceState, Object.values(EVIDENCE_STATE))),
  ],
);

/** [101] AC1: an evidence record of the entity's vault an assessment rests on: a policy document, its risk appetite, independent assurance or an external assessment. */
export const cimaAssessmentDocuments = pgTable(
  'cima_assessment_documents',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    assessmentId: uuid('assessment_id').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
    purpose: text('purpose').$type<AssessmentDocumentPurpose>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_assessment_documents_assessment_fk', columns: [t.assessmentId, t.entityId, t.workspaceId], foreignColumns: [cimaAssessments.id, cimaAssessments.entityId, cimaAssessments.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_assessment_documents_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}).onDelete('cascade'),
    unique('cima_assessment_documents_unique').on(t.assessmentId, t.evidenceId, t.purpose),
    check('cima_assessment_documents_purpose_allowed', oneOf(t.purpose, ASSESSMENT_DOCUMENT_PURPOSES)),
  ],
);

/** [101] AC1: a member of the workspace an assessment names as responsible, and for what. One who has left is a gap. */
export const cimaAssessmentPersonnel = pgTable(
  'cima_assessment_personnel',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    assessmentId: uuid('assessment_id').notNull(),
    userId: uuid('user_id').references(() => users.id, {onDelete: 'set null'}),
    responsibility: text('responsibility').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_assessment_personnel_assessment_fk', columns: [t.assessmentId, t.entityId, t.workspaceId], foreignColumns: [cimaAssessments.id, cimaAssessments.entityId, cimaAssessments.workspaceId]}).onDelete('cascade'),
    unique('cima_assessment_personnel_assessment_user_unique').on(t.assessmentId, t.userId),
    check('cima_assessment_personnel_responsibility_not_blank', sql`btrim(${t.responsibility}) <> ''`),
  ],
);

/**
 * [101] T06: who worked on an assessment, and how (started, changed, attested or submitted it). Append-only: a return to
 * draft or a new attestation never clears a row, so whoever worked on it can never approve it. User ids only, no names.
 */
export const cimaAssessmentParticipants = pgTable(
  'cima_assessment_participants',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    assessmentId: uuid('assessment_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, {onDelete: 'cascade'}),
    part: text('part').$type<AssessmentPart>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'cima_assessment_participants_assessment_fk', columns: [t.assessmentId, t.entityId, t.workspaceId], foreignColumns: [cimaAssessments.id, cimaAssessments.entityId, cimaAssessments.workspaceId]}).onDelete('cascade'),
    unique('cima_assessment_participants_unique').on(t.assessmentId, t.userId, t.part),
    check('cima_assessment_participants_part_allowed', oneOf(t.part, ASSESSMENT_PARTS)),
  ],
);

/**
 * [101] A decision of the entity's governing body (spec F06): what was decided and the day, recorded by a signed-in
 * person, optionally about one assessment. Kept as minutes are: never changed. Its follow-up actions are board actions.
 */
export const cimaBoardDecisions = pgTable(
  'cima_board_decisions',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    assessmentId: uuid('assessment_id'),
    decidedOn: date('decided_on', {mode: 'string'}).notNull(),
    title: text('title').notNull(),
    details: text('details'),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    recordedByName: text('recorded_by_name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_board_decisions_id_workspace_unique').on(t.id, t.workspaceId),
    unique('cima_board_decisions_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_board_decisions_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_board_decisions_assessment_fk', columns: [t.assessmentId, t.entityId, t.workspaceId], foreignColumns: [cimaAssessments.id, cimaAssessments.entityId, cimaAssessments.workspaceId]}).onDelete('cascade'),
    check('cima_board_decisions_title_not_blank', sql`btrim(${t.title}) <> ''`),
    index('cima_board_decisions_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/**
 * [101] T06: a follow-up action of a board decision, with its owner and due date. Open until it is completed and then
 * verified by a signed-in person other than whoever completed it: completed alone still counts as open.
 */
export const cimaBoardActions = pgTable(
  'cima_board_actions',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    decisionId: uuid('decision_id').notNull(),
    title: text('title').notNull(),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {onDelete: 'set null'}),
    dueOn: date('due_on', {mode: 'string'}),
    status: text('status').$type<BoardActionStatus>().notNull().default(BOARD_ACTION_STATUS.open),
    completionNote: text('completion_note'),
    completedByUserId: uuid('completed_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    completedByName: text('completed_by_name'),
    completedAt: timestamp('completed_at', {withTimezone: true}),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    verifiedByName: text('verified_by_name'),
    verifiedAt: timestamp('verified_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_board_actions_id_workspace_unique').on(t.id, t.workspaceId),
    unique('cima_board_actions_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_board_actions_decision_fk', columns: [t.decisionId, t.entityId, t.workspaceId], foreignColumns: [cimaBoardDecisions.id, cimaBoardDecisions.entityId, cimaBoardDecisions.workspaceId]}).onDelete('cascade'),
    check('cima_board_actions_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('cima_board_actions_status_allowed', oneOf(t.status, BOARD_ACTION_STATUSES)),
    check('cima_board_actions_verified_has_verifier', sql`(${t.status} = ${sql.raw(`'${BOARD_ACTION_STATUS.verified}'`)}) = (${t.verifiedAt} is not null)`),
    index('cima_board_actions_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/**
 * [103] A legal entity's evidence task for one technical security area (access reviews, patching, penetration tests...):
 * how often it is evidenced, on what basis (a verified clause, or the entity's policy, which counts once a second person
 * approves it) and who is accountable. One per area. Its results and linked evidence say when it was last evidenced.
 */
export const securityTasks = pgTable(
  'security_tasks',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    area: text('area').$type<SecurityArea>().notNull(),
    cadenceMonths: integer('cadence_months').notNull(),
    cadenceBasis: text('cadence_basis').$type<CadenceBasis>().notNull(),
    /**
     * The cadence staleness is judged by: the clause's, or the last policy a second person approved, else the product
     * default. A new policy waiting for approval never changes it, so proposing a longer one cannot make a task current.
     */
    cadenceInForceMonths: integer('cadence_in_force_months').notNull(),
    /** Who set a policy cadence: someone else approves it. */
    cadenceSetByUserId: uuid('cadence_set_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    cadenceSetByName: text('cadence_set_by_name'),
    cadenceApprovedByUserId: uuid('cadence_approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    cadenceApprovedByName: text('cadence_approved_by_name'),
    cadenceApprovedAt: timestamp('cadence_approved_at', {withTimezone: true}),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {onDelete: 'set null'}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('security_tasks_id_workspace_unique').on(t.id, t.workspaceId),
    unique('security_tasks_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    unique('security_tasks_entity_area_unique').on(t.entityId, t.area),
    foreignKey({name: 'security_tasks_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('security_tasks_area_allowed', oneOf(t.area, SECURITY_AREAS)),
    check('security_tasks_cadence_basis_allowed', oneOf(t.cadenceBasis, CADENCE_BASES)),
    check('security_tasks_cadence_months_range', between(t.cadenceMonths, 1, SECURITY_CADENCE_MONTHS_MAX)),
    check('security_tasks_cadence_in_force_months_range', between(t.cadenceInForceMonths, 1, SECURITY_CADENCE_MONTHS_MAX)),
    index('security_tasks_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/** [103] Evidence from the vault ([95]) linked to a task: once a person has reviewed it, it evidences the task. */
export const securityTaskEvidence = pgTable(
  'security_task_evidence',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    taskId: uuid('task_id').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'security_task_evidence_task_fk', columns: [t.taskId, t.entityId, t.workspaceId], foreignColumns: [securityTasks.id, securityTasks.entityId, securityTasks.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'security_task_evidence_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}).onDelete('cascade'),
    unique('security_task_evidence_task_evidence_unique').on(t.taskId, t.evidenceId),
  ],
);

/**
 * [103] A result an outside scanner or tester produced, imported from CSV: never a scan App Register ran. Its scope, the
 * day it was performed, pass or fail, severity (a fail's), remediation, and the finding it opened or retested ([95]).
 */
export const securityResults = pgTable(
  'security_results',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    taskId: uuid('task_id').notNull(),
    /** The outside scanner or tester that produced it, as the file names it. */
    tool: text('tool').notNull(),
    /** The tool's own id for what it checked: a later result with the same area and reference retests it. */
    reference: text('reference').notNull(),
    scope: text('scope').notNull(),
    performedOn: date('performed_on', {mode: 'string'}).notNull(),
    result: text('result').$type<SecurityResult>().notNull(),
    severity: text('severity').$type<FindingSeverity>(),
    remediation: text('remediation'),
    /** The finding a fail opened, or the open finding this result retested. */
    findingId: uuid('finding_id'),
    isRetest: boolean('is_retest').notNull().default(false),
    importedByUserId: uuid('imported_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    importedByName: text('imported_by_name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('security_results_id_workspace_unique').on(t.id, t.workspaceId),
    unique('security_results_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    // A result is imported once, whatever the case of its tool and reference: "pt-1" is "PT-1".
    uniqueIndex('security_results_once').on(t.taskId, sql`lower(${t.tool})`, sql`lower(${t.reference})`, t.performedOn, t.result),
    foreignKey({name: 'security_results_task_fk', columns: [t.taskId, t.entityId, t.workspaceId], foreignColumns: [securityTasks.id, securityTasks.entityId, securityTasks.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'security_results_finding_fk', columns: [t.findingId, t.entityId, t.workspaceId], foreignColumns: [findings.id, findings.entityId, findings.workspaceId]}).onDelete('cascade'),
    check('security_results_result_allowed', oneOf(t.result, SECURITY_RESULTS)),
    check('security_results_severity_allowed', oneOf(t.severity, FINDING_SEVERITIES)),
    check('security_results_fail_has_severity', sql`${t.result} <> ${sql.raw(`'${SECURITY_RESULT.fail}'`)} or ${t.severity} is not null`),
    check('security_results_text_not_blank', sql`btrim(${t.tool}) <> '' and btrim(${t.reference}) <> '' and btrim(${t.scope}) <> ''`),
    index('security_results_task_idx').on(t.taskId),
  ],
);

/**
 * [104] A continuity plan of a legal entity (spec F08; R2 §7.2.5): what it covers, who is accountable, the plan document
 * and how backups are taken, each kept as evidence in the vault ([95]). Its critical apps and providers are linked in
 * their own tables, and its recovery exercises test those apps. A value nobody recorded is null and shows as a gap.
 */
export const continuityPlans = pgTable(
  'continuity_plans',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    title: text('title').notNull(),
    /** What the plan covers (sites, services, scenarios). Null is a gap. */
    scope: text('scope'),
    /** A member of the workspace accountable for it; null (or someone no longer a member) is a gap. */
    ownerUserId: uuid('owner_user_id').references(() => users.id, {onDelete: 'set null'}),
    /** The plan document, as evidence of this entity. Null is a gap. */
    planEvidenceId: uuid('plan_evidence_id'),
    /** How the plan's apps are backed up: what, how often and where. Null is a gap. */
    backups: text('backups'),
    /** Evidence that the backups run (a backup report, a job log). Null is a gap. */
    backupEvidenceId: uuid('backup_evidence_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Later features (reports, the calendar) pin to a plan of one entity.
    unique('continuity_plans_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'continuity_plans_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'continuity_plans_plan_evidence_fk', columns: [t.planEvidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}),
    foreignKey({name: 'continuity_plans_backup_evidence_fk', columns: [t.backupEvidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}),
    check('continuity_plans_title_not_blank', sql`btrim(${t.title}) <> ''`),
    index('continuity_plans_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/** [104] AC1: a critical app (an asset of the same entity, [96]) a continuity plan covers. Its RTO and RPO stay on the asset. */
export const continuityPlanAssets = pgTable(
  'continuity_plan_assets',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    planId: uuid('plan_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({name: 'continuity_plan_assets_plan_fk', columns: [t.planId, t.entityId, t.workspaceId], foreignColumns: [continuityPlans.id, continuityPlans.entityId, continuityPlans.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'continuity_plan_assets_asset_fk', columns: [t.assetId, t.entityId, t.workspaceId], foreignColumns: [entityAssets.id, entityAssets.entityId, entityAssets.workspaceId]}).onDelete('cascade'),
    unique('continuity_plan_assets_plan_asset_unique').on(t.planId, t.assetId),
  ],
);

/**
 * [104] AC1: a provider (of the same entity, [97]) a continuity plan relies on, with what the plan records about it: an
 * alternative provider, evidence of its recovery commitments and its exit plan. Each null is a gap.
 */
export const continuityPlanProviders = pgTable(
  'continuity_plan_providers',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    planId: uuid('plan_id').notNull(),
    providerId: uuid('provider_id').notNull(),
    /** Who could take over the service (another provider, or in house). */
    alternative: text('alternative'),
    recoveryEvidenceId: uuid('recovery_evidence_id'),
    exitPlanEvidenceId: uuid('exit_plan_evidence_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({name: 'continuity_plan_providers_plan_fk', columns: [t.planId, t.entityId, t.workspaceId], foreignColumns: [continuityPlans.id, continuityPlans.entityId, continuityPlans.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'continuity_plan_providers_provider_fk', columns: [t.providerId, t.entityId, t.workspaceId], foreignColumns: [cimaProviders.id, cimaProviders.entityId, cimaProviders.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'continuity_plan_providers_recovery_evidence_fk', columns: [t.recoveryEvidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}),
    foreignKey({name: 'continuity_plan_providers_exit_plan_evidence_fk', columns: [t.exitPlanEvidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}),
    unique('continuity_plan_providers_plan_provider_unique').on(t.planId, t.providerId),
  ],
);

/**
 * [104] A recovery exercise (a restoration test, a failover) of one app a continuity plan covers (spec F08, T08): scheduled
 * for a day, then its result recorded once by a person: the day it ran, whether the app was recovered, how long recovery
 * took and how much data was lost, against the app's RTO and RPO as they stood that day, with exceptions, follow-up and
 * evidence. A recorded exercise is never changed.
 */
export const recoveryExercises = pgTable(
  'recovery_exercises',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    planId: uuid('plan_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    title: text('title').notNull(),
    scheduledOn: date('scheduled_on', {mode: 'string'}).notNull(),
    performedOn: date('performed_on', {mode: 'string'}),
    isRecovered: boolean('is_recovered'),
    /** How long recovery took, and how much data was lost, in minutes. Null: not measured (unknown). */
    recoveryMinutes: integer('recovery_minutes'),
    dataLossMinutes: integer('data_loss_minutes'),
    /** The app's RTO and RPO, in hours, when the result was recorded. Null: none recorded (unknown). */
    targetRtoHours: integer('target_rto_hours'),
    targetRpoHours: integer('target_rpo_hours'),
    result: text('result').$type<ExerciseResult>(),
    exceptions: text('exceptions'),
    followUp: text('follow_up'),
    evidenceId: uuid('evidence_id'),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    recordedByName: text('recorded_by_name'),
    recordedAt: timestamp('recorded_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('recovery_exercises_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'recovery_exercises_plan_fk', columns: [t.planId, t.entityId, t.workspaceId], foreignColumns: [continuityPlans.id, continuityPlans.entityId, continuityPlans.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'recovery_exercises_asset_fk', columns: [t.assetId, t.entityId, t.workspaceId], foreignColumns: [entityAssets.id, entityAssets.entityId, entityAssets.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'recovery_exercises_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}),
    check('recovery_exercises_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('recovery_exercises_result_allowed', oneOf(t.result, EXERCISE_RESULTS)),
    check('recovery_exercises_recovery_range', sql`${t.recoveryMinutes} between 0 and ${sql.raw(String(RECOVERY_MINUTES_MAX))}`),
    check('recovery_exercises_data_loss_range', sql`${t.dataLossMinutes} between 0 and ${sql.raw(String(RECOVERY_MINUTES_MAX))}`),
    // A result is recorded whole: when, by whom, the day it ran, whether it recovered and how it went, or none of these.
    check('recovery_exercises_recorded_whole', sql`num_nonnulls(${t.recordedAt}, ${t.recordedByName}, ${t.performedOn}, ${t.isRecovered}, ${t.result}) in (0, 5)`),
    index('recovery_exercises_plan_idx').on(t.planId),
  ],
);

/**
 * [104] An exit task of an outsourcing arrangement ([97]): an exit step, or returning or destroying the entity's data
 * (one per arrangement). Terminating an arrangement adds both when missing (T08). Open until a person records it done:
 * data disposal is done only with its method and evidence from the vault. Done means done.
 */
export const exitTasks = pgTable(
  'exit_tasks',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    arrangementId: uuid('arrangement_id').notNull(),
    kind: text('kind').$type<ExitTaskKind>().notNull(),
    title: text('title').notNull(),
    dueOn: date('due_on', {mode: 'string'}),
    status: text('status').$type<ExitTaskStatus>().notNull().default(EXIT_TASK_STATUS.open),
    disposalMethod: text('disposal_method').$type<DisposalMethod>(),
    evidenceId: uuid('evidence_id'),
    doneOn: date('done_on', {mode: 'string'}),
    doneByUserId: uuid('done_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    doneByName: text('done_by_name'),
    doneAt: timestamp('done_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('exit_tasks_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'exit_tasks_arrangement_fk', columns: [t.arrangementId, t.entityId, t.workspaceId], foreignColumns: [cimaArrangements.id, cimaArrangements.entityId, cimaArrangements.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'exit_tasks_evidence_fk', columns: [t.evidenceId, t.entityId, t.workspaceId], foreignColumns: [evidenceItems.id, evidenceItems.entityId, evidenceItems.workspaceId]}),
    check('exit_tasks_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('exit_tasks_kind_allowed', oneOf(t.kind, EXIT_TASK_KINDS)),
    check('exit_tasks_status_allowed', oneOf(t.status, EXIT_TASK_STATUSES)),
    check('exit_tasks_disposal_method_allowed', oneOf(t.disposalMethod, DISPOSAL_METHODS)),
    check('exit_tasks_done_whole', sql`(${t.status} = ${sql.raw(`'${EXIT_TASK_STATUS.done}'`)}) = (num_nonnulls(${t.doneOn}, ${t.doneByName}, ${t.doneAt}) = 3)`),
    check('exit_tasks_disposal_only_for_data', sql`${t.disposalMethod} is null or ${t.kind} = ${sql.raw(`'${EXIT_TASK_KIND.dataDisposal}'`)}`),
    check(
      'exit_tasks_disposal_done_has_evidence',
      sql`${t.status} <> ${sql.raw(`'${EXIT_TASK_STATUS.done}'`)} or ${t.kind} <> ${sql.raw(`'${EXIT_TASK_KIND.dataDisposal}'`)} or num_nonnulls(${t.disposalMethod}, ${t.evidenceId}) = 2`,
    ),
    uniqueIndex('exit_tasks_one_data_disposal').on(t.arrangementId).where(sql`${t.kind} = ${sql.raw(`'${EXIT_TASK_KIND.dataDisposal}'`)}`),
    index('exit_tasks_entity_idx').on(t.workspaceId, t.entityId),
  ],
);

/**
 * [106] A snapshot of a legal entity's nine inspection reports (spec F12, T12), kept as score_snapshots keep a score:
 * made once, never rewritten. What the reports say about the entity when it was made (its name, the as-of date, the
 * active pack version, the compliance owners) is kept here and in cima_report_snapshot_owners, and each report's register
 * as the CSV it generated, so a report made before an edit stays unchanged. A draft until someone other than whoever
 * generated it approves it; approving keeps each report's PDF as well. A trigger refuses every change to an approved
 * snapshot, every row added to it and every deletion but its legal entity's or workspace's; a draft may be deleted, as
 * removing a person's data does (drizzle/0052).
 */
export const cimaReportSnapshots = pgTable(
  'cima_report_snapshots',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    legalName: text('legal_name').notNull(),
    /** The day the reports describe, in the entity's time zone. */
    asOf: date('as_of', {mode: 'string'}).notNull(),
    /** The pack version active when it was made, whose clauses the reports cite; null: none was active, a gap. */
    packId: uuid('pack_id'),
    packVersion: integer('pack_version'),
    generatedByUserId: uuid('generated_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    generatedByName: text('generated_by_name').notNull(),
    generatedAt: timestamp('generated_at', {withTimezone: true}).notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {onDelete: 'set null'}),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_report_snapshots_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    foreignKey({name: 'cima_report_snapshots_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_report_snapshots_pack_fk', columns: [t.packId, t.entityId, t.workspaceId], foreignColumns: [controlPacks.id, controlPacks.entityId, controlPacks.workspaceId]}),
    check('cima_report_snapshots_pack_has_version', sql`(${t.packId} is null) = (${t.packVersion} is null)`),
    check('cima_report_snapshots_approval_complete', sql`num_nonnulls(${t.approvedByName}, ${t.approvedAt}) in (0, 2)`),
    index('cima_report_snapshots_entity_idx').on(t.workspaceId, t.entityId, t.generatedAt),
  ],
);

/** [106] The entity's compliance owners when a snapshot was made, by name, in the order its reports list them. */
export const cimaReportSnapshotOwners = pgTable(
  'cima_report_snapshot_owners',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    snapshotId: uuid('snapshot_id').notNull(),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_report_snapshot_owners_position_unique').on(t.snapshotId, t.position),
    foreignKey({name: 'cima_report_snapshot_owners_snapshot_fk', columns: [t.snapshotId, t.entityId, t.workspaceId], foreignColumns: [cimaReportSnapshots.id, cimaReportSnapshots.entityId, cimaReportSnapshots.workspaceId]}).onDelete('cascade'),
  ],
);

/**
 * [106] One report of a snapshot: its register as the CSV generated (the rows the PDF is drawn from) with its SHA-256 and
 * row count, and once the snapshot is approved, the PDF as approved with its SHA-256.
 */
export const cimaReportSnapshotFiles = pgTable(
  'cima_report_snapshot_files',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    snapshotId: uuid('snapshot_id').notNull(),
    reportKind: text('report_kind').$type<CimaReportKind>().notNull(),
    rowCount: integer('row_count').notNull(),
    csv: bytea('csv').notNull(),
    csvSha256: text('csv_sha256').notNull(),
    pdf: bytea('pdf'),
    pdfSha256: text('pdf_sha256'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_report_snapshot_files_kind_unique').on(t.snapshotId, t.reportKind),
    foreignKey({name: 'cima_report_snapshot_files_snapshot_fk', columns: [t.snapshotId, t.entityId, t.workspaceId], foreignColumns: [cimaReportSnapshots.id, cimaReportSnapshots.entityId, cimaReportSnapshots.workspaceId]}).onDelete('cascade'),
    check('cima_report_snapshot_files_kind_allowed', oneOf(t.reportKind, CIMA_REPORT_KINDS)),
    check('cima_report_snapshot_files_row_count', sql`${t.rowCount} >= 0`),
    check('cima_report_snapshot_files_csv_sha256_hex', sql`${t.csvSha256} ~ '^[0-9a-f]{64}$'`),
    check('cima_report_snapshot_files_pdf_sha256_hex', sql`${t.pdfSha256} ~ '^[0-9a-f]{64}$'`),
    check('cima_report_snapshot_files_pdf_has_sha256', sql`(${t.pdf} is null) = (${t.pdfSha256} is null)`),
  ],
);

/**
 * [106] An evidence version a snapshot's reports cite, every one, and whether it was usable when the snapshot was made (a
 * clean file whose bytes were kept, of a record not archived). The snapshot's bundle attaches only the usable ones, never a
 * later version; the manifest names the rest, and a usable one whose bytes are no longer kept, by its SHA-256.
 */
export const cimaReportSnapshotEvidence = pgTable(
  'cima_report_snapshot_evidence',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    snapshotId: uuid('snapshot_id').notNull(),
    evidenceVersionId: uuid('evidence_version_id').notNull(),
    isUsable: boolean('is_usable').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_report_snapshot_evidence_version_unique').on(t.snapshotId, t.evidenceVersionId),
    foreignKey({name: 'cima_report_snapshot_evidence_snapshot_fk', columns: [t.snapshotId, t.entityId, t.workspaceId], foreignColumns: [cimaReportSnapshots.id, cimaReportSnapshots.entityId, cimaReportSnapshots.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_report_snapshot_evidence_version_fk', columns: [t.evidenceVersionId, t.entityId, t.workspaceId], foreignColumns: [evidenceVersions.id, evidenceVersions.entityId, evidenceVersions.workspaceId]}).onDelete('cascade'),
  ],
);

/**
 * [106] A short-lived, single-use link to download a report or the bundle, of a snapshot or of the current state
 * (`snapshot_id` null), for the person or key that asked for it; only its token's hash is kept (as [95]'s evidence links).
 */
export const cimaReportDownloadLinks = pgTable(
  'cima_report_download_links',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    snapshotId: uuid('snapshot_id'),
    /** Null: every report, as the ZIP bundle. */
    reportKind: text('report_kind').$type<CimaReportKind>(),
    format: text('format').$type<ReportFormat>().notNull(),
    isRedacted: boolean('is_redacted').notNull().default(false),
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id').references(() => users.id, {onDelete: 'cascade'}),
    keyId: uuid('key_id'),
    expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
    usedAt: timestamp('used_at', {withTimezone: true}),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cima_report_download_links_token_hash_unique').on(t.tokenHash),
    foreignKey({name: 'cima_report_download_links_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    foreignKey({name: 'cima_report_download_links_snapshot_fk', columns: [t.snapshotId, t.entityId, t.workspaceId], foreignColumns: [cimaReportSnapshots.id, cimaReportSnapshots.entityId, cimaReportSnapshots.workspaceId]}).onDelete('cascade'),
    check('cima_report_download_links_one_holder', sql`num_nonnulls(${t.userId}, ${t.keyId}) = 1`),
    check('cima_report_download_links_kind_allowed', oneOf(t.reportKind, CIMA_REPORT_KINDS)),
    check('cima_report_download_links_format_allowed', oneOf(t.format, REPORT_FORMATS)),
    check('cima_report_download_links_bundle_is_zip', sql`(${t.format} = ${sql.raw(`'${REPORT_FORMAT.zip}'`)}) = (${t.reportKind} is null)`),
  ],
);

/**
 * [102] One dated task on a legal entity's CIMA calendar (spec F11): the record its date is read from (kind, source and
 * id; nothing else is copied) and the time zone its days are counted in. One row per record and due date, so concurrent
 * runs never make a second (S06); a date that moves closes this task and opens another. Escalated once overdue.
 */
export const cimaCalendarTasks = pgTable(
  'cima_calendar_tasks',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    kind: text('kind').$type<CalendarKind>().notNull(),
    sourceKind: text('source_kind').$type<CalendarSource>().notNull(),
    sourceId: uuid('source_id').notNull(),
    dueOn: date('due_on', {mode: 'string'}).notNull(),
    /** The entity's IANA time zone when the task was made: its due day and reminders are counted there. */
    timeZone: text('time_zone').notNull(),
    escalatedAt: timestamp('escalated_at', {withTimezone: true}),
    /** Set when its record no longer has this date: done, moved, removed or switched off. */
    closedAt: timestamp('closed_at', {withTimezone: true}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_calendar_tasks_id_entity_workspace_unique').on(t.id, t.entityId, t.workspaceId),
    unique('cima_calendar_tasks_source_due_unique').on(t.entityId, t.sourceKind, t.sourceId, t.dueOn),
    foreignKey({name: 'cima_calendar_tasks_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    check('cima_calendar_tasks_kind_allowed', oneOf(t.kind, CALENDAR_KINDS)),
    check('cima_calendar_tasks_source_kind_allowed', oneOf(t.sourceKind, CALENDAR_SOURCES)),
    check('cima_calendar_tasks_time_zone_not_blank', sql`btrim(${t.timeZone}) <> ''`),
    index('cima_calendar_tasks_open_idx').on(t.workspaceId, t.entityId, t.closedAt),
  ],
);

/**
 * [102] AC4: one reminder (days before the due day) or escalation (the day after it) of a calendar task to one person,
 * and its delivery log: claimed, sent, failed with the error's name and a wait (1, 2, 4, 8 hours, as notice alerts), or
 * skipped with the reason. Unique per task, recipient and offset, so retries and concurrent runs never send it twice.
 */
export const cimaCalendarReminders = pgTable(
  'cima_calendar_reminders',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    taskId: uuid('task_id').notNull(),
    recipientUserId: uuid('recipient_user_id').references(() => users.id, {onDelete: 'set null'}),
    kind: text('kind').$type<CalendarReminderKind>().notNull(),
    offsetDays: integer('offset_days').notNull(),
    status: text('status').$type<DeliveryStatus>().notNull().default(DELIVERY_STATUS.pending),
    attempts: integer('attempts').notNull().default(0),
    claimedAt: timestamp('claimed_at', {withTimezone: true}),
    nextAttemptAt: timestamp('next_attempt_at', {withTimezone: true}),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', {withTimezone: true}),
    /** Which email backend took it: `sink` means recorded only, never delivered (no provider set up yet). */
    provider: text('provider').$type<EmailProvider>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cima_calendar_reminders_task_recipient_offset_unique').on(t.taskId, t.recipientUserId, t.offsetDays),
    foreignKey({name: 'cima_calendar_reminders_task_fk', columns: [t.taskId, t.entityId, t.workspaceId], foreignColumns: [cimaCalendarTasks.id, cimaCalendarTasks.entityId, cimaCalendarTasks.workspaceId]}).onDelete('cascade'),
    check('cima_calendar_reminders_kind_allowed', oneOf(t.kind, CALENDAR_REMINDER_KINDS)),
    check('cima_calendar_reminders_kind_offset', sql`(${t.kind} = ${sql.raw(`'${CALENDAR_REMINDER_KIND.escalation}'`)}) = (${t.offsetDays} < 0)`),
    check('cima_calendar_reminders_status_allowed', oneOf(t.status, DELIVERY_STATUSES)),
    check('cima_calendar_reminders_error_length', sql`char_length(${t.lastError}) <= ${sql.raw(String(DELIVERY_ERROR_MAX_LENGTH))}`),
    check('cima_calendar_reminders_provider_allowed', oneOf(t.provider, EMAIL_PROVIDERS)),
    index('cima_calendar_reminders_status_idx').on(t.workspaceId, t.status),
  ],
);

/**
 * [102] How many days before a calendar task's due day its reminders fall, per legal entity (F11: configurable). No rows:
 * the notice alerts' 90/60/30. Contract notices keep [98]'s own offsets (`cimaContractReminderOffsets`). One row per offset.
 */
export const cimaCalendarReminderOffsets = pgTable(
  'cima_calendar_reminder_offsets',
  {
    id: id(),
    workspaceId: workspaceId(),
    entityId: uuid('entity_id').notNull(),
    offsetDays: integer('offset_days').notNull(),
  },
  (t) => [
    foreignKey({name: 'cima_calendar_reminder_offsets_entity_fk', columns: [t.entityId, t.workspaceId], foreignColumns: [legalEntities.id, legalEntities.workspaceId]}).onDelete('cascade'),
    unique('cima_calendar_reminder_offsets_unique').on(t.entityId, t.offsetDays),
    check('cima_calendar_reminder_offsets_range', between(t.offsetDays, 1, CALENDAR_REMINDER_MAX_DAYS)),
  ],
);
