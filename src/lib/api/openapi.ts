import {
  CALENDAR_ESCALATION_WINDOW_DAYS,
  CALENDAR_KINDS,
  CALENDAR_RECIPIENTS,
  CALENDAR_RECURRENCES,
  CALENDAR_REMINDER_KINDS,
  CALENDAR_REMINDER_MAX_DAYS,
  CALENDAR_REMINDERS_MAX,
  CALENDAR_SOURCES,
  CALENDAR_STATES,
  CIMA_SOURCE,
} from '@/lib/constants';
import {
  CIMA_INCIDENT_AFFECTED_KINDS,
  CIMA_INCIDENT_CHECK_STATUSES,
  CIMA_INCIDENT_CHECKS,
  CIMA_INCIDENT_CORRECTION_FIELDS,
  CIMA_INCIDENT_MATERIALITIES,
  CIMA_INCIDENT_SEVERITIES,
  NOTIFICATION_CLOCKS,
  NOTIFICATION_KINDS,
  NOTIFICATION_METHODS,
  NOTIFICATION_STATUSES,
  AGENT_DECISIONS,
  AGENT_NAME_MAX_LENGTH,
  AGENT_PICKUP_STATUSES,
  AGENT_SESSION_MINUTES,
  ADVISORY_ID_MAX_LENGTH,
  ADVISORY_SEVERITIES,
  NOT_AFFECTED_REASON_MAX_LENGTH,
  NOT_AFFECTED_REASON_MIN_LENGTH,
  API_KEY_NAME_MAX_LENGTH,
  API_KEY_SCOPES,
  API_KEY_STATUSES,
  API_QUERY,
  DISCOVERY_MAX_REPOSITORIES,
  MCP_ACCEPT,
  MCP_PATH,
  MCP_REQUEST_MAX_BYTES,
  MCP_TOOL,
  ONBOARDING_STEPS,
  DELIVERY_RETENTION_YEARS,
  WORKSPACE_CREATE_RATE_LIMIT,
  WORKSPACE_CREATE_RATE_LIMIT_TOTAL,
  INVITATION_RATE_LIMIT,
  COGNITO_SIGNED_IN_AS_MINUTES,
  WORKSPACE_NAME_MAX_LENGTH,
  INVITATION_DAYS,
  ZIP_CONTENT_TYPE,
  ICON_CACHE_CONTROL,
  ICON_FAILURES,
  ICON_TYPES,
  SVG_ICON_CSP,
  WEBSITE_URL_MAX_LENGTH,
  SOURCE_PROVIDERS,
  DISCOVERY_MAX_ADD,
  DISCOVERY_SOURCES,
  CANDIDATE_LEFT_OUT_REASON,
  ENTRA_SECRET_MAX_LENGTH,
  ENTRA_SIGN_IN_WINDOW_DAYS,
  MANIFEST_FILES,
  LOCKFILES,
  CHECK_READ_STATUSES,
  GITHUB_DEPLOY_READS,
  CHECK_NOTICES_STATUSES,
  STORED_VERSIONS_ORIGINS,
  RELATIONSHIP_TARGETS,
  RELATIONSHIP_VERIFICATIONS,
  BYTES_PER_MB,
  APP_CRITICALITIES,
  APP_ENVIRONMENTS,
  APP_KINDS,
  APP_STATE,
  APP_STATES,
  ACTION_NOTE_MAX_LENGTH,
  AUDIT_ACTION,
  AUDIT_ACTIONS,
  APP_CSV_COLUMNS,
  PORTFOLIO_CSV_COLUMNS,
  APP_CSV_REQUIRED,
  AUDIT_PAGE_MAX,
  CSV_IMPORT_MAX_BYTES,
  CSV_IMPORT_MAX_ROWS,
  IMPORT_ROW_ACTIONS,
  ON_DUPLICATES,
  DEFAULT_HISTORY_PERIOD,
  HISTORY_CHANGES,
  HISTORY_MAX_DAYS,
  HISTORY_PERIODS,
  AUDIT_SUBJECTS,
  MATCH_CONFIDENCES,
  MATCH_STATUSES,
  NOTICE_CATEGORIES,
  NOTICE_ORIGINS,
  NOTICE_SEVERITIES,
  NOTICE_SOURCES,
  NOTICE_SUMMARY_MAX_LENGTH,
  NOTICE_TITLE_MAX_LENGTH,
  ENTERED_NOTICE_APPS_MAX,
  ENTERED_NOTICE_CATEGORIES,
  ENTERED_NOTICE_SEVERITIES,
  ENTERED_NOTICE_URL_MAX_LENGTH,
  NOTICE_STATES,
  APP_SORTS,
  DEPENDENCY_CHECK_ERRORS,
  END_OF_SUPPORT_SOON_DAYS,
  END_OF_SUPPORT_SOURCES,
  HOSTING_MAX_INCIDENTS,
  HOSTING_NAME_MAX_LENGTH,
  HOSTING_POINTS,
  HOSTING_VERSION_MAX_LENGTH,
  MONITORING_FOLLOW_UP_BUDGET_MS,
  MONITORING_SOURCE_STATUSES,
  CODE_LINK_APPS_NAMED,
  CONNECTED_SOURCE_KINDS,
  SOURCE_SYNC_STATUSES,
  DEPENDENCY_IMPORT_MAX_BYTES,
  DEPENDENCY_NAME_MAX_LENGTH,
  DEPENDENCY_VERSION_MAX_LENGTH,
  DEPENDENCY_SOURCES,
  HEALTH_ATTENTION_BELOW,
  HEALTH_CRITICAL_BELOW,
  HEALTH_DIMENSION,
  HEALTH_DIMENSIONS,
  HEALTH_MAX_SCORE,
  HEALTH_STATUSES,
  CONTRACT_DECISIONS,
  DELIVERY_STATUSES,
  EMAIL_PROVIDERS,
  CONTRACT_DECISION_NOTE_MAX_LENGTH,
  CONTRACT_NOTICE_PERIOD_MAX_DAYS,
  SCORING_VERSIONS,
  SCORE_CAUSES,
  MEMBER_ROLES,
  SIGN_IN_ERRORS,
  FREE_PLAN_LIMIT,
  PLAN_LIMIT_ERRORS,
  PLANS,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SCORING_APPROVAL_NOTE_MAX_LENGTH,
  RANGE_VERSION_POINTS,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_TTL_HOURS,
  INCIDENT_IMPACTS,
  INCIDENT_SCOPES,
  NOTICE_ALERT_STATUSES,
  NOTICE_WINDOW_MAX_DAYS,
  PERSON_STATUS,
  PERSON_STATUSES,
  REPOSITORY_URL_MAX_LENGTH,
  ACCESS_CSV_COLUMNS,
  ACCESS_CSV_REQUIRED,
  ACCESS_NOTE_MAX_LENGTH,
  ACCESS_SOURCES,
  HAND_OVER_ITEMS,
  API_KEY_PURPOSES,
  CHANGE_KINDS,
  PACKAGE_CHANGE_KINDS,
  CHECK_NOW_DEADLINE_MS,
  DEPLOYS_ARE_TRUTH_DAYS,
  REPOSITORY_FIXES,
  AZURE_RESOURCE_KINDS,
  AZURE_UNLINKED_SHOWN,
  CHANGES_WINDOW_DAYS,
  DEPLOY_FIELD_MAX_LENGTH,
  DEPLOY_REPORT_MAX_BYTES,
  DEPLOY_COMPONENT_DEFAULT,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  DEPLOY_REPORT_MAX_PACKAGES,
  DEPLOY_HISTORY_PAGE_DEFAULT,
  DEPLOY_HISTORY_PAGE_MAX,
  DEPLOY_REPORT_FACTS_MAX,
  LAST_DEPLOYED_MAX_ENVIRONMENTS,
  PACKAGE_ECOSYSTEMS,
  PROPOSAL_DECISIONS,
  PROPOSAL_KINDS,
  PROPOSAL_STATUSES,
  SYNC_SOURCES,
  BYTES_PER_KB,
  DAILY_JOB_NOT_REACHED,
  DAILY_JOB_PART_FAILED,
  DAILY_JOB_SCOPE,
  SOURCE_NOT_READ,
  STACK_CHECK_DAILY_LIMIT_PER_ADDRESS,
  STACK_CHECK_FINDINGS,
  STACK_CHECK_INPUT_MAX_BYTES,
  STACK_CHECK_MAX_PACKAGES,
  STACK_CHECK_NODE_ENGINE,
  STACK_CHECK_RESULT_DAYS,
  STACK_CHECK_SPEC_KINDS,
  SHARE_LINK_DEFAULT_DAYS,
  SHARE_LINK_MAX_DAYS,
  SHARE_VIEW_RATE_LIMIT,
  DEFAULT_ENTITY_TIME_ZONE,
  ENTITY_CONTACTS_MAX,
  ENTITY_RISK_PROFILES,
  ENTITY_ROLES,
  ASSET_CSV_COLUMNS,
  ASSET_CSV_ONLY_COLUMNS,
  ASSET_GAPS,
  ASSET_LIFECYCLES,
  ASSET_LINK_MAX_LENGTH,
  BUSINESS_FUNCTION_MAX_LENGTH,
  DATA_CLASSIFICATIONS,
  EVIDENCE_LABEL_MAX_LENGTH,
  INVENTORY_TEXT_MAX_LENGTH,
  ORPHAN_REASONS,
  RECOVERY_HOURS_MAX,
  GOVERNING_BODY_MAX_LENGTH,
  LEGAL_NAME_MAX_LENGTH,
  LICENCE_TYPES,
  APPLICABILITIES,
  CONTROL_CADENCES,
  CONTROL_COVERAGES,
  CONTROL_RATIONALE_MAX_LENGTH,
  CONTROL_STATUSES,
  EVIDENCE_STATE,
  EVIDENCE_DOWNLOAD_LINK_MS,
  EVIDENCE_DOWNLOAD_RATE_LIMIT,
  EVIDENCE_FILE_EXTENSIONS,
  EVIDENCE_FILE_MAX_BYTES,
  EVIDENCE_GAPS,
  EVIDENCE_KINDS,
  EVIDENCE_LINKS_MAX,
  EVIDENCE_RATE_WINDOW_MS,
  EVIDENCE_TEXT_MAX_LENGTH,
  EVIDENCE_TITLE_MAX_LENGTH,
  EVIDENCE_UPLOAD_RATE_LIMIT,
  FINDING_CLOSURES,
  FINDING_GAPS,
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  OCTET_STREAM,
  RETENTION_MEASURES,
  RETENTION_MONTHS_MAX,
  RETEST_RESULTS,
  SCAN_STATUSES,
  OBLIGATION_TYPES,
  PACK_CHANGES,
  PACK_KEYS,
  PACK_REVIEW_NOTE_MAX_LENGTH,
  PACK_STATUSES,
  SOURCE_CLASSIFICATIONS,
  REGULATED_STATUSES,
  ARRANGEMENT_COUNTRIES_MAX,
  ARRANGEMENT_CRITICALITIES,
  ARRANGEMENT_GAPS,
  ARRANGEMENT_OPEN_STATUSES,
  ARRANGEMENT_STATUSES,
  DUE_DILIGENCE_STATUSES,
  MATERIALITIES,
  PROVIDER_APPS_MAX,
  PROVIDER_CSV_COLUMNS,
  PROVIDER_NAME_MAX_LENGTH,
  PROVIDER_SUGGESTION_SOURCES,
  PROVIDER_TEXT_MAX_LENGTH,
  PROVIDER_URL_MAX_LENGTH,
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_RESULTS,
  EXCEPTION_STATUSES,
  REVIEW_MONTHS_MAX,
  REVIEW_MONTHS_MIN,
  RISK_GAPS,
  RISK_RATING_MAX,
  RISK_RATING_MIN,
  RISK_SCORE_MAX,
  RISK_TEXT_MAX_LENGTH,
  RISK_TITLE_MAX_LENGTH,
  RISK_TREATMENTS,
  TOLERANCE_APPROVAL_MAX_LENGTH,
  AGREEMENT_ARRANGEMENTS_MAX,
  AGREEMENT_GAPS,
  AGREEMENT_TEXT_MAX_LENGTH,
  AGREEMENT_TITLE_MAX_LENGTH,
  CLAUSE_GAPS,
  CLAUSE_SOURCES,
  CLAUSE_STATUSES,
  CONTRACT_CLAUSES,
  CONTRACT_REMINDER_MAX_DAYS,
  CONTRACT_REMINDERS_MAX,
  OBLIGATION_STATUS,
  OBLIGATION_STATUSES,
  RENEWAL_TYPES,
  CONTINUITY_GAPS,
  CONTINUITY_LINKS_MAX,
  CONTINUITY_TEXT_MAX_LENGTH,
  CONTINUITY_TITLE_MAX_LENGTH,
  DISPOSAL_METHODS,
  EXERCISE_RESULTS,
  EXIT_TASK_KINDS,
  EXIT_TASK_STATUSES,
  RECOVERY_MINUTES_MAX,
  CADENCE_BASES,
  NOTICE_REMEDIATION_GAPS,
  SECURITY_AREAS,
  SECURITY_CADENCE_MONTHS_MAX,
  SECURITY_CSV_COLUMNS,
  SECURITY_CSV_REQUIRED,
  SECURITY_RESULTS,
  SECURITY_ROW_ACTIONS,
  SECURITY_TASK_GAPS,
  SECURITY_TASK_STATES,
  SOURCE_HOST_MAX_LENGTH,
  SOURCE_HOST_PATTERN,
} from '@/lib/constants';
import {
  ASSESSMENT_CYCLE_STATES,
  ASSESSMENT_DOCUMENT_PURPOSES,
  ASSESSMENT_DOCUMENTS_MAX,
  ASSESSMENT_GAPS,
  ASSESSMENT_PERSONNEL_MAX,
  ASSESSMENT_STATUSES,
  ASSESSMENT_TEXT_MAX_LENGTH,
  ATTESTATION_RESULTS,
  BOARD_ACTION_GAPS,
  BOARD_ACTION_STATUSES,
  BOARD_TITLE_MAX_LENGTH,
} from '@/lib/constants';
import {INDIRECT_VIA_MAX} from '@/lib/constants';
import {
  CIMA_REPORT_KINDS,
  CSV_CONTENT_TYPE,
  PDF_CONTENT_TYPE,
  REPORT_DOWNLOAD_LINK_MS,
  REPORT_EXPORT_RATE_LIMIT,
  REPORT_FLAG_ON,
  REPORT_FORMATS,
  REPORT_PDF_ROWS_MAX,
  REPORT_RATE_WINDOW_MS,
  REPORT_STATUSES,
} from '@/lib/constants';
import {
  MS_PER_SECOND,
  SCANNER_CHECK_PATH,
  APP_VERSION_PATH,
  SCANNER_CHECK_RATE_LIMIT,
  SCANNER_CHECK_RATE_WINDOW_MS,
  SCANNER_CHECK_RUNNING_RETRY_SECONDS,
  SCANNER_CHECK_STATUSES,
  SCANNER_SIGNATURES_RELOAD_DAYS,
  SCANNER_SIGNATURES_STALE_DAYS,
} from '@/lib/constants';

/**
 * Hand-written OpenAPI 3.1 document for every route in `src/app/api/`.
 * `src/app/api/api.test.ts` checks each real response against these schemas
 * and that every route file is listed here, so the two cannot drift apart.
 */

type Schema = Record<string, unknown>;

const ref = (name: string): Schema => ({$ref: `#/components/schemas/${name}`});
const nullable = (type: string, extra: Schema = {}): Schema => ({type: [type, 'null'], ...extra});
const text: Schema = {type: 'string'};
const id: Schema = {type: 'string', format: 'uuid'};
const day: Schema = {type: 'string', format: 'date'};
const timestamp: Schema = {type: 'string', format: 'date-time'};
/** [89] A JSON-RPC 2.0 body is one message (an object) or a batch (an array). */
const jsonRpcTypes = ['object', 'array'];

/** A response object with these required keys and nothing else. */
function strict(properties: Record<string, Schema>, optional: string[] = []): Schema {
  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
    properties,
  };
}

/** A request body: every key optional unless listed. */
function input(properties: Record<string, Schema>, required: string[] = []): Schema {
  return {type: 'object', required, properties};
}

function json(schema: Schema, description: string) {
  return {description, content: {'application/json': {schema}}};
}

const errors = {
  400: json(ref('Error'), 'Invalid input, missing Idempotency-Key, or a duplicate name/email'),
  401: json(ref('Error'), 'Missing, unknown, revoked or expired API key'),
  403: json(ref('Error'), 'API key is valid but not scoped for this action'),
  404: json(ref('Error'), 'Unknown id, malformed id, or an id from another workspace'),
  422: json(ref('Error'), 'Idempotency-Key already used for a different request'),
  500: json(ref('Error'), 'Unexpected error (details are logged by error code only)'),
};
/** [86] Something changed what the request was about meanwhile (a resource linked to another app): nothing was written. */
const conflict = json(ref('Error'), 'What the request was about changed meanwhile; nothing was written');

/** [83] A 403 that is either a scope refusal (no code) or a free workspace at its limit (`code`: which limit). */
const planLimited = json(
  strict({error: text, code: {type: 'string', enum: [...PLAN_LIMIT_ERRORS]}}, ['code']),
  `API key not scoped for this action, or the free plan's limit is reached (${FREE_PLAN_LIMIT.apps} active applications, ${FREE_PLAN_LIMIT.sources} connected source): code says which; nothing was written`,
);
const errorsAtPlanLimit = {...errors, 403: planLimited};

/** [110] A source the daily job call's deadline stopped: it keeps what it had. */
const notRead = {const: SOURCE_NOT_READ, description: 'The call\'s deadline stopped this read; it keeps what it had'};

/**
 * [110] A daily job call's 200 and 500: the route's own answer for the caller's workspace; or, for the operator's job
 * credential (the bearer equal to the server's APP_REGISTER_API_KEY), `scope: all` and every workspace's answer by id
 * only, and 500 when any workspace failed (the others still ran) or was not reached before the call's deadline.
 */
function dailyJob(answer: Schema, description: string) {
  const everyWorkspace = strict({
    scope: {const: DAILY_JOB_SCOPE.all, description: 'Ran for every workspace. An answer without scope ran for the caller\'s own workspace only'},
    workspaceCount: {...count, description: 'How many workspaces it ran for'},
    workspaces: {
      type: 'array',
      description:
        'One entry per workspace, by id only, in the order the call took them: for the sources sync and the health refresh, least recently read or checked first (never first; nothing to read last in the sync, nothing to check first in the health refresh); oldest first otherwise',
      items: {
        oneOf: [
          strict({workspaceId: id, isOk: {const: true}, answer}),
          strict({
            workspaceId: id,
            isOk: {const: false},
            status: {type: 'integer', description: 'The status this workspace\'s own call would have answered; 503 when it was not reached'},
            error: {
              ...text,
              description: `The error's name, logged with the workspace id and error code; ${DAILY_JOB_NOT_REACHED} when the call's deadline came before this workspace's turn or stopped part of its work`,
            },
            message: {...text, description: 'What this workspace\'s own call would have answered as `error` (Internal error for an unexpected one), or what the deadline stopped'},
          }),
          strict({
            workspaceId: id,
            isOk: {const: false},
            status: {type: 'integer', description: '500: part of the work failed while the rest ran'},
            error: {const: DAILY_JOB_PART_FAILED},
            message: {...text, description: 'Which counts of failed parts are above 0, by path (e.g. calendar.errors)'},
            answer,
          }),
        ],
      },
    },
  });
  return {
    200: json({oneOf: [answer, everyWorkspace]}, `${description}; the operator's job credential gets every workspace's answer`),
    500: json({oneOf: [ref('Error'), everyWorkspace]}, 'Unexpected error; for the operator\'s job credential, a workspace failed or was not reached, and the others still ran'),
  };
}

const mcpMessage = ref('McpMessage');

const pathId = (name: string, description: string) => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: {type: 'string'},
});

const idempotencyKey = {
  name: 'Idempotency-Key',
  in: 'header',
  required: true,
  description:
    `Any unique string (a UUID is ideal), 1–${IDEMPOTENCY_KEY_MAX_LENGTH} characters. ` +
    `Repeating a request with the same key and the same body within ${IDEMPOTENCY_KEY_TTL_HOURS} hours does not run it again: ` +
    `a replay returns the same status and the resource's current state (404 if it has been deleted since). ` +
    `An import replays the counts of its first run.`,
  schema: {type: 'string', minLength: 1, maxLength: IDEMPOTENCY_KEY_MAX_LENGTH},
};

const appFields = {
  name: text,
  kind: {type: 'string', enum: [...APP_KINDS]},
  category: nullable('string'),
  vendor: nullable('string'),
  description: nullable('string'),
  renewalDate: nullable('string', {format: 'date'}),
  noticeDeadline: nullable('string', {format: 'date'}),
  billingCycle: nullable('string'),
  costCents: nullable('integer', {minimum: 0}),
  runtimeLocation: nullable('string'),
  dataAndKeys: nullable('string'),
  whatBreaksIfStopped: nullable('string'),
  criticality: {type: ['string', 'null'], enum: [...APP_CRITICALITIES, null], description: 'Business criticality; null until set'},
  repositoryUrl: nullable('string', {format: 'uri', maxLength: REPOSITORY_URL_MAX_LENGTH, description: 'https:// only'}),
  websiteUrl: nullable('string', {
    format: 'uri',
    maxLength: WEBSITE_URL_MAX_LENGTH,
    description: "[80] The application's own website, http:// or https://. Setting or changing it fetches its icon (see /api/apps/{id}/icon)",
  }),
};

/** [85] One fact in the change log, as `GET /api/changes` lists it. */
const changeFactProperties: Record<string, Schema> = {
  id,
  app: strict({id, name: text}),
  source: {type: 'string', enum: [...SYNC_SOURCES]},
  sourceLabel: text,
  kind: {type: 'string', enum: [...CHANGE_KINDS]},
  subject: {...text, description: 'A package name'},
  fromValue: nullable('string'),
  toValue: nullable('string'),
  buildId: nullable('string'),
  environment: nullable('string'),
  occurredAt: timestamp,
};

const environments: Schema = {type: 'array', items: {type: 'string', enum: [...APP_ENVIRONMENTS]}, uniqueItems: true};

const personRef = strict({id, name: text});

/** [93] A legal entity's profile fields, as a request sends them. */
const entityProfileInput = {
  legalName: {type: 'string', minLength: 1, maxLength: LEGAL_NAME_MAX_LENGTH},
  licenceType: {type: 'string', enum: [...LICENCE_TYPES]},
  regulatedStatus: {type: ['string', 'null'], enum: [...REGULATED_STATUSES, null], description: 'Null (or left out) until known: shown as a gap'},
  timeZone: {...text, description: `An IANA time zone; ${DEFAULT_ENTITY_TIME_ZONE} when left out`},
  riskProfile: {type: ['string', 'null'], enum: [...ENTITY_RISK_PROFILES, null], description: 'Null (or left out) until known: shown as a gap'},
  governingBody: {...nullable('string', {maxLength: GOVERNING_BODY_MAX_LENGTH}), description: 'One line, such as "Board of directors"'},
  reportingContactIds: {type: 'array', items: id, maxItems: ENTITY_CONTACTS_MAX, description: 'Active people from People'},
};
/** [93] A route about one legal entity: anyone with a role that allows it, or a tenant admin; no role reads as an unknown id. */
/** [96] The CIMA facts an entity records about one asset; null (or left out) is a gap. */
const assetFactInput = {
  businessFunction: {...nullable('string'), maxLength: BUSINESS_FUNCTION_MAX_LENGTH},
  lifecycle: {type: ['string', 'null'], enum: [...ASSET_LIFECYCLES, null]},
  dataClassification: {type: ['string', 'null'], enum: [...DATA_CLASSIFICATIONS, null]},
  rtoHours: {type: ['integer', 'null'], minimum: 0, maximum: RECOVERY_HOURS_MAX, description: 'Recovery time objective, in hours'},
  rpoHours: {type: ['integer', 'null'], minimum: 0, maximum: RECOVERY_HOURS_MAX, description: 'Recovery point objective, in hours'},
  lastReviewedOn: nullable('string', {format: 'date'}),
  inventorySystem: {...nullable('string'), maxLength: INVENTORY_TEXT_MAX_LENGTH, description: 'The outside inventory that also lists the item'},
  inventoryRef: {...nullable('string'), maxLength: INVENTORY_TEXT_MAX_LENGTH, description: 'Its id in that inventory'},
  inventoryUrl: {...nullable('string'), maxLength: ASSET_LINK_MAX_LENGTH, description: 'An http(s) link to it there'},
};

/** [100] A CIMA incident as the list shows it; the incident adds what was recorded on it. */
const incidentSummaryProperties: Record<string, Schema> = {
  id,
  entityId: id,
  title: text,
  discoveredAt: {...timestamp, description: 'The original discovery time, kept as first recorded'},
  correctedDiscoveredAt: {...nullable('string', {format: 'date-time'}), description: 'The earliest discovery time any correction gave'},
  clockStartAt: {...timestamp, description: 'When the clock started: the earliest of the original and every correction'},
  deadline: {...timestamp, description: '72 hours after the clock started: the outer limit of R1v2 8.1, not a waiting period'},
  severity: {type: 'string', enum: [...CIMA_INCIDENT_SEVERITIES]},
  materiality: {type: 'string', enum: [...CIMA_INCIDENT_MATERIALITIES]},
  needsUrgentReview: {type: 'boolean', description: 'Severity or materiality unknown: review urgently and consult CIMA (R1v2 8.2)'},
  clock: {type: 'string', enum: [...NOTIFICATION_CLOCKS]},
  owner: {oneOf: [personRef, {type: 'null'}], description: 'From People, by name only'},
  alertedAt: {...nullable('string', {format: 'date-time'}), description: 'When the immediate alert email went to the compliance owners'},
  missedAt: {...nullable('string', {format: 'date-time'}), description: 'When it was reclassified not material after its limit had passed with nothing sent: it stays overdue'},
  closedAt: nullable('string', {format: 'date-time'}),
};

/** [100] What recording or changing an incident takes. */
const incidentInput: Record<string, Schema> = {
  title: text,
  discoveredAt: {...text, description: "A wall-clock time in the entity's time zone (2026-12-01T10:00), with no offset"},
  severity: {type: 'string', enum: [...CIMA_INCIDENT_SEVERITIES]},
  materiality: {type: 'string', enum: [...CIMA_INCIDENT_MATERIALITIES]},
  impact: text,
  ownerPersonId: nullable('string', {format: 'uuid'}),
  affected: {type: 'array', items: input({kind: {type: 'string', enum: [...CIMA_INCIDENT_AFFECTED_KINDS]}, appId: id, name: text}, ['kind'])},
  checks: input(Object.fromEntries(CIMA_INCIDENT_CHECKS.map((check) => [check, input({status: {type: 'string', enum: [...CIMA_INCIDENT_CHECK_STATUSES]}, note: text}, ['status'])]))),
};

/** [95] The entity's controls a record links to. [105] Never a control of a preview pack: a proposal, not in force (400). */
const CONTROL_IDS = {type: 'array', items: id, maxItems: EVIDENCE_LINKS_MAX, description: "The entity's in-force controls; a control of a preview pack is a 400"};

/** [95] The fields of evidence a caller sets on add or change. */
const evidenceInput = {
  title: {type: 'string', minLength: 1, maxLength: EVIDENCE_TITLE_MAX_LENGTH},
  source: {...nullable('string'), maxLength: EVIDENCE_TEXT_MAX_LENGTH},
  scope: {...nullable('string'), maxLength: EVIDENCE_TEXT_MAX_LENGTH},
  ownerUserId: {...nullable('string'), format: 'uuid'},
  classification: {type: ['string', 'null'], enum: [...DATA_CLASSIFICATIONS, null]},
  controlIds: CONTROL_IDS,
  assetIds: {type: 'array', items: id, maxItems: EVIDENCE_LINKS_MAX},
};

/** [95] The fields of a finding a caller sets on open or change. */
const findingInput = {
  title: {type: 'string', minLength: 1, maxLength: EVIDENCE_TITLE_MAX_LENGTH},
  severity: {type: 'string', enum: [...FINDING_SEVERITIES]},
  source: {type: 'string', minLength: 1, maxLength: EVIDENCE_TEXT_MAX_LENGTH},
  action: {...nullable('string'), maxLength: EVIDENCE_TEXT_MAX_LENGTH},
  ownerUserId: {...nullable('string'), format: 'uuid'},
  dueOn: nullable('string', {format: 'date'}),
  controlIds: CONTROL_IDS,
};

/** [101] An attestation, a board action and a board decision, as the assessment register answers them. */
const evidenceStates = {type: 'string', enum: Object.values(EVIDENCE_STATE)};
const attestation = strict({
  controlRef: text,
  result: {type: 'string', enum: [...ATTESTATION_RESULTS]},
  note: nullable('string'),
  evidenceState: {...evidenceStates, description: "The control's evidence when it was attested"},
  isEvidenceReviewed: {type: 'boolean'},
  needsReattest: {type: 'boolean', description: 'The control changed in a newer pack version: attest it again, this result no longer counts'},
  attestedByUserId: nullable('string', {format: 'uuid'}),
  attestedByName: text,
  attestedAt: timestamp,
});
const boardAction = strict({
  id,
  decisionId: id,
  title: text,
  owner: {oneOf: [strict({id, name: text}), {type: 'null'}], description: 'Null when nobody is accountable: a gap'},
  dueOn: nullable('string', {format: 'date'}),
  status: {type: 'string', enum: [...BOARD_ACTION_STATUSES]},
  isOpen: {type: 'boolean', description: 'Open until verified: a completed action still counts as open'},
  completionNote: nullable('string'),
  completedByUserId: nullable('string', {format: 'uuid'}),
  completedByName: nullable('string'),
  completedAt: nullable('string', {format: 'date-time'}),
  verifiedByName: nullable('string'),
  verifiedAt: nullable('string', {format: 'date-time'}),
  gaps: {type: 'array', items: {type: 'string', enum: [...BOARD_ACTION_GAPS]}},
});
/** [104] The fields of a continuity plan a caller sets on add or change. */
const continuityPlanInput = {
  title: {type: 'string', minLength: 1, maxLength: CONTINUITY_TITLE_MAX_LENGTH},
  scope: {...nullable('string'), maxLength: CONTINUITY_TEXT_MAX_LENGTH},
  ownerUserId: {...nullable('string'), format: 'uuid'},
  planEvidenceId: {...nullable('string'), format: 'uuid', description: 'The plan document: evidence of this entity'},
  backups: {...nullable('string'), maxLength: CONTINUITY_TEXT_MAX_LENGTH, description: 'How the apps are backed up: what, how often and where'},
  backupEvidenceId: {...nullable('string'), format: 'uuid'},
  assetIds: {type: 'array', items: id, maxItems: CONTINUITY_LINKS_MAX, description: 'Assets of this entity (critical apps); replaces the list'},
  providerIds: {type: 'array', items: id, maxItems: CONTINUITY_LINKS_MAX, description: 'Providers of this entity; replaces the list'},
};
/**
 * [104] A link to evidence of the entity, by its title; null when none: a gap. A recorded exercise or a done exit task
 * keeps its link once the evidence is archived (`isArchived`); a plan's own fields are null once it is.
 */
const evidenceRef = {oneOf: [strict({id, title: text, isArchived: {type: 'boolean'}}), {type: 'null'}]};
/** [104] What no plan covers: unknown criticality or materiality is listed too, marked so. */
const uncoveredRef = strict({id, name: text, isUnknown: {type: 'boolean', description: 'Its criticality or materiality was never recorded: a gap, never a pass'}});
const minutes = {...nullable('integer'), minimum: 0, maximum: RECOVERY_MINUTES_MAX};
const exerciseResult = {type: ['string', 'null'], enum: [...EXERCISE_RESULTS, null]};

const entityErrors = {
  ...errors,
  403: json(ref('Error'), 'Your role on this legal entity does not allow that, an Admin-only change by a Member, an AI agent, or a restricted API key'),
  404: json(ref('Error'), 'Unknown id, an id from another workspace, or a legal entity you hold no role on'),
};

/** [98] A contract agreement's terms, as a request sends them; a value left out is unknown, a gap. */
const agreementNote = nullable('string', {maxLength: AGREEMENT_TEXT_MAX_LENGTH});
const agreementTerms = {
  reference: nullable('string', {maxLength: AGREEMENT_TITLE_MAX_LENGTH}),
  startsOn: nullable('string', {format: 'date'}),
  endsOn: {...nullable('string', {format: 'date'}), description: 'When it expires or renews; on or after the start date'},
  renewalType: {type: ['string', 'null'], enum: [...RENEWAL_TYPES, null]},
  noticePeriodDays: nullable('integer', {minimum: 0, maximum: CONTRACT_NOTICE_PERIOD_MAX_DAYS}),
  currency: {...nullable('string', {pattern: '^[A-Za-z]{3}$'}), description: 'An ISO 4217 code, such as KYD'},
  annualCostCents: nullable('integer', {minimum: 0}),
};
const agreementSummaryProperties = {
  id,
  providerId: id,
  providerName: text,
  title: text,
  owner: {...nullable('object'), properties: {id, name: text}, description: 'The accountable owner, by name only'},
  arrangements: {type: 'array', items: strict({id, service: text, status: {type: 'string'}}), description: 'The outsourcing arrangements (services) it covers'},
  current: ref('CimaAgreementVersion'),
  versionCount: {type: 'integer', minimum: 1},
  noticeDeadline: nullable('string', {format: 'date'}),
  isNoticeDeadlinePassed: {type: 'boolean', description: "The deadline's day is over in the entity's time zone"},
  reminders: {type: 'array', items: strict({offsetDays: {type: 'integer'}, dueOn: day}), description: "One per reminder offset, counted back from the notice deadline"},
  obligations: {
    type: 'array',
    items: strict({id, description: text, owner: {...nullable('object'), properties: {id, name: text}}, dueOn: day, status: {type: 'string', enum: [...OBLIGATION_STATUSES]}, metOn: nullable('string', {format: 'date'}), isOverdue: {type: 'boolean'}}),
  },
  gaps: {type: 'array', items: {type: 'string', enum: [...AGREEMENT_GAPS]}, description: 'What the agreement is missing; each is shown as a gap'},
  createdAt: timestamp,
  updatedAt: timestamp,
};


/** [99] A risk's fields as a request sends them: a rating left out or null is unknown, a gap. */
const riskRating: Schema = {type: ['integer', 'null'], minimum: RISK_RATING_MIN, maximum: RISK_RATING_MAX, description: 'Null: not assessed, a gap'};
const riskNote: Schema = nullable('string', {maxLength: RISK_TEXT_MAX_LENGTH});
const riskInput = {
  title: {type: 'string', minLength: 1, maxLength: RISK_TITLE_MAX_LENGTH},
  inherentLikelihood: riskRating,
  inherentImpact: riskRating,
  residualLikelihood: riskRating,
  residualImpact: {...riskRating, description: 'Null: not assessed. The residual score never goes above the inherent score'},
  rationale: riskNote,
  controls: {...riskNote, description: 'The controls in place'},
  treatment: {type: ['string', 'null'], enum: [...RISK_TREATMENTS, null]},
  ownerId: {...nullable('string', {format: 'uuid'}), description: 'The accountable owner: an active person from People'},
  reviewOn: {...nullable('string', {format: 'date'}), description: 'Today or later when set'},
};
const months: Schema = {type: 'integer', minimum: REVIEW_MONTHS_MIN, maximum: REVIEW_MONTHS_MAX};
const riskPolicyProperties = {
  tolerance: {type: ['integer', 'null'], minimum: RISK_RATING_MIN, maximum: RISK_SCORE_MAX, description: 'A likelihood × impact score; null: no tolerance approved yet, a gap'},
  toleranceApprovedOn: {...nullable('string', {format: 'date'}), description: 'When the governing body approved it'},
  toleranceApproval: {...nullable('string', {maxLength: TOLERANCE_APPROVAL_MAX_LENGTH}), description: 'The decision that approved it, such as its minutes'},
  reviewMonths: {...months, description: 'Policy: how often due diligence is reassessed (12, annual, by default)'},
  highRiskReviewMonths: {type: ['integer', 'null'], minimum: REVIEW_MONTHS_MIN, maximum: REVIEW_MONTHS_MAX, description: 'Policy: for critical and high-criticality arrangements; null: as reviewMonths'},
};

/** [99] A risk as the API answers it. */
const riskViewProperties: Record<string, Schema> = {
  id,
  title: text,
  inherentLikelihood: riskRating,
  inherentImpact: riskRating,
  inherentScore: {type: ['integer', 'null'], description: 'Likelihood × impact; null while either is unknown'},
  residualLikelihood: riskRating,
  residualImpact: riskRating,
  residualScore: {type: ['integer', 'null'], description: 'Likelihood × impact; null while either is unknown'},
  rationale: nullable('string'),
  controls: nullable('string'),
  treatment: {type: ['string', 'null'], enum: [...RISK_TREATMENTS, null]},
  owner: {oneOf: [personRef, {type: 'null'}], description: 'From People, by name only'},
  reviewOn: nullable('string', {format: 'date'}),
  assessedByUserId: {...nullable('string', {format: 'uuid'}), description: 'Who last changed the assessment, when a person did'},
  assessorUserIds: {type: 'array', items: {type: 'string', format: 'uuid'}, description: 'Everyone who changed the assessment, its owner or its review date since its last approval: none of them may approve it'},
  isReadyForApproval: {type: 'boolean', description: 'Everything an approval needs is recorded: both scores, a treatment, an owner and a review date not passed'},
  approvedByName: nullable('string'),
  approvedAt: nullable('string', {format: 'date-time'}),
  isEscalated: {type: ['boolean', 'null'], description: 'The residual score is above the approved tolerance; null when either is unknown'},
  gaps: {type: 'array', items: {type: 'string', enum: [...RISK_GAPS]}},
  createdAt: timestamp,
  updatedAt: timestamp,
};

/** [97] A CIMA provider's fields and an outsourcing arrangement's fields, as a request sends them. */
const providerNote = {...nullable('string', {maxLength: PROVIDER_TEXT_MAX_LENGTH})};
const countryList = (description: string): Schema => ({type: 'array', items: {type: 'string', pattern: '^[A-Za-z]{2}$'}, maxItems: ARRANGEMENT_COUNTRIES_MAX, description});
const providerInput = {
  legalName: {type: 'string', minLength: 1, maxLength: PROVIDER_NAME_MAX_LENGTH, description: 'One provider per legal name and entity'},
  services: {...providerNote, description: 'What the provider does for the entity'},
  isAffiliate: {type: 'boolean', description: 'A provider in the same group as the entity'},
};
const arrangementInput = {
  service: {type: 'string', minLength: 1, maxLength: PROVIDER_NAME_MAX_LENGTH, description: 'What is outsourced'},
  isNonIt: {type: 'boolean', description: 'Outsourcing that is not IT, kept here because it has cyber exposure'},
  hasCyberExposure: {type: ['boolean', 'null'], description: 'Null: unknown'},
  materiality: {type: ['string', 'null'], enum: [...MATERIALITIES, null], description: 'The materiality decision. Null (or left out) is unknown: a gap, never "not material"'},
  materialityRationale: {...providerNote, description: 'Why the decision was made'},
  criticality: {type: ['string', 'null'], enum: [...ARRANGEMENT_CRITICALITIES, null]},
  ownerId: {...nullable('string', {format: 'uuid'}), description: 'The accountable owner: an active person from People'},
  serviceCountries: countryList('Where the service is run from: ISO 3166-1 alpha-2 codes'),
  dataLocations: countryList("Where the entity's data is held: ISO 3166-1 alpha-2 codes"),
  subcontractors: providerNote,
  startOn: nullable('string', {format: 'date'}),
  endOn: {...nullable('string', {format: 'date'}), description: 'On or after the start date'},
  status: {
    type: ['string', 'null'],
    enum: [...ARRANGEMENT_OPEN_STATUSES, null],
    description: '[99] Proposed when left out. Active only once due diligence is reviewed and current, or an approved exception is in force (400 otherwise); one not material needs neither. Terminating has its own route',
  },
  dueDiligenceStatus: {type: ['string', 'null'], enum: [...DUE_DILIGENCE_STATUSES, null], description: '[99] Written only by the due diligence checklist and its review: sending a different value is a 400'},
  dueDiligenceOn: {...nullable('string', {format: 'date'}), description: '[99] Written only by the due diligence review: sending a different value is a 400'},
  nextReviewOn: {...nullable('string', {format: 'date'}), description: "[99] Written only by the due diligence review, from the entity's reassessment policy: sending a different value is a 400"},
  exitPlan: providerNote,
  recoveryCommitments: providerNote,
  contractUrl: {...nullable('string', {maxLength: PROVIDER_URL_MAX_LENGTH}), description: 'Where the contract is kept (http or https)'},
  exitEvidence: providerNote,
  dataReturnEvidence: providerNote,
};
const providerSummaryProperties = {
  id,
  legalName: text,
  services: nullable('string'),
  isAffiliate: {type: 'boolean'},
  apps: {type: 'array', items: personRef, description: 'Applications from the register a person linked to it'},
  arrangements: {type: 'array', items: ref('CimaArrangement')},
  createdAt: timestamp,
  updatedAt: timestamp,
};

const appProperties = {
  id,
  ...appFields,
  owner: personRef,
  backupOwner: {oneOf: [personRef, {type: 'null'}], description: 'Optional; null when the app has none'},
  environments,
  health: ref('Health'),
  contract: {oneOf: [ref('ContractSummary'), {type: 'null'}], description: '[34] The contract now; null until one is recorded'},
  hasIcon: {type: 'boolean', description: '[80] An icon fetched from the website is stored: GET /api/apps/{id}/icon serves it'},
  iconFetchedAt: {...nullable('string', {format: 'date-time'}), description: '[80] When the icon was last fetched or cleared; null when never. Add it to the icon URL as ?v= so a new icon is a new URL'},
  iconFailure: {
    type: ['string', 'null'],
    enum: [...ICON_FAILURES, null],
    description: '[80] Why the last fetch stored no icon; null when it stored one or the initials were chosen. The fetch runs after a save: read the app again to see it',
  },
  archivedAt: nullable('string', {format: 'date-time'}),
  createdAt: timestamp,
  updatedAt: timestamp,
};
const contractFields = {
  renewalDate: nullable('string', {format: 'date'}),
  isAutoRenew: {type: 'boolean'},
  noticePeriodDays: {...nullable('integer'), description: `Days of notice the contract needs before renewal (0–${CONTRACT_NOTICE_PERIOD_MAX_DAYS})`},
  timeZone: {...text, description: 'IANA time zone (or UTC): the deadline passes at the end of its day there'},
};
const decision = strict({
  id,
  deadline: {type: 'string', format: 'date', description: 'The cancellation deadline the decision is about'},
  decision: {type: 'string', enum: [...CONTRACT_DECISIONS]},
  note: text,
  decidedBy: text,
  decidedAt: timestamp,
});

const appInputFields = {
  ...appFields,
  ownerId: {...id, description: 'Must be an active person when newly assigned'},
  backupOwnerId: {type: ['string', 'null'], format: 'uuid', description: 'Optional. Must differ from ownerId; null clears it'},
  environments: {...environments, description: 'Where it runs. On PATCH, leave it out to keep the current list'},
};

const dependencyFields = {
  name: {...text, maxLength: DEPENDENCY_NAME_MAX_LENGTH, description: 'Changing it clears what monitoring found'},
  currentVersion: {
    ...text,
    maxLength: DEPENDENCY_VERSION_MAX_LENGTH,
    description: 'Changing it clears the advisories and check state, which were about the old version',
  },
  latestVersion: nullable('string', {maxLength: DEPENDENCY_VERSION_MAX_LENGTH}),
  vulnerabilities: {
    type: 'array',
    items: {...text, maxLength: ADVISORY_ID_MAX_LENGTH},
    description: 'Advisory ids, e.g. CVE-2026-1234',
  },
  recommendedAction: nullable('string'),
};

const count: Schema = {type: 'integer', minimum: 0};
const healthStatus: Schema = {type: 'string', enum: [...HEALTH_STATUSES]};

/** What monitoring stores on a dependency; read-only in the API. */
/** [157] What `sourceHost` means wherever a package carries it. */
const sourceHostDescription =
  "[157] The host its lockfile downloaded it from when not the npm registry (a vendor's CDN, a git host), e.g. cdn.sheetjs.com; never the URL. null for the npm registry or not known. The advisory database tracks npm versions only, so it cannot tell whether such a version is fixed";

/** [157] A deploy report's optional `sourceHost` on a package. */
const reportedSourceHost = {
  type: ['string', 'null'],
  maxLength: SOURCE_HOST_MAX_LENGTH,
  pattern: SOURCE_HOST_PATTERN.source,
  description: `[157] Optional: the host the lockfile downloaded it from when not the npm registry (lower case, no scheme, port, path or credentials), or null for the registry. Left out keeps what App Register knows. 400 for anything else`,
};

const dependencyMonitoring = {
  source: {
    type: 'string',
    enum: [...DEPENDENCY_SOURCES],
    description: 'How it got here. An import only removes dependencies an import created.',
  },
  isDev: {type: 'boolean', description: 'A devDependency in the imported file'},
  sourceHost: {...nullable('string'), maxLength: SOURCE_HOST_MAX_LENGTH, description: sourceHostDescription},
  advisories: {
    type: 'array',
    items: ref('Advisory'),
    description: 'Advisories OSV knows for the tracked version, each with any Not affected record a person made ([129])',
  },
  isNewerThanLatest: {
    type: 'boolean',
    description: "[129] The version in use is newer than the registry's latest (the package ships some releases outside npm): the latest is no upgrade target",
  },
  checkedAt: {
    ...nullable('string', {format: 'date-time'}),
    description:
      'When the registry and OSV last both answered for this name and version. ' +
      'null until then: not checked yet, a check that failed, a package the registry does not know, or a version that is a range.',
  },
  checkError: {
    type: ['string', 'null'],
    enum: [...DEPENDENCY_CHECK_ERRORS, null],
    description:
      'not_found: not on the public npm registry. unavailable: a source gave no usable answer, the previous result is kept. ' +
      'invalid_version: the tracked version is a range or tag, so advisories cannot be checked ' +
      '(import package-lock.json for exact versions).',
  },
  status: {
    ...healthStatus,
    description:
      'critical with a critical or high advisory; attention with anything else that costs points, which a version that is ' +
      'a range always does; ok only once the registry and OSV have both answered for this name and version; ' +
      'otherwise na (not checked yet, the check failed, or the registry does not know the package: see checkError).',
  },
};

/** [131] A notice as Check now names it. */
const checkNowNotice = {noticeId: id, title: text, externalId: nullable('string'), severity: {type: 'string', enum: [...NOTICE_SEVERITIES]}};

const refreshCounts = {
  checked: {...count, description: 'Dependencies a source was asked about'},
  notFound: {...count, description: 'Not on the public npm registry'},
  unavailable: {...count, description: 'A source gave no usable answer (or none before the check ran out of time); the previous result was kept'},
  invalidVersion: {...count, description: '[131] A version that is not exact (a range or a tag): the registry answered, but advisories cannot be checked'},
  advisories: {...count, description: 'Advisories now known across the checked dependencies that count: one a Not affected mark applies to is left out'},
};

const hostingFields = {
  provider: {...text, maxLength: HOSTING_NAME_MAX_LENGTH, examples: ['Azure', 'AWS', 'Vercel']},
  service: {...text, maxLength: HOSTING_NAME_MAX_LENGTH, examples: ['SQL Server', 'App Service']},
  region: nullable('string', {maxLength: HOSTING_NAME_MAX_LENGTH}),
  version: {
    ...nullable('string', {maxLength: HOSTING_VERSION_MAX_LENGTH}),
    description: 'Version of the service itself, e.g. 16 for a database',
  },
  runtime: {...nullable('string', {maxLength: HOSTING_NAME_MAX_LENGTH}), examples: ['Node.js', 'Python', '.NET']},
  runtimeVersion: {...nullable('string', {maxLength: HOSTING_VERSION_MAX_LENGTH}), examples: ['22']},
  endOfSupportOn: {
    ...nullable('string', {format: 'date'}),
    description:
      'Send a date to set it by hand: any date a client sends is kept as `manual` and never overwritten, ' +
      'also when it equals the date the check had found. On PATCH, leave the field out to keep the date as it is ' +
      '(looked up or set by hand). Send null to hand a date set by hand back to the hosting check, which looks it up on ' +
      'endoflife.date from the service version or the runtime version; the row is then unchecked (status na) until ' +
      'that check completes. null does nothing to a looked-up date.',
  },
};

/** What the hosting check stores on a row; read-only. */
const hostingCheckFields = {
  endOfSupportSource: {type: ['string', 'null'], enum: [...END_OF_SUPPORT_SOURCES, null]},
  isVersionInexact: {
    type: 'boolean',
    description:
      'true when the version or runtime version matched more than one release on endoflife.date (e.g. MySQL "8" is 8.0 and 8.4), ' +
      'so endOfSupportOn is the earliest date among them. Always false for a date set by hand.',
  },
  incidents: {
    type: 'array',
    items: ref('HostingIncident'),
    maxItems: HOSTING_MAX_INCIDENTS,
    description:
      'Open provider incidents and announced maintenance that reach this row, as the last check found them: ' +
      'outages on the row’s own service first. Stored as rows of hosting_incidents.',
  },
  healthCheckedAt: {
    ...nullable('string', {format: 'date-time'}),
    description:
      'When the hosting check last ran for this row as it is now, whether or not every source answered. null until then; ' +
      'changing the provider, service, region, version or runtime sets it back to null.',
  },
  healthError: {
    ...nullable('string'),
    description: 'Sources that could not be read on the last check; what earlier checks found from them is kept',
  },
  lastGoodCheckAt: {
    ...nullable('string', {format: 'date-time'}),
    description:
      'The last check every source answered: what the row shows was found then. When healthError is set as well, ' +
      'that reading is out of date and status is stale (or worse). null until a check fully answers; reset with healthCheckedAt.',
  },
  isMonitored: {
    type: 'boolean',
    description: 'false when the check has nothing to look at: no end-of-support date and no watched status feed for the provider',
  },
  status: {
    ...healthStatus,
    description:
      'critical when past end of support or in an outage (a major incident the feed ties to this service or region); ' +
      'attention for any other finding; ok only when the row is monitored and its last check read every source; ' +
      'otherwise na (not monitored, not checked yet, or the last check failed: see healthError).',
  },
};

const schemas = {
  Error: strict({error: text}),
  /** [139] The scanner check's answer: nothing about where ClamAV is or how it is set up. */
  ScannerCheck: strict({
    status: {type: 'string', enum: [...SCANNER_CHECK_STATUSES]},
    isPassed: {type: 'boolean', description: 'true only when status is detected'},
    message: text,
    detectedAs: {...nullable('string'), description: 'The signature ClamAV named for the EICAR string, when it detected it'},
    signatures: {
      type: ['object', 'null'],
      additionalProperties: false,
      required: ['version', 'date', 'isStale'],
      properties: {
        version: {type: 'integer', description: 'The signature database version ClamAV reports'},
        date: {...timestamp, description: 'When that database was built'},
        isStale: {type: 'boolean', description: `true when the signatures are more than ${SCANNER_SIGNATURES_STALE_DAYS} days old`},
      },
      description: 'null when ClamAV did not report a signature database',
    },
    startupWaitMs: {type: 'integer', minimum: 0, description: 'How long the check waited for ClamAV to open its port (it loads its signatures first), in ms'},
    scanMs: {type: 'integer', minimum: 0, description: 'How long the scan took once ClamAV took the connection (VERSION, then INSTREAM), in ms'},
    isReloadRequested: {
      type: 'boolean',
      description: `[142] true when the signatures were more than ${SCANNER_SIGNATURES_RELOAD_DAYS} days old and ClamAV was asked to load its database again after the scan (at most once an hour): ask again in a few minutes to see what it loaded`,
    },
    checkedAt: {...timestamp, description: 'When the real check finished: a call within the rate limit gets an earlier one'},
  }),
  /** [149] The running build's version: an open page offers a reload once it differs from its own. */
  AppVersion: strict({version: {...text, description: "The running build's id; empty when the server runs without a build"}}),
  /** [139] The answer to a call made while a scanner check is running. */
  ScannerCheckRunning: strict({error: text, isRunning: {const: true}}),
  /** [89] A JSON-RPC 2.0 answer from the MCP server: a result, an error, or a batch of them. */
  McpMessage: {
    type: jsonRpcTypes,
    description: 'JSON-RPC 2.0: {jsonrpc, id, result} or {jsonrpc, id, error: {code, message}}; an array for a batch',
  },
  App: strict(appProperties),
  AppDetail: strict({
    ...appProperties,
    alerts: {type: 'array', items: ref('NoticeAlert')},
    dependencies: {type: 'array', items: ref('Dependency')},
    indirectPackages: ref('IndirectSummary'),
    packageFile: {oneOf: [ref('PackageFileRead'), {type: 'null'}], description: '[132] The package file the dependencies were last read from; null before any import or repository read'},
    hosting: {type: 'array', items: ref('Hosting')},
    contractHistory: {type: 'array', items: ref('ContractVersion'), description: 'Every version of the contract, newest first'},
    contractDecisions: {type: 'array', items: decision, description: 'Every decision recorded at a deadline, newest first'},
  }),
  ContractSummary: strict({
    ...contractFields,
    cancellationDeadline: {...nullable('string', {format: 'date'}), description: 'Set by hand, or the renewal date minus the notice period; null when neither is known'},
    isDeadlineManual: {type: 'boolean', description: 'The deadline was set by hand'},
    isDeadlinePassed: {type: 'boolean', description: "The deadline's day is over in the contract time zone"},
    isOverdue: {type: 'boolean', description: 'Passed in the contract time zone with no decision recorded for it; stays true until one is'},
    decision: {oneOf: [decision, {type: 'null'}], description: 'The decision recorded for the current deadline'},
  }),
  ContractVersion: strict({
    id,
    ...contractFields,
    deadlineOverride: nullable('string', {format: 'date'}),
    cancellationDeadline: nullable('string', {format: 'date'}),
    createdBy: text,
    createdAt: timestamp,
  }),
  ContractInput: input(
    {...contractFields, deadlineOverride: {...nullable('string', {format: 'date'}), description: 'A cancellation deadline set by hand (on or before the renewal date); null to work it out'}},
    [],
  ),
  AppInput: input(appInputFields, ['name', 'kind', 'ownerId']),
  AppPatch: input(appInputFields),
  Person: strict({
    id,
    name: text,
    email: {type: 'string', format: 'email'},
    status: {type: 'string', enum: [...PERSON_STATUSES]},
    leftOn: nullable('string', {format: 'date'}),
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  PersonInput: input({name: text, email: text}, ['name', 'email']),
  AgentRequest: strict({
    userCode: text,
    agentName: text,
    status: {type: 'string', enum: [...AGENT_PICKUP_STATUSES]},
    expiresAt: timestamp,
    isAnsweredByYou: {type: 'boolean', description: 'False while it waits, and when someone else answered it'},
    workspaceName: {...nullable('string'), description: '[81] The workspace you bound it to when you answered it; null until then, and for a request someone else answered'},
  }),
  AgentSession: strict({id, agentName: text, userId: id, userName: text, startedAt: timestamp, expiresAt: timestamp}),
  PersonPatch: input({
    name: text,
    email: text,
    status: {type: 'string', enum: [...PERSON_STATUSES]},
    leftOn: {...nullable('string', {format: 'date'}), description: 'Required when status is left'},
  }),
  NoticeAlert: strict({
    id,
    appId: id,
    appName: text,
    noticeDeadline: day,
    offsetDays: {type: 'integer', minimum: 1},
    dueOn: day,
    status: {type: 'string', enum: [...NOTICE_ALERT_STATUSES]},
    sentAt: nullable('string', {format: 'date-time'}),
    acknowledgedAt: nullable('string', {format: 'date-time'}),
    acknowledgedById: nullable('string', {format: 'uuid'}),
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  Dependency: strict({
    id,
    appId: id,
    ...dependencyFields,
    ...dependencyMonitoring,
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  Advisory: strict({
    id: {...text, examples: ['GHSA-p6mc-m468-83gw']},
    aliases: {type: 'array', items: text, description: 'Other ids for the same advisory, e.g. its CVE'},
    severity: {type: 'string', enum: [...ADVISORY_SEVERITIES]},
    summary: text,
    url: {type: 'string', format: 'uri'},
    fixedVersion: {...nullable('string'), description: '[157] The first version OSV lists as fixing it above the one in use; null when it lists none'},
    notAffected: {
      oneOf: [ref('NotAffected'), {type: 'null'}],
      description: "[129] A person's Not affected record on it: the one for the version in use, else the latest lapsed one; null when there is none",
    },
  }),
  NotAffected: strict({
    id,
    advisoryId: {...text, description: 'The advisory id as monitoring found it'},
    packageName: {...text, description: 'The package name in use when it was recorded'},
    version: {...text, description: 'The package version in use when it was recorded'},
    reason: text,
    decidedBy: {...text, description: 'Who recorded it, as named then; "Removed person" once their personal data is removed'},
    decidedByUserId: {...nullable('string', {format: 'uuid'}), description: 'Their user id; null once that account is gone'},
    decidedAt: timestamp,
    isApplying: {
      type: 'boolean',
      description:
        'true while the package in use is still `packageName` at `version`: the advisory then counts nowhere (status, score, notices). false once the name or version changed (lapsed): it counts again if it still applies',
    },
  }),
  /** [130] An advisory on an indirect package, with the version to move to. */
  IndirectAdvisory: strict({
    id: {...text, examples: ['GHSA-p6mc-m468-83gw']},
    aliases: {type: 'array', items: text},
    severity: {
      type: 'string',
      enum: [...ADVISORY_SEVERITIES],
      description: 'critical, high and unknown (unrated: a gap, never a pass) count as on a direct dependency; medium and low are shown only',
    },
    summary: text,
    url: {type: 'string', format: 'uri'},
    fixedVersion: {...nullable('string'), description: 'The first version OSV lists as fixing it above the one installed; null when it lists none'},
    notAffected: {
      oneOf: [ref('NotAffected'), {type: 'null'}],
      description: "[130] AC8: a person's Not affected record in force on it for this name and version (it then counts nowhere); null when there is none",
    },
  }),
  /** [130] A package the lockfile installs that is not a direct dependency: read-only, OSV-checked, no Update available. */
  IndirectPackage: strict({
    id,
    name: text,
    version: {...text, description: 'The exact version installed; one entry per name and version'},
    via: {type: 'array', maxItems: INDIRECT_VIA_MAX, items: text, description: `The direct runtime dependencies that bring it in (at most ${INDIRECT_VIA_MAX})`},
    viaCount: {...count, description: 'How many direct runtime dependencies bring it in, when more than via lists'},
    sourceHost: {...nullable('string'), maxLength: SOURCE_HOST_MAX_LENGTH, description: sourceHostDescription},
    advisories: {type: 'array', items: ref('IndirectAdvisory')},
    checkedAt: {...nullable('string', {format: 'date-time'}), description: 'When OSV last answered for this name and version; null until then'},
    checkError: {type: ['string', 'null'], enum: [...DEPENDENCY_CHECK_ERRORS, null]},
    isAtRisk: {type: 'boolean', description: 'A critical, high or unrated advisory not marked Not affected makes it count in the status, at-risk counts, score and notices'},
  }),
  /** [130] What the app detail answer shows of its indirect packages. */
  PackageFileRead: strict({
    file: {type: 'string', enum: [...MANIFEST_FILES], description: 'Which file was read'},
    readAt: {type: 'string', format: 'date-time'},
    otherLockfiles: {type: 'array', items: {type: 'string', enum: [...LOCKFILES]}, description: 'Other lockfiles the repository has: the one read was changed more recently'},
    unreadImporters: {type: 'array', items: text, description: 'Projects of a pnpm workspace other than the root one: not read'},
  }),
  IndirectSummary: strict({
    readAt: {...nullable('string', {format: 'date-time'}), description: 'When a lockfile (package-lock.json from npm 7 or later, or pnpm-lock.yaml) last gave them; null when none has, so they are unknown'},
    count: {...count, description: 'Indirect packages read'},
    atRisk: {...count, description: 'Those with a critical, high or unrated advisory not marked Not affected'},
    notChecked: {...count, description: 'Those OSV has not answered for yet: unknown, never a pass'},
    failed: {...count, description: 'Those whose latest OSV check failed: they keep their last answer, which is stale, and the check retries'},
    withAdvisories: {type: 'array', items: ref('IndirectPackage'), description: 'Every one with an advisory, at risk first; the full list is GET /api/apps/{id}/indirect-packages'},
  }),
  Deduction: strict({
    dimension: {type: 'string', enum: [...HEALTH_DIMENSIONS]},
    label: text,
    detail: text,
    points: {type: 'integer', minimum: 0, description: 'Points taken off the score'},
  }),
  SignedInUser: strict({
    id,
    name: text,
    email: {type: 'string', format: 'email'},
    role: {type: 'string', enum: [...MEMBER_ROLES]},
  }),
  SessionStart: strict({
    token: {...text, description: 'The bearer token for every later request (the UI keeps it in an httpOnly cookie). Shown only here.'},
    expiresAt: timestamp,
    user: ref('SignedInUser'),
    workspace: strict({id, name: text}),
  }),
  Workspace: strict({id, name: text}),
  StackCheck: strict({
    projectName: {...nullable('string'), description: "The package.json `name`, or the repository's name"},
    nodeVersion: {...nullable('string'), description: 'The Node.js version `engines.node` asks for, its range operators stripped'},
    checkedAt: timestamp,
    expiresAt: {...timestamp, description: `The result and its share link are deleted ${STACK_CHECK_RESULT_DAYS} days after the check`},
    packages: {
      type: 'array',
      items: strict({
        name: text,
        version: {...text, description: `The version or range written; for a dependency that is not a registry version, only what it is (${STACK_CHECK_SPEC_KINDS.join(', ')}), never its text`},
        isDev: {type: 'boolean'},
        isOnNpm: {type: 'boolean', description: 'The public npm registry knew it; when false, nothing else was checked for it'},
        isVersionChecked: {type: 'boolean', description: 'OSV.dev was asked about this exact version; false for a range or tag, which is not checked for advisories'},
        hasLowAdvisories: {type: 'boolean', description: 'OSV.dev knows only low-severity advisories for it: not counted as findings'},
      }),
    },
    findings: {
      type: 'array',
      description: 'Things to fix, worst first: advisories (all but low, by severity), then past end of support, then runtime packages a major version behind',
      items: strict({
        kind: {type: 'string', enum: [...STACK_CHECK_FINDINGS]},
        subject: {...text, description: `The package, or \`${STACK_CHECK_NODE_ENGINE}\``},
        version: text,
        label: {...nullable('string'), description: 'What people call it (Angular, Node.js)'},
        severity: {...nullable('string'), enum: [...ADVISORY_SEVERITIES, null]},
        advisoryId: nullable('string'),
        summary: nullable('string'),
        endOfSupportOn: nullable('string', {format: 'date'}),
        latestVersion: nullable('string'),
        sourceUrl: {...text, description: 'The public page it comes from: OSV.dev, endoflife.date or npm'},
      }),
    },
  }),
  PlanUsage: strict({
    plan: {type: 'string', enum: [...PLANS], description: 'A workspace from before plans counts as paid'},
    apps: strict({used: {type: 'integer'}, limit: {...nullable('integer'), description: 'null: no limit'}}),
    sources: strict({used: {type: 'integer', description: 'Connected sources: code-host tokens not revoked'}, limit: {...nullable('integer'), description: 'null: no limit'}}),
  }),
  MyWorkspace: strict({id, name: text, role: {type: 'string', enum: [...MEMBER_ROLES]}}),
  MyInvitation: strict({
    id,
    workspaceName: text,
    role: {type: 'string', enum: [...MEMBER_ROLES]},
    invitedBy: {...nullable('string'), description: 'Who invited them, by name; null when an API key did'},
    inviterDomain: {...nullable('string'), description: "The domain of the inviter's email, verified by Cognito (never the address), in ASCII as browsers show it (a non-ASCII domain as xn--…); null when an API key did, or when it cannot be written in ASCII"},
  }),
  Invitation: strict({
    id,
    email: {type: 'string', format: 'email'},
    role: {type: 'string', enum: [...MEMBER_ROLES]},
    invitedBy: {...nullable('string'), description: 'Who invited them, by name'},
    createdAt: timestamp,
    expiresAt: {...timestamp, description: `${INVITATION_DAYS} days after it was made; after that it is never accepted`},
    acceptedAt: nullable('string', {format: 'date-time'}),
    revokedAt: nullable('string', {format: 'date-time'}),
  }),
  ShareLink: strict({
    id,
    createdBy: {...text, description: 'The Admin who made it, by name: the shared page says "Shared by" them'},
    createdAt: timestamp,
    expiresAt: {...timestamp, description: `${SHARE_LINK_DEFAULT_DAYS} days after it was made unless chosen otherwise, never more than ${SHARE_LINK_MAX_DAYS}`},
    revokedAt: nullable('string', {format: 'date-time'}),
    token: {...nullable('string'), description: 'Only in the answer that made the link; stored only as its SHA-256 hash, so it can never be shown again'},
    url: {...nullable('string'), description: 'The public page the link opens; only in the answer that made it'},
  }, ['token', 'url']),
  LegalEntity: strict({
    id,
    legalName: text,
    licenceType: {type: 'string', enum: [...LICENCE_TYPES]},
    regulatedStatus: {type: ['string', 'null'], enum: [...REGULATED_STATUSES, null], description: 'Null until recorded: a gap'},
    timeZone: {...text, description: `IANA time zone, ${DEFAULT_ENTITY_TIME_ZONE} by default`},
    riskProfile: {type: ['string', 'null'], enum: [...ENTITY_RISK_PROFILES, null], description: 'Null until recorded: a gap'},
    governingBody: {...nullable('string'), description: 'Null until recorded: a gap'},
    reportingContacts: {type: 'array', items: personRef, description: 'From People, by name only'},
    complianceOwners: {type: 'array', items: personRef, description: 'The people holding the compliance owner role, by name only; none is a gap'},
    myRole: {type: ['string', 'null'], enum: [...ENTITY_ROLES, null], description: "The caller's role on the entity; null for a tenant admin (a workspace Admin or an API key) without one"},
    archivedAt: nullable('string', {format: 'date-time'}),
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  EntityRole: strict({
    id,
    user: {...personRef, description: 'The member of the workspace who holds it, by name only'},
    role: {type: 'string', enum: [...ENTITY_ROLES]},
    createdAt: timestamp,
    removedAt: {...nullable('string', {format: 'date-time'}), description: 'When it stopped granting anything; null while active'},
  }),
  CimaArrangement: strict({
    id,
    providerId: id,
    providerName: text,
    service: text,
    isNonIt: {type: 'boolean'},
    hasCyberExposure: {type: ['boolean', 'null'], description: 'Null: unknown'},
    materiality: {type: ['string', 'null'], enum: [...MATERIALITIES, null], description: 'Null: unknown, a gap'},
    materialityRationale: nullable('string'),
    criticality: {type: ['string', 'null'], enum: [...ARRANGEMENT_CRITICALITIES, null]},
    owner: {...nullable('object'), properties: {id, name: text}, description: 'The accountable owner, by name only'},
    serviceCountries: {type: 'array', items: text},
    dataLocations: {type: 'array', items: text},
    subcontractors: nullable('string'),
    startOn: nullable('string', {format: 'date'}),
    endOn: nullable('string', {format: 'date'}),
    status: {type: 'string', enum: [...ARRANGEMENT_STATUSES]},
    dueDiligenceStatus: {type: ['string', 'null'], enum: [...DUE_DILIGENCE_STATUSES, null]},
    dueDiligenceOn: nullable('string', {format: 'date'}),
    nextReviewOn: nullable('string', {format: 'date'}),
    exitPlan: nullable('string'),
    recoveryCommitments: nullable('string'),
    contractUrl: nullable('string'),
    terminatedOn: nullable('string', {format: 'date'}),
    exitEvidence: nullable('string'),
    dataReturnEvidence: nullable('string'),
    gaps: {type: 'array', items: {type: 'string', enum: [...ARRANGEMENT_GAPS]}, description: 'What the arrangement is missing; each is shown as a gap'},
    exceptedGaps: {type: 'array', items: {type: 'string', enum: [...ARRANGEMENT_GAPS]}, description: '[99] The gaps an exception in force was approved to cover. They stay in gaps: an exception never erases a gap'},
    dueDiligenceChecks: {
      type: 'array',
      description: '[99] What due diligence found, one entry per area recorded; an area not listed is unknown',
      items: strict({area: {type: 'string', enum: [...DUE_DILIGENCE_AREAS]}, result: {type: 'string', enum: [...DUE_DILIGENCE_RESULTS]}, notes: nullable('string'), checkedOn: day}),
    },
    dueDiligenceExceptions: {
      type: 'array',
      description: '[99] Exceptions to the due diligence review, newest first',
      items: strict({
        id,
        reason: text,
        expiresOn: day,
        status: {type: 'string', enum: [...EXCEPTION_STATUSES], description: 'In force through its expiry day in the entity\'s time zone. Expired or ended (the review was marked done): it covers nothing, the gap is open again'},
        requestedByUserId: nullable('string', {format: 'uuid'}),
        requestedByName: text,
        requestedAt: timestamp,
        approvedByName: nullable('string'),
        approvedAt: nullable('string', {format: 'date-time'}),
        coveredGaps: {type: 'array', items: {type: 'string', enum: [...ARRANGEMENT_GAPS]}, description: 'The gaps open when it was approved: the only ones it covers'},
      }),
    },
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  CimaRisk: strict(riskViewProperties),
  CimaRiskDetail: strict({
    ...riskViewProperties,
    history: {
      type: 'array',
      description: 'Every change to the risk, newest first: one event per field with its earlier and new value; free text is named, never quoted',
      items: strict({id, occurredAt: timestamp, actor: text, action: {type: 'string', enum: [...AUDIT_ACTIONS]}, note: nullable('string'), fromValue: nullable('string'), toValue: nullable('string')}),
    },
  }),
  CimaRiskPolicy: strict({...riskPolicyProperties, reviewMonths: months, isProductDefault: {type: 'boolean', description: 'The reassessment interval is the product default (annual), a policy and not a CIMA rule'}}),
  CimaProviderSummary: strict(providerSummaryProperties),
  CimaProvider: strict({
    ...providerSummaryProperties,
    history: {
      type: 'array',
      description: 'Every change to the provider and its arrangements, newest first: one event per field with its earlier and new value; free-text notes are named, never quoted',
      items: strict({id, occurredAt: timestamp, actor: text, action: {type: 'string', enum: [...AUDIT_ACTIONS]}, arrangementId: nullable('string', {format: 'uuid'}), note: nullable('string'), fromValue: nullable('string'), toValue: nullable('string')}),
    },
  }),
  CimaAgreementVersion: strict({
    id,
    number: {type: 'integer', minimum: 1, description: '1 for the first version, in the order versions were written'},
    reference: nullable('string'),
    startsOn: nullable('string', {format: 'date'}),
    endsOn: nullable('string', {format: 'date'}),
    renewalType: {type: ['string', 'null'], enum: [...RENEWAL_TYPES, null], description: 'Null: unknown, a gap'},
    noticePeriodDays: nullable('integer'),
    currency: nullable('string'),
    annualCostCents: nullable('integer'),
    noticeDeadline: {...nullable('string', {format: 'date'}), description: 'The end date less the notice period; null without both'},
    createdBy: text,
    createdAt: timestamp,
    clauses: {
      type: 'array',
      description: 'The clause checklist of this version, in the order of the spec; an earlier version keeps its review',
      items: strict({
        id,
        clause: {type: 'string', enum: [...CONTRACT_CLAUSES]},
        status: {type: 'string', enum: [...CLAUSE_STATUSES]},
        pageReference: nullable('string'),
        evidence: nullable('string'),
        source: {type: ['string', 'null'], enum: [...CLAUSE_SOURCES, null], description: 'Who read it: a person, or an AI extraction'},
        recordedBy: nullable('string'),
        recordedByUserId: nullable('string', {format: 'uuid'}),
        recordedAt: nullable('string', {format: 'date-time'}),
        approvedBy: nullable('string'),
        approvedAt: nullable('string', {format: 'date-time'}),
        isVerified: {type: 'boolean', description: 'Recorded by a signed-in person as their own reading, or approved by one'},
        reviewer: {...nullable('string'), description: 'Who stands behind it, by name'},
        gap: {type: ['string', 'null'], enum: [...CLAUSE_GAPS, null], description: 'Missing, pending or unverified; null when nothing is missing'},
      }),
    },
  }),
  CimaAgreementSummary: strict(agreementSummaryProperties),
  CimaAgreement: strict({
    ...agreementSummaryProperties,
    versions: {type: 'array', items: ref('CimaAgreementVersion'), description: 'Every version, newest first'},
    history: {
      type: 'array',
      description: 'Every change to the agreement, its clauses and obligations, newest first: one event per field with its earlier and new value; free text is named, never quoted',
      items: strict({id, occurredAt: timestamp, actor: text, action: {type: 'string', enum: [...AUDIT_ACTIONS]}, clauseId: nullable('string', {format: 'uuid'}), obligationId: nullable('string', {format: 'uuid'}), note: nullable('string'), fromValue: nullable('string'), toValue: nullable('string')}),
    },
  }),
  CimaCalendarReminders: strict({offsetDays: {type: 'array', items: {type: 'integer'}, description: 'Days before each due day, largest first'}, isDefault: {type: 'boolean', description: "The notice alerts' 90/60/30, until the entity sets its own"}}),
  CimaCalendarItem: strict({
    kind: {type: 'string', enum: [...CALENDAR_KINDS]},
    source: {type: 'string', enum: [...CALENDAR_SOURCES], description: 'The register record the date is read from'},
    sourceId: id,
    title: {...nullable('string'), description: "The record's own words; null where the source names it (the assessment, the board pack, a security area)"},
    area: {...nullable('string', {enum: [...SECURITY_AREAS, null]}), description: 'A testing task\'s security area'},
    dueOn: {...nullable('string', {format: 'date'}), description: 'Null is a gap: no schedule, or never evidenced'},
    state: {type: 'string', enum: [...CALENDAR_STATES], description: "In the entity's time zone: overdue once the due day is over"},
    recurrence: {type: 'string', enum: [...CALENDAR_RECURRENCES], description: 'event: once, when its record sets the date'},
    cadenceMonths: {...nullable('integer'), description: 'Months between occurrences of a months recurrence'},
    clause: {
      oneOf: [strict({sourceId: {type: 'string', enum: Object.values(CIMA_SOURCE)}, clauseRef: text}), {type: 'null'}],
      description: 'The verified clause its cadence cites; null is policy',
    },
    taskId: {...nullable('string', {format: 'uuid'}), description: 'The task the daily run made for this date'},
    escalatedAt: {
      ...nullable('string', {format: 'date-time'}),
      description: `When the overdue task escalated; one already more than ${CALENDAR_ESCALATION_WINDOW_DAYS} days overdue when first seen stays overdue and never escalates`,
    },
  }),
  CimaCalendarDelivery: strict({
    id,
    taskId: id,
    taskKind: {type: 'string', enum: [...CALENDAR_KINDS]},
    dueOn: day,
    kind: {type: 'string', enum: [...CALENDAR_REMINDER_KINDS], description: 'escalation: the overdue task, the day after its due day (offsetDays -1)'},
    offsetDays: {type: 'integer'},
    recipient: {...nullable('string'), description: 'Name (never an address), only while recipientStanding is named'},
    recipientStanding: {
      type: 'string',
      enum: [...CALENDAR_RECIPIENTS],
      description:
        'named: a member with a role on the entity; workspace_admin: a workspace admin without one; no_role: still a member but no longer holding a role on it; former_member: no longer in the workspace',
    },
    status: {type: 'string', enum: [...DELIVERY_STATUSES], description: 'skipped: no longer right to send (the reason is in lastError); never sent'},
    attempts: {type: 'integer', minimum: 0},
    lastError: {...nullable('string'), description: "The error's name only, or why it was skipped"},
    nextAttemptAt: {...nullable('string', {format: 'date-time'}), description: 'Null once no tries are left'},
    sentAt: nullable('string', {format: 'date-time'}),
    provider: {...nullable('string', {enum: [...EMAIL_PROVIDERS, null]}), description: 'The email backend that took it; sink means recorded only, never delivered'},
    createdAt: timestamp,
  }),
  CimaCalendar: strict({
    timeZone: text,
    today: day,
    items: {type: 'array', items: ref('CimaCalendarItem')},
    reminders: ref('CimaCalendarReminders'),
    hasNoRecipient: {type: 'boolean', description: 'Nobody holds the compliance owner role: reminders go to nobody'},
    deliveries: {type: 'array', items: ref('CimaCalendarDelivery')},
  }),
  CimaContractReminders: strict({offsetDays: {type: 'array', items: {type: 'integer'}, description: 'Days before each notice deadline, largest first'}, isDefault: {type: 'boolean', description: "The notice alerts' default, until the entity sets its own"}}),
  CimaProviderRegister: strict({
    providers: {type: 'array', items: ref('CimaProviderSummary')},
    concentration: strict({
      byProvider: {type: 'array', items: strict({provider: personRef, arrangements: {type: 'integer'}, material: {type: 'integer'}, unknownMateriality: {type: 'integer'}, apps: {type: 'array', items: personRef, description: 'Active applications that share the provider'}})},
      byJurisdiction: {type: 'array', items: strict({countryCode: nullable('string', {description: 'Null: open arrangements with no country recorded'}), providers: {type: 'array', items: personRef}, arrangements: {type: 'integer'}, material: {type: 'integer'}})},
    }),
    suggestions: {
      type: 'array',
      description: "Suppliers and hosting providers the register names, with the active apps not yet linked to the provider of that name; nothing is linked until a person confirms",
      items: strict({name: text, sources: {type: 'array', items: {type: 'string', enum: [...PROVIDER_SUGGESTION_SOURCES]}}, providerId: nullable('string', {format: 'uuid'}), apps: {type: 'array', items: personRef}}),
    },
  }),
  ControlPack: strict({
    id,
    packKey: {type: 'string', enum: [...PACK_KEYS]},
    version: {type: 'integer', minimum: 1},
    title: text,
    isPreview: {type: 'boolean', description: 'A proposal not in force: shown with a draft watermark, never counted in readiness, never published'},
    status: {type: 'string', enum: [...PACK_STATUSES], description: 'unreviewed until a compliance owner or Admin reviews the source mapping; active once published; superseded (kept) when a newer version is published'},
    controlCount: {type: 'integer', minimum: 0},
    reviewedByName: {...nullable('string'), description: 'Who reviewed the source mapping, by name'},
    reviewedAt: nullable('string', {format: 'date-time'}),
    reviewNote: nullable('string'),
    publishedByName: nullable('string'),
    publishedAt: nullable('string', {format: 'date-time'}),
    supersededAt: nullable('string', {format: 'date-time'}),
    changeSummary: {...nullable('string'), description: 'What publishing changed against the version it replaced'},
    changes: {
      type: 'array',
      description: 'The change report against the version it replaced, with its migration ([105]): the decision once published and whether an approval was cleared',
      items: strict({
        controlRef: text,
        change: {type: 'string', enum: [...PACK_CHANGES]},
        applicability: {...nullable('string'), enum: [...APPLICABILITIES, null], description: "The entity's decision on the control once the version was published: carried over, set by the publish, or not applicable for a clause that asks for nothing; null: still to decide"},
        isApprovalCleared: {type: 'boolean', description: 'The clause changed, so its approved not-applicable rationale must be approved again'},
      }),
    },
    createdAt: timestamp,
  }),
  EntityControl: strict({
    id,
    packId: id,
    packVersion: {type: 'integer', minimum: 1},
    isPreview: {type: 'boolean'},
    controlRef: text,
    sourceId: text,
    docTitle: text,
    docVersion: text,
    sourceUrl: text,
    retrievedOn: nullable('string', {format: 'date'}),
    effectiveDate: {...nullable('string', {format: 'date'}), description: 'Blank until confirmed'},
    clauseRef: text,
    clauseHeading: text,
    clauseText: {...text, description: 'The exact clause'},
    classification: {type: 'string', enum: [...SOURCE_CLASSIFICATIONS]},
    obligationType: {type: 'string', enum: [...OBLIGATION_TYPES]},
    featureId: text,
    cadence: {type: 'string', enum: [...CONTROL_CADENCES]},
    cadenceBasis: {...text, description: 'The clause the cadence comes from, or "policy"'},
    requiredEvidence: text,
    coverage: {type: 'string', enum: [...CONTROL_COVERAGES]},
    applicability: {type: 'string', enum: [...APPLICABILITIES]},
    rationale: nullable('string'),
    isRationaleApproved: {type: 'boolean', description: 'Not applicable counts only once approved'},
    decidedByUserId: {...nullable('string', {format: 'uuid'}), description: 'Who decided applicability; they cannot approve their own rationale'},
    decidedByName: nullable('string'),
    approvedByName: nullable('string'),
    owner: {oneOf: [personRef, {type: 'null'}], description: 'Null until someone owns it: a gap'},
    evidence: {type: 'string', enum: Object.values(EVIDENCE_STATE), description: "[95] The best state of its evidence: current, stale (expired: it reopens the control) or missing. Only a link, or a file whose malware scan is clean, counts"},
    linkedEvidence: {
      type: 'array',
      description: '[95] Its active evidence, each by its current version: a person must review a current version before the control is verified',
      items: strict({id, title: text, version: {type: 'integer', minimum: 1}, expiresOn: day, state: {type: 'string', enum: Object.values(EVIDENCE_STATE)}, isReviewed: {type: 'boolean'}}),
    },
    openFindings: {type: 'array', description: '[95] Open findings about it: while any is open the control is failed', items: strict({id, title: text})},
    status: {type: 'string', enum: [...CONTROL_STATUSES], description: 'By precedence: not applicable (approved), pending applicability, failed, overdue, missing or stale evidence, pending review, verified'},
  }),
  EntityAsset: strict({
    id,
    ...assetFactInput,
    app: strict({
      id,
      name: text,
      kind: {type: 'string', enum: [...APP_KINDS]},
      criticality: {...nullable('string'), description: 'From the register; null is a gap'},
      ownerName: {...text, description: 'The owner, by name only'},
      isOwnerActive: {type: 'boolean', description: 'False once the owner has left People: a gap'},
      archivedAt: {...nullable('string', {format: 'date-time'}), description: 'Archived in the register; the asset stays listed for the reports that named it'},
    }),
    evidence: {type: 'array', items: strict({id, url: text, label: text, createdAt: timestamp})},
    gaps: {type: 'array', items: {type: 'string', enum: [...ASSET_GAPS]}, description: 'What it still lacks; an unknown value is a gap, never a pass'},
    createdAt: timestamp,
    updatedAt: timestamp,
    removedAt: {...nullable('string', {format: 'date-time'}), description: 'When it stopped being the entity\'s asset; null while active'},
  }),
  EvidenceVersion: strict({
    id,
    version: {type: 'integer', minimum: 1},
    kind: {type: 'string', enum: [...EVIDENCE_KINDS]},
    collectedOn: day,
    expiresOn: day,
    url: {...nullable('string'), description: 'A link version: where the evidence is'},
    fileName: {...nullable('string'), description: 'A file version: its cleaned name'},
    contentType: nullable('string'),
    sizeBytes: nullable('integer'),
    sha256: {...nullable('string'), description: "A file version's SHA-256 checksum, kept when the evidence is replaced or its files are deleted"},
    scanStatus: {type: ['string', 'null'], enum: [...SCAN_STATUSES, null], description: 'A file waits for its malware scan (pending); only a clean one can be downloaded or count for a control'},
    scannedAt: nullable('string', {format: 'date-time'}),
    addedByUserId: nullable('string', {format: 'uuid'}),
    addedByName: text,
    reviewedByUserId: nullable('string', {format: 'uuid'}),
    reviewedByName: nullable('string'),
    reviewedAt: nullable('string', {format: 'date-time'}),
    filesDeletedAt: nullable('string', {format: 'date-time'}),
    isDownloadable: {type: 'boolean'},
    state: {type: 'string', enum: Object.values(EVIDENCE_STATE)},
    createdAt: timestamp,
  }),
  Evidence: strict({
    id,
    entityId: id,
    title: text,
    source: {...nullable('string'), description: 'Null is a gap'},
    scope: {...nullable('string'), description: 'Null is a gap'},
    owner: {oneOf: [personRef, {type: 'null'}], description: 'Null when nobody is accountable (none named, or no longer a member): a gap'},
    classification: {type: ['string', 'null'], enum: [...DATA_CLASSIFICATIONS, null]},
    isOnLegalHold: {type: 'boolean'},
    legalHoldReason: nullable('string'),
    legalHoldByName: nullable('string'),
    legalHoldAt: nullable('string', {format: 'date-time'}),
    archivedAt: nullable('string', {format: 'date-time'}),
    current: ref('EvidenceVersion'),
    versions: {type: 'array', items: ref('EvidenceVersion'), description: 'Newest first'},
    controlRefs: {type: 'array', items: text},
    assets: {type: 'array', items: strict({id, name: text})},
    retention: strict({
      measures: {type: 'array', items: {type: 'string', enum: [...RETENTION_MEASURES]}},
      unset: {type: 'array', items: {type: 'string', enum: [...RETENTION_MEASURES]}, description: 'Measures with no retention period set: its files are kept until one is'},
      keptUntil: {...nullable('string', {format: 'date'}), description: 'Its latest expiry plus the longest period of its measures; null while unknown or with no measure'},
    }),
    gaps: {type: 'array', items: {type: 'string', enum: [...EVIDENCE_GAPS]}},
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  RetentionPeriod: strict({
    measure: {type: 'string', enum: [...RETENTION_MEASURES]},
    retentionMonths: {...nullable('integer'), description: 'Months evidence is kept after it expires; null until set (no period is assumed)'},
    setByName: nullable('string'),
    updatedAt: nullable('string', {format: 'date-time'}),
  }),
  Finding: strict({
    id,
    entityId: id,
    title: text,
    severity: {type: 'string', enum: [...FINDING_SEVERITIES]},
    source: text,
    action: {...nullable('string'), description: 'The remediation; null is a gap'},
    owner: {oneOf: [personRef, {type: 'null'}], description: 'Null when nobody is accountable: a gap'},
    dueOn: nullable('string', {format: 'date'}),
    status: {type: 'string', enum: [...FINDING_STATUSES]},
    controlRefs: {type: 'array', items: text},
    retests: {
      type: 'array',
      description: 'The latest first',
      items: strict({id, result: {type: 'string', enum: [...RETEST_RESULTS]}, testedOn: day, note: nullable('string'), evidenceId: nullable('string', {format: 'uuid'}), recordedByUserId: nullable('string', {format: 'uuid'}), recordedByName: text, createdAt: timestamp}),
    },
    closureRationale: nullable('string'),
    rationaleByUserId: {...nullable('string', {format: 'uuid'}), description: 'Who wrote the rationale; they cannot close the finding on it'},
    rationaleByName: nullable('string'),
    rationaleAt: nullable('string', {format: 'date-time'}),
    closedAt: nullable('string', {format: 'date-time'}),
    closedByName: nullable('string'),
    closureBasis: {type: ['string', 'null'], enum: [...FINDING_CLOSURES, null]},
    gaps: {type: 'array', items: {type: 'string', enum: [...FINDING_GAPS]}},
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  AssessmentRegister: strict({
    entityId: id,
    today: day,
    schedule: {
      oneOf: [strict({firstDueOn: day, requiresIndependence: {type: 'boolean'}, hasMonthlyBoardPack: {type: 'boolean'}, approvedByName: text, approvedAt: timestamp}), {type: 'null'}],
      description: 'Null until the compliance owner sets and approves one: a gap',
    },
    cycle: strict({state: {type: 'string', enum: [...ASSESSMENT_CYCLE_STATES]}, dueOn: nullable('string', {format: 'date'})}),
    monthlyBoardPackDueOn: {
      ...nullable('string', {format: 'date'}),
      description:
        "A product default, not a CIMA filing. The month end of the oldest month the pack was on at the end of (in the entity's time zone) that no board decision covers, else the next, as the calendar shows it ([102]): before today means overdue. Switched off, only owed months count: null when none is",
    },
    monthlyBoardPacksOverdue: {...count, description: '[102] Months whose pack is overdue: the pack was on at their month end, which has passed, and no board decision is recorded in them'},
    assessments: {
      type: 'array',
      description: 'Newest first',
      items: strict({
        id,
        dueOn: day,
        status: {type: 'string', enum: [...ASSESSMENT_STATUSES]},
        packId: id,
        packVersion: {type: 'integer'},
        requiresIndependence: {type: 'boolean'},
        riskAppetite: nullable('string'),
        startedByUserId: nullable('string', {format: 'uuid'}),
        startedByName: text,
        submittedByUserId: nullable('string', {format: 'uuid'}),
        submittedByName: nullable('string'),
        submittedAt: nullable('string', {format: 'date-time'}),
        returnNote: nullable('string'),
        approvedByName: nullable('string'),
        approvedAt: nullable('string', {format: 'date-time'}),
        documents: {type: 'array', items: strict({evidenceId: id, title: text, purpose: {type: 'string', enum: [...ASSESSMENT_DOCUMENT_PURPOSES]}})},
        personnel: {type: 'array', items: strict({user: {oneOf: [strict({id, name: text}), {type: 'null'}], description: 'Null when they are no longer a member: a gap'}, responsibility: text})},
        attestations: {type: 'array', items: attestation},
        controls: {
          type: 'array',
          description: 'While it is not approved: the controls of its pack version that apply or are still undecided',
          items: strict({
            id,
            controlRef: text,
            sourceId: text,
            clauseRef: text,
            clauseHeading: text,
            status: {type: 'string', enum: [...CONTROL_STATUSES]},
            isApplicable: {type: 'boolean'},
            evidence: evidenceStates,
            isReviewed: {type: 'boolean'},
            openFindings: {type: 'integer'},
            attestation: {oneOf: [attestation, {type: 'null'}]},
          }),
        },
        participantUserIds: {type: 'array', items: id, description: 'Everyone who started, changed, attested or submitted it, kept for good'},
        ineligibleApproverUserIds: {type: 'array', items: id, description: 'Who may not approve it: everyone who worked on it, and where independence is required everyone named in its personnel now'},
        gaps: {type: 'array', items: {type: 'string', enum: [...ASSESSMENT_GAPS]}},
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    },
    latestApproved: {oneOf: [strict({id, dueOn: day, approvedAt: timestamp, approvedByName: text}), {type: 'null'}]},
    decisions: {
      type: 'array',
      description: 'Newest first',
      items: strict({id, assessmentId: nullable('string', {format: 'uuid'}), decidedOn: day, title: text, details: nullable('string'), recordedByName: text, createdAt: timestamp, actions: {type: 'array', items: boardAction}}),
    },
  }),
  ContinuityPlan: strict({
    id,
    entityId: id,
    title: text,
    scope: {...nullable('string'), description: 'Null is a gap'},
    owner: {oneOf: [personRef, {type: 'null'}], description: 'Null when nobody is accountable: a gap'},
    planEvidence: evidenceRef,
    backups: nullable('string'),
    backupEvidence: evidenceRef,
    assets: {
      type: 'array',
      description: 'The critical apps it covers (archived apps left out), with their RTO and RPO from the asset and their latest recorded test',
      items: strict({
        assetId: id,
        appId: id,
        name: text,
        criticality: {type: ['string', 'null'], enum: [...APP_CRITICALITIES, null]},
        rtoHours: nullable('integer'),
        rpoHours: nullable('integer'),
        latestResult: {...exerciseResult, description: 'Null: never tested, a gap'},
        latestPerformedOn: nullable('string', {format: 'date'}),
      }),
    },
    providers: {
      type: 'array',
      items: strict({providerId: id, name: text, alternative: nullable('string'), recoveryEvidence: evidenceRef, exitPlanEvidence: evidenceRef}),
    },
    exercises: {type: 'array', items: ref('RecoveryExercise'), description: 'Newest scheduled first'},
    gaps: {type: 'array', items: {type: 'string', enum: [...CONTINUITY_GAPS]}},
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  RecoveryExercise: strict({
    id,
    planId: id,
    asset: personRef,
    title: text,
    scheduledOn: day,
    isOverdue: {type: 'boolean', description: 'Its day has passed without a result'},
    isRecorded: {type: 'boolean', description: 'A recorded exercise is never changed'},
    performedOn: nullable('string', {format: 'date'}),
    isRecovered: nullable('boolean'),
    recoveryMinutes: {...minutes, description: 'Null: not measured (unknown)'},
    dataLossMinutes: {...minutes, description: 'Null: not measured (unknown, never a pass)'},
    targetRtoHours: {...nullable('integer'), description: "The app's RTO it is judged against: as it was when the result was recorded, the asset's current one until then"},
    targetRpoHours: nullable('integer'),
    rtoOutcome: exerciseResult,
    rpoOutcome: exerciseResult,
    result: {...exerciseResult, description: 'Pass only when recovered within the RTO with data loss within the RPO; anything unmeasured is unknown'},
    exceptions: nullable('string'),
    followUp: nullable('string'),
    evidence: evidenceRef,
    recordedByName: nullable('string'),
    recordedAt: nullable('string', {format: 'date-time'}),
    createdAt: timestamp,
  }),
  ReportSnapshot: strict({
    id,
    asOf: {...day, description: "The entity's day its records were read on"},
    packVersion: {...nullable('integer'), description: 'The active control pack version its clauses come from; null: no active pack, a gap'},
    status: {type: 'string', enum: [...REPORT_STATUSES], description: 'Draft until someone other than its generator approves it; approved never changes'},
    generatedByUserId: nullable('string', {format: 'uuid'}),
    generatedByName: text,
    generatedAt: timestamp,
    approvedByName: nullable('string'),
    approvedAt: nullable('string', {format: 'date-time'}),
    files: {
      type: 'array',
      description: 'The nine reports, in order, as frozen',
      items: strict({
        kind: {type: 'string', enum: [...CIMA_REPORT_KINDS]},
        rowCount: {type: 'integer', minimum: 0},
        csvSha256: {type: 'string', pattern: '^[0-9a-f]{64}$'},
        pdfSha256: {...nullable('string'), description: 'The approved PDF; null until approved'},
      }),
    },
  }),
  ExitTask: strict({
    id,
    entityId: id,
    arrangementId: id,
    provider: personRef,
    service: text,
    arrangementStatus: {type: 'string', enum: [...ARRANGEMENT_STATUSES]},
    kind: {type: 'string', enum: [...EXIT_TASK_KINDS]},
    title: text,
    dueOn: nullable('string', {format: 'date'}),
    status: {type: 'string', enum: [...EXIT_TASK_STATUSES]},
    isOverdue: {type: 'boolean'},
    disposalMethod: {type: ['string', 'null'], enum: [...DISPOSAL_METHODS, null]},
    evidence: evidenceRef,
    doneOn: nullable('string', {format: 'date'}),
    doneByName: nullable('string'),
    gaps: {type: 'array', items: {type: 'string', enum: [...CONTINUITY_GAPS]}, description: 'Data returned or destroyed whose evidence was archived since'},
    createdAt: timestamp,
  }),
  SecurityTask: strict({
    id,
    entityId: id,
    area: {type: 'string', enum: [...SECURITY_AREAS]},
    controlRef: {...text, description: 'The CIMA control it is evidence for: a failed result opens a finding about it'},
    coverage: {type: ['string', 'null'], enum: [...CONTROL_COVERAGES, null]},
    isExternalOnly: {type: 'boolean', description: 'Only outside evidence can satisfy its control: no result is imported for it, reviewed vault evidence evidences it'},
    cadenceMonths: {type: 'integer', minimum: 1, maximum: SECURITY_CADENCE_MONTHS_MAX},
    cadenceBasis: {type: 'string', enum: [...CADENCE_BASES]},
    cadenceInForceMonths: {
      type: 'integer',
      minimum: 1,
      maximum: SECURITY_CADENCE_MONTHS_MAX,
      description: 'The cadence staleness is judged by: the clause, or the last approved policy, else the product default. A policy waiting for approval never changes it',
    },
    cadenceClause: {...nullable('string'), description: 'The verified clause a clause cadence cites, such as R2 9.1(h)'},
    cadenceSetByUserId: nullable('string', {format: 'uuid'}),
    cadenceSetByName: nullable('string'),
    cadenceApprovedByName: nullable('string'),
    cadenceApprovedAt: nullable('string', {format: 'date-time'}),
    owner: {oneOf: [personRef, {type: 'null'}], description: 'Null when nobody is accountable: a gap'},
    evidence: {type: 'array', items: strict({id, title: text, collectedOn: day, expiresOn: day, state: {type: 'string', enum: Object.values(EVIDENCE_STATE)}, isReviewed: {type: 'boolean'}})},
    lastEvidencedOn: nullable('string', {format: 'date'}),
    dueOn: {...nullable('string', {format: 'date'}), description: 'Null when never evidenced: due now'},
    state: {type: 'string', enum: [...SECURITY_TASK_STATES], description: 'failed while a finding from its results is open; no_evidence is a gap; stale is never healthy'},
    openFindings: {type: 'array', items: strict({id, title: text, severity: {type: 'string', enum: [...FINDING_SEVERITIES]}})},
    gaps: {type: 'array', items: {type: 'string', enum: [...SECURITY_TASK_GAPS]}},
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  SecurityResult: strict({
    id,
    taskId: id,
    area: {type: 'string', enum: [...SECURITY_AREAS]},
    tool: {...text, description: 'The outside scanner or tester that produced it: App Register runs no scan'},
    reference: text,
    scope: text,
    performedOn: day,
    result: {type: 'string', enum: [...SECURITY_RESULTS]},
    severity: {type: ['string', 'null'], enum: [...FINDING_SEVERITIES, null]},
    remediation: nullable('string'),
    findingId: {...nullable('string', {format: 'uuid'}), description: 'The finding a fail opened, or the open finding a retest retested'},
    isRetest: {type: 'boolean'},
    importedByName: text,
    createdAt: timestamp,
  }),
  CriticalDependencyNotice: strict({
    id,
    title: text,
    externalId: nullable('string'),
    sourceUrl: nullable('string'),
    apps: {
      type: 'array',
      items: strict({appId: id, name: text, status: {type: 'string', enum: [...MATCH_STATUSES]}, assignee: {oneOf: [personRef, {type: 'null'}]}, gap: {type: ['string', 'null'], enum: [...NOTICE_REMEDIATION_GAPS, null]}}),
    },
  }),
  SecurityImportPlan: strict({
    rows: {
      type: 'array',
      items: strict({
        line: {type: 'integer', description: 'The line in the file (the header is line 1)'},
        area: text,
        reference: text,
        result: text,
        action: {type: 'string', enum: [...SECURITY_ROW_ACTIONS], description: 'add saves it (a fail opens a finding); retest records it on the open finding with the same area and reference; duplicate: already imported; error: see errors'},
        errors: {type: 'array', items: text},
      }),
    },
    counts: strict(Object.fromEntries(SECURITY_ROW_ACTIONS.map((action) => [action, {type: 'integer'}]))),
    planHash: {...text, description: 'Pass to the commit, which refuses if the file or the register changed since'},
  }),
  AssetOrphan: strict({
    app: strict({id, name: text, kind: {type: 'string', enum: [...APP_KINDS]}, archivedAt: nullable('string', {format: 'date-time'})}),
    reasons: {type: 'array', items: {type: 'string', enum: [...ORPHAN_REASONS]}},
  }),
  CimaIncidentSummary: strict(incidentSummaryProperties),
  CimaIncident: strict({
    ...incidentSummaryProperties,
    impact: nullable('string'),
    response: nullable('string'),
    recovery: nullable('string'),
    findings: nullable('string'),
    checks: strict(Object.fromEntries(CIMA_INCIDENT_CHECKS.map((check) => [check, strict({status: {type: 'string', enum: [...CIMA_INCIDENT_CHECK_STATUSES]}, note: nullable('string')})]))),
    affected: {type: 'array', items: strict({id, kind: {type: 'string', enum: [...CIMA_INCIDENT_AFFECTED_KINDS]}, appId: nullable('string', {format: 'uuid'}), name: text})},
    chronology: {type: 'array', items: strict({id, occurredAt: timestamp, description: text, recordedBy: text, createdAt: timestamp})},
    corrections: {
      type: 'array',
      description: 'Appended, never edited: the value before and after, who made it and why',
      items: strict({id, field: {type: 'string', enum: [...CIMA_INCIDENT_CORRECTION_FIELDS]}, fromValue: text, toValue: text, reason: text, recordedBy: text, createdAt: timestamp}),
    },
    notifications: {
      type: 'array',
      items: strict({
        id,
        kind: {type: 'string', enum: [...NOTIFICATION_KINDS]},
        status: {type: 'string', enum: [...NOTIFICATION_STATUSES]},
        body: text,
        draftedBy: text,
        approvedBy: nullable('string'),
        approvedAt: nullable('string', {format: 'date-time'}),
        sentAt: nullable('string', {format: 'date-time'}),
        sentMethod: {type: ['string', 'null'], enum: [...NOTIFICATION_METHODS, null]},
        sentRecordedBy: nullable('string'),
        sentRecordedAt: {...nullable('string', {format: 'date-time'}), description: 'When the send was recorded in App Register'},
        createdAt: timestamp,
      }),
    },
    hasNoOneToAlert: {type: 'boolean', description: 'Material or potentially material, not alerted, and no compliance owner to email'},
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  SharedSummary: strict({
    workspaceName: text,
    sharedBy: {...text, description: 'The only person named: owners are initials, and no email is ever included'},
    expiresAt: timestamp,
    asOf: timestamp,
    appCount: {type: 'integer', minimum: 0},
    checked: nullable('string'),
    attention: strict({
      items: {type: 'array', items: strict({appId: id, appName: text, why: text, pill: strict({label: text, variant: text}), ownerInitials: text})},
      kinds: text,
      isLoud: {type: 'boolean'},
    }),
    dates: {type: 'array', items: strict({key: text, date: text, appName: text, what: text, tag: strict({label: text, tone: text})})},
    portfolio: strict({total: {type: 'integer'}, healthy: {type: 'integer'}, attention: {type: 'integer'}, notMonitored: {type: 'integer'}}),
    sourcesNote: nullable('string'),
  }),
  WorkspaceUser: strict({
    id,
    name: text,
    email: {type: 'string', format: 'email'},
    role: {type: 'string', enum: [...MEMBER_ROLES]},
    createdAt: timestamp,
  }),
  ScoreSnapshot: strict({
    id,
    score: nullable('integer', {minimum: 0, maximum: HEALTH_MAX_SCORE}),
    status: healthStatus,
    coverage: strict({checked: {type: 'integer', minimum: 0}, total: {type: 'integer', minimum: 0}}),
    scoringVersion: {type: 'string', enum: [...SCORING_VERSIONS]},
    cause: {type: 'string', enum: [...SCORE_CAUSES], description: 'What made it change: a check, an edit, dates passing, a scoring switch, or the daily run (also the first baseline)'},
    computedAt: timestamp,
    deductions: {type: 'array', items: ref('Deduction'), description: 'Largest first'},
    reason: {type: 'string', description: '[45] Why it changed from the snapshot before: the cause and the deductions that came or went, a status, coverage or scoring version that moved. The first is the baseline.'},
  }),
  DimensionHealth: strict({
    status: {
      ...healthStatus,
      description: 'From the points this dimension lost. na: the app records nothing for it, or none of it is monitored and checked. stale: a source behind it failed on its latest check (the last good reading is kept)',
    },
    deductions: {type: 'array', items: ref('Deduction'), description: 'Largest first'},
  }),
  Health: {
    ...strict({
      score: {
        ...nullable('integer', {minimum: 0, maximum: HEALTH_MAX_SCORE}),
        description:
          'null when no monitored dimension has anything checked: no dependencies or none of them checked yet, ' +
          'and no monitored hosting or none of it checked yet',
      },
      status: healthStatus,
      dimensions: strict(
        Object.fromEntries(
          HEALTH_DIMENSIONS.map((dimension) => [
            dimension,
            {oneOf: [ref('DimensionHealth'), {type: 'null'}], description: 'null: not monitored yet'},
          ]),
        ),
      ),
      staleSince: {
        ...nullable('string', {format: 'date-time'}),
        description: 'When the oldest reading still shown was taken, if a later check of its source failed; a clean reading is then stale, never ok',
      },
      hasFailedCheck: {type: 'boolean', description: 'A check of some source failed on its latest attempt, even with no good reading before it'},
      scoringVersion: {type: 'string', enum: [...SCORING_VERSIONS], description: 'The scoring that produced the score (the workspace setting; docs/product/scoring.md)'},
      coverage: strict({
        checked: {type: 'integer', minimum: 0, description: 'Monitorable items (npm dependencies, monitored hosting rows) with a reading, current or stale'},
        total: {type: 'integer', minimum: 0, description: 'Monitorable items the app records'},
      }),
    }),
    description:
      `Starts at ${HEALTH_MAX_SCORE} and loses the points of every deduction (floor 0). ` +
      `Below ${HEALTH_CRITICAL_BELOW} is critical, below ${HEALTH_ATTENTION_BELOW} is attention, otherwise ok. ` +
      `\`${HEALTH_DIMENSION.dependencies}\` and \`${HEALTH_DIMENSION.hosting}\` are monitored; ` +
      `\`${HEALTH_DIMENSION.licence}\` and \`${HEALTH_DIMENSION.pricing}\` count only the licensing and pricing notices a person entered (until handled) ` +
      `and, for licence, an undecided cancellation deadline; with none they are null (not monitored). ` +
      `Hosting loses ${HOSTING_POINTS.pastEndOfSupport} per row past its end-of-support date, ` +
      `${HOSTING_POINTS.endOfSupportSoon} per row within ${END_OF_SUPPORT_SOON_DAYS} days of it, ` +
      `${HOSTING_POINTS.outage} per outage and ${HOSTING_POINTS.notice} per other provider notice (each incident once).`,
  },
  DependencyImport: strict({
    added: count,
    updated: {...count, description: 'Known dependencies whose version changed'},
    unchanged: count,
    removed: {...count, description: 'Imported earlier and no longer in the file'},
  }),
  DependencyRefresh: strict(refreshCounts),
  CheckNowRead: strict({
    status: {type: 'string', enum: [...CHECK_READ_STATUSES], description: 'read: a package file was read; failed: the read failed or found none (the last good read is named); not_linked: no repository'},
    provider: nullable('string', {enum: [...SOURCE_PROVIDERS, null]}),
    repository: {...nullable('string'), description: 'The repository the read found linked (if the read could not start, the one linked when the check began): owner/name on GitHub, organization/project/name on Azure DevOps'},
    branch: {...nullable('string'), description: 'The branch read (the default branch), on a read that worked'},
    file: {...nullable('string', {enum: [...MANIFEST_FILES, null]}), description: 'The file read; on a failed read, the file of the last good read'},
    error: {...nullable('string'), description: 'Why the read failed (the token, the file, the code host or Check now running out of time, the link changing during the check)'},
    lastGoodReadAt: {...nullable('string', {format: 'date-time'}), description: 'The last read that brought a package file: the date of the versions checked when this one failed'},
  }),
  CheckNowNotice: strict(checkNowNotice),
  CheckNowChange: strict({kind: {type: 'string', enum: [...PACKAGE_CHANGE_KINDS]}, name: text, from: nullable('string'), to: nullable('string')}),
  CheckNow: strict({
    refresh: ref('DependencyRefresh'),
    notChecked: {
      ...count,
      description: `Packages whose current version this check did not answer: Check now starts no work after ${CHECK_NOW_DEADLINE_MS / 1000} s, and an answer is dropped when another write moves the package on meanwhile. They keep what they had and go first next time`,
    },
    indirectNotKnown: {...count, description: '[130] Indirect packages this check did not answer for: never answered, OSV did not answer, or Check now ran out of time first. Their advisories are not known: unknown, never a pass'},
    notices: {
      type: 'string',
      enum: [...CHECK_NOTICES_STATUSES],
      description: 'updated: the notices were updated; failed: they could not be; not_checked: Check now ran out of time before the check. Unless updated, `resolved` and `stillOpen` may be out of date and the result is incomplete',
    },
    read: ref('CheckNowRead'),
    changes: {
      type: 'array',
      description: 'Packages this read added, removed or moved to another version (empty: no package changes)',
      items: ref('CheckNowChange'),
    },
    notApplied: {
      type: 'array',
      description: `While production deploys say what runs (a production deploy report in the last ${DEPLOYS_ARE_TRUTH_DAYS} days), a read only adds packages: the versions it found that differ, which show once deployed`,
      items: ref('CheckNowChange'),
    },
    productionDeploy: {
      ...nullable('object'),
      description: 'The latest production deploy report while deploys say what runs, else null',
      properties: {buildId: text, receivedAt: timestamp},
      required: ['buildId', 'receivedAt'],
      additionalProperties: false,
    },
    githubDeploy: {
      ...nullable('object'),
      description:
        "[155] What a GitHub read found of the repository's production deploys (GitHub deployments): read (the newest successful one, recorded as a production deploy report unless recorded before), no_lockfile (its commit has no lockfile: nothing recorded), none, no_access (the token can't read Deployments), rate_limited ([156] GitHub's rate limit was reached: they are read next time), or failed (GitHub's answer could not be used this time; the read goes on). Null on Azure DevOps, or with no read or a failed one",
      properties: {status: {type: 'string', enum: [...GITHUB_DEPLOY_READS]}, deployedAt: nullable('string', {format: 'date-time'}), commit: nullable('string')},
      required: ['status', 'deployedAt', 'commit'],
      additionalProperties: false,
    },
    resolved: {
      type: 'array',
      description: 'The notice matches on this app that this check closed, each with the package (component) it was about: on a package whose current version this check answered, one this read removed, or [130] an indirect package the app had when the check began',
      items: strict({...checkNowNotice, component: {...text, description: 'The package (or other component) the notice was about'}}),
    },
    stillOpen: {
      type: 'array',
      description: 'Each package with a notice still open for this app (new or reviewing, or a snooze whose date has come): upgrade it past those advisories (an indirect one through the package that brings it in), mark them Not affected ([129], a signed-in person) if the version is fixed outside the registry, or record why the risk is accepted. Empty: none open, which is nothing to do only when the read worked (or no repository is linked), `refresh.notFound`, `refresh.unavailable`, `refresh.invalidVersion`, `notChecked` and `indirectNotKnown` are 0 and `notices` is updated',
      items: strict({
        name: text,
        currentVersion: {...text, description: 'For an indirect package, the versions its open notices are on, comma separated'},
        isIndirect: {type: 'boolean', description: '[130] An indirect package, brought in by another package'},
        sourceHost: {...nullable('string'), description: sourceHostDescription},
        notices: {type: 'array', items: ref('CheckNowNotice')},
      }),
    },
    storedVersions: {
      type: 'array',
      description: 'The versions checked that this read did not give (all of them with no read or a failed read; with deploys saying what runs, those the file differs on): where they came from, by the latest change-log fact for each package from a repository read or a production deploy report, how many, and the latest of their changes. `unknown`: no fact gives the version (entered by hand or from a file sent to the import API), so `at` is null. They may be out of date',
      items: strict({origin: {type: 'string', enum: [...STORED_VERSIONS_ORIGINS]}, packages: count, at: nullable('string', {format: 'date-time'})}),
    },
  }),
  WorkspaceDependencyRefresh: strict({
    apps: {...count, description: 'Active apps with dependencies'},
    ...refreshCounts,
    notRead: {...count, description: '[110] Apps the daily job call\'s deadline stopped before every package was asked: they keep what they had'},
  }),
  PackageFile: {
    type: 'object',
    description:
      'An npm package.json or package-lock.json (lockfileVersion 2 or 3), or [132] a pnpm-lock.yaml (lockfileVersion 6 or 9: the root project is read, other workspace projects are listed as not read), sent as it is on disk; [133] or a yarn.lock (classic or Berry) with its package.json as one JSON body `{"lockfile": "<yarn.lock text>", "packageJson": "<package.json text>"}`. ' +
      'A JSON file must have `lockfileVersion` and `packages`, or at least one of `dependencies`, `devDependencies` and ' +
      `\`optionalDependencies\` (an empty one counts). At most ${DEPENDENCY_IMPORT_MAX_BYTES / BYTES_PER_MB} MB.`,
  },
  DependencyInput: input(dependencyFields, ['name', 'currentVersion']),
  DependencyPatch: input(dependencyFields),
  Hosting: strict({id, appId: id, ...hostingFields, ...hostingCheckFields, createdAt: timestamp, updatedAt: timestamp}),
  HostingIncident: strict({
    title: text,
    impact: {type: 'string', enum: [...INCIDENT_IMPACTS]},
    scope: {
      type: 'string',
      enum: [...INCIDENT_SCOPES],
      description:
        'service: the feed names this service or region. provider: a notice, not an outage on this row: the feed only names ' +
        'the provider, names other regions in free text, or names regions this row’s region cannot be compared with.',
    },
    url: {
      ...nullable('string', {format: 'uri'}),
      description: "An https link on the provider's own status host; null when the feed gave no such link",
    },
    startedAt: nullable('string', {format: 'date-time'}),
  }),
  WorkspaceHostingRefresh: strict({
    apps: {...count, description: 'Active apps a hosting answer was stored for'},
    hosting: {...count, description: 'Hosting rows an answer was stored on'},
    failedSources: {type: 'array', items: text, description: 'Sources that could not be read, each named once'},
    notRead: {...count, description: '[110] Hosting rows the daily job call\'s deadline left unchecked: they keep what they had'},
  }),
  HostingCatalog: strict({
    providers: {
      type: 'array',
      items: strict({
        name: text,
        isStatusMonitored: {type: 'boolean'},
        services: {
          type: 'array',
          items: strict({
            name: text,
            hasVersion: {type: 'boolean'},
            hasRuntime: {type: 'boolean'},
            isEndOfSupportTracked: {type: 'boolean'},
          }),
        },
      }),
    },
    runtimes: {type: 'array', items: strict({name: text})},
  }),
  HostingInput: input(hostingFields, ['provider', 'service']),
  HostingPatch: input(hostingFields),
  ApiKey: strict({
    id,
    name: text,
    keyPrefix: text,
    scopeLabel: text,
    scopes: {type: 'array', items: {type: 'string', enum: [...API_KEY_SCOPES]}},
    createdAt: timestamp,
    expiresAt: nullable('string', {format: 'date-time'}),
    lastUsedAt: nullable('string', {format: 'date-time'}),
    status: {type: 'string', enum: [...API_KEY_STATUSES]},
    revokedAt: nullable('string', {format: 'date-time'}),
    /** Present only on create; null on an Idempotency-Key replay. Never stored. */
    key: nullable('string'),
    /** [85] The one application a deploy key reports for; null for every other key. */
    appId: nullable('string', {format: 'uuid'}),
  }, ['key', 'revokedAt']),
  ApiKeyInput: input(
    {
      name: {type: 'string', maxLength: API_KEY_NAME_MAX_LENGTH},
      expiresOn: nullable('string', {format: 'date', description: 'YYYY-MM-DD; omit or null for no expiry'}),
      purpose: {type: 'string', enum: [...API_KEY_PURPOSES], description: '[85] register (default): the applications register; deploys: only POST /api/apps/{id}/deploy-reports, for a CI pipeline'},
      appId: {type: 'string', format: 'uuid', description: '[85] Required with purpose deploys, refused otherwise: the one application the deploy key reports for'},
    },
    ['name'],
  ),
  DeployReport: strict({
    id,
    appId: id,
    buildId: text,
    environment: text,
    component: text,
    commit: text,
    branch: {...nullable('string'), description: '[150] The branch the build came from; null when the report named none'},
    packageCount: {type: 'integer'},
    receivedAt: timestamp,
    changes: strict({added: {type: 'integer'}, removed: {type: 'integer'}, changed: {type: 'integer'}, noticesResolved: {type: 'integer'}}),
  }),
  DeployFact: strict({
    id,
    kind: {type: 'string', enum: [...CHANGE_KINDS], description: 'package_added, package_removed, package_changed or notice_resolved'},
    subject: {...text, description: 'The package'},
    fromValue: nullable('string', {description: 'The version before (removed, changed or resolved)'}),
    toValue: nullable('string', {description: 'The version after (added, changed or resolved)'}),
    notice: {
      oneOf: [strict({id, title: text, severity: {type: 'string', enum: [...NOTICE_SEVERITIES]}, externalId: nullable('string'), sourceName: text}), {type: 'null'}],
      description: 'The notice a notice_resolved fact names; null for a package fact',
    },
  }),
  DeployReportDetail: strict({
    id,
    appId: id,
    buildId: text,
    environment: text,
    component: text,
    commit: {...text, description: 'The full commit'},
    branch: {...nullable('string'), description: '[150] The branch the build came from; null when the report named none'},
    packageCount: {type: 'integer'},
    receivedAt: timestamp,
    changes: {
      ...strict({added: {type: 'integer'}, removed: {type: 'integer'}, changed: {type: 'integer'}, noticesResolved: {type: 'integer'}}),
      description: `What the report changed; all zero for a report of an environment other than ${DEPLOY_ENVIRONMENT_PRODUCTION}, which changes nothing`,
    },
    facts: {
      type: 'array',
      maxItems: DEPLOY_REPORT_FACTS_MAX,
      items: ref('DeployFact'),
      description: `What a ${DEPLOY_ENVIRONMENT_PRODUCTION} report changed: notices resolved first, then by kind and package; at most ${DEPLOY_REPORT_FACTS_MAX}, while changes counts them all. Empty for another environment's report`,
    },
    differencesFromProduction: {
      ...strict({
        count: {type: 'integer', description: 'How many packages it ran differently from production'},
        packages: {
          type: 'array',
          maxItems: DEPLOY_REPORT_FACTS_MAX,
          items: strict({
            id,
            name: text,
            version: nullable('string', {description: 'The version this environment ran; null when production has a package it lacks'}),
            productionVersion: nullable('string', {description: 'The version production ran then; null when production lacks the package'}),
          }),
          description: `At most ${DEPLOY_REPORT_FACTS_MAX}, while count counts them all`,
        },
      }),
      description: `What a report of another environment ran differently from ${DEPLOY_ENVIRONMENT_PRODUCTION} when it was reported; count 0 and no packages for a ${DEPLOY_ENVIRONMENT_PRODUCTION} report`,
    },
  }),
  Proposal: strict({
    id,
    app: {oneOf: [strict({id, name: text}), {type: 'null'}], description: '[87] Null for a new SaaS app not accepted yet; once accepted, the app it became'},
    source: {type: 'string', enum: [...SYNC_SOURCES]},
    sourceLabel: text,
    kind: {type: 'string', enum: [...PROPOSAL_KINDS]},
    subjectName: {...text, description: 'What is proposed, such as a vendor'},
    subjectDetail: nullable('string'),
    evidence: {...text, description: 'What the source saw, such as the package that arrived'},
    buildId: nullable('string'),
    status: {type: 'string', enum: [...PROPOSAL_STATUSES]},
    decidedBy: nullable('string'),
    decidedAt: nullable('string', {format: 'date-time'}),
    proposedAt: timestamp,
  }),
  ChangeFact: strict(changeFactProperties),
  ResolvedChange: strict({
    ...changeFactProperties,
    notice: strict({id, title: text, severity: {type: 'string', enum: [...NOTICE_SEVERITIES]}, externalId: nullable('string'), sourceName: text}),
  }),
  MonitoringSource: strict({
    id: text,
    name: text,
    monitors: text,
    status: {type: 'string', enum: [...MONITORING_SOURCE_STATUSES], description: 'reachable: its latest attempt answered; unavailable: it failed; configured: never asked'},
    lastRefreshedAt: {...nullable('string', {format: 'date-time'}), description: 'When it last answered'},
    lastAttemptAt: {...nullable('string', {format: 'date-time'}), description: 'When it was last asked (null before checks were recorded)'},
    lastError: {...nullable('string'), description: 'Why the latest attempt failed; null when it answered'},
    appNames: {type: 'array', items: text, description: 'The active apps whose findings come from it'},
    url: text,
  }),
  ConnectedSource: strict({
    id: {...text, description: "A code-host token's id; the kind for Azure, Entra ID, deploy reports and assistants"},
    kind: {type: 'string', enum: [...CONNECTED_SOURCE_KINDS]},
    scope: {...nullable('string'), description: "A token's label, or the tenant id of Azure or Entra ID; null for deploy reports and assistants"},
    status: {
      type: 'string',
      enum: [...SOURCE_SYNC_STATUSES],
      description:
        'failing: the last read failed, or a revoked token is still used by active applications (never shown as fine); partial: part of it could not be read; not_read_yet: not read since it was connected or its secret or token was replaced (lastSyncAt then keeps the read before), a repository of the token not read yet, no deploy report yet, or no assistant connected now (its sessions expired)',
    },
    lastSyncAt: {...nullable('string', {format: 'date-time'}), description: 'When it last answered: the last good read, deploy report, or assistant that connected'},
    lastFailedAt: {...nullable('string', {format: 'date-time'}), description: 'When the failing read was tried; null unless failing'},
    error: {...nullable('string'), description: 'What went wrong (failing) or could not be read (partial), and how to fix it where the source says; never a secret'},
    nextRunAt: {...nullable('string', {format: 'date-time'}), description: 'The daily job’s next run; null for deploy reports (sent by each build), assistants (they ask) and a revoked token (no run can fix it)'},
    appsFed: {...nullable('integer'), description: 'Active applications it feeds through real links (repositories read, Azure resources, Entra ID apps, deploy reports); null for assistants'},
    appsNotUpdated: {type: 'integer', description: 'Active applications not being updated from it while it fails'},
    connectedNow: {...nullable('integer'), description: 'Assistants connected now; null for every other source'},
    repositories: {...nullable('integer'), description: "A token's repositories of active applications; null for every other source"},
    repositoriesNotRead: {...nullable('integer'), description: 'Of those, the ones not read yet: never read, or not since the token was replaced; null for every other source'},
    isRevoked: {type: 'boolean', description: 'A revoked token that active applications still use: add a token that can read their repositories, and each application with a Code link is linked to it once it is connected (or relink one with POST /api/apps/{id}/repository)'},
    codeLinksNotRead: {
      oneOf: [ref('AppsNamed'), {type: 'null'}],
      description: "[143] A token's code host: active applications whose Code link there no connected token reads yet; null for every other source",
    },
    codeLinksMissing: {
      oneOf: [ref('AppsNamed'), {type: 'null'}],
      description: "[143] A token's code host: active applications with code (not bought, not infrastructure or a physical asset) that have no Code link; null for every other source",
    },
  }),
  AppsNamed: strict({
    total: {type: 'integer', description: 'How many active applications'},
    names: {type: 'array', items: text, description: `The first ${CODE_LINK_APPS_NAMED} of their names, by name`},
  }),
  PlannedEmail: strict({
    appId: id,
    appName: text,
    deadline: {type: 'string', format: 'date'},
    offsetDays: {type: 'integer'},
    dueOn: {type: 'string', format: 'date'},
    recipients: {type: 'array', items: text, description: 'Names (never addresses)'},
  }),
  AlertDelivery: strict({
    id,
    appId: id,
    appName: text,
    recipient: {...text, description: 'Name (never an address)'},
    deadline: {type: 'string', format: 'date'},
    offsetDays: {type: 'integer'},
    status: {type: 'string', enum: [...DELIVERY_STATUSES], description: 'skipped: no longer right to send (the reason is in lastError); never sent'},
    attempts: {type: 'integer', minimum: 0},
    lastError: {...nullable('string'), description: "The error's name only, or why it was skipped"},
    nextAttemptAt: {...nullable('string', {format: 'date-time'}), description: 'Null once no tries are left'},
    sentAt: nullable('string', {format: 'date-time'}),
    provider: {...nullable('string', {enum: [...EMAIL_PROVIDERS, null]}), description: 'The email backend that took it; sink means recorded only, never delivered'},
    createdAt: timestamp,
  }),
  DigestSettings: strict({
    isSendingEnabled: {type: 'boolean', description: 'Whether the daily job sends the weekly digest'},
    isSentWhenEmpty: {type: 'boolean', description: 'Whether someone with nothing new still gets it (off: no email for an empty week)'},
    timeZone: {...text, description: 'The IANA time zone whose Monday-to-Sunday weeks the digest covers'},
    recipientIds: {type: 'array', items: id, description: 'Active people who get it'},
  }),
  DigestDelivery: strict({
    id,
    recipient: {...text, description: 'Name (never an address)'},
    weekStart: {type: 'string', format: 'date', description: 'The Monday of the week it covers'},
    status: {type: 'string', enum: [...DELIVERY_STATUSES], description: 'skipped: nothing new for their applications'},
    itemCount: {type: 'integer', minimum: 0},
    attempts: {type: 'integer', minimum: 0},
    lastError: {...nullable('string'), description: "The error's name only, or why it was skipped"},
    sentAt: nullable('string', {format: 'date-time'}),
    provider: {...nullable('string', {enum: [...EMAIL_PROVIDERS, null]}), description: 'The email backend that took it; sink means recorded only, never delivered'},
  }),
  DigestWeek: strict({start: {type: 'string', format: 'date'}, end: {type: 'string', format: 'date'}}),
  EntraConnection: strict({
    id,
    tenantId: {...id, description: 'The directory (tenant) id of the app registration'},
    clientId: {...id, description: 'The application (client) id of the app registration'},
    hint: {...text, description: 'The last four characters of the client secret; the secret itself is never answered'},
    isConnected: {type: 'boolean', description: 'False once disconnected: the secret is wiped and the reads stop'},
    lastAttemptAt: nullable('string', {format: 'date-time'}),
    lastSuccessAt: {...nullable('string', {format: 'date-time'}), description: 'The last read that answered; older than lastAttemptAt means the apps shown are stale'},
    lastError: {...nullable('string'), description: 'Why the latest read failed (never the secret)'},
    signInsCountedAt: {...nullable('string', {format: 'date-time'}), description: `When the people who signed in (last ${ENTRA_SIGN_IN_WINDOW_DAYS} days) were last counted`},
    signInsError: {...nullable('string'), description: 'Why the latest read could not count sign-ins (a permission or licence missing): the counts are then the earlier ones, never zero'},
    credentialsChangedAt: {...nullable('string', {format: 'date-time'}), description: 'When the credentials were set, while no read has worked with them yet (not checked); null once one has'},
    apps: {type: 'integer', description: 'SaaS apps the reads listed (Microsoft first-party apps excluded)'},
    appsInRegister: {type: 'integer', description: 'How many of them are active applications in the register'},
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  EntraSync: strict({
    isOk: {type: 'boolean', description: 'False: nothing was written, and the connection says why (stale, never "nothing found")'},
    apps: {...nullable('integer'), description: 'SaaS apps listed; null when the read failed (nothing was listed, which is not zero apps)'},
    proposed: {type: 'integer', description: 'New SaaS apps proposed for the register'},
    facts: {type: 'integer', description: 'Changes in how many people signed in to an app in the register'},
    isCounted: {type: 'boolean', description: 'Whether sign-ins were counted this time'},
    error: {...nullable('string'), description: 'Why the read failed, or why sign-ins could not be counted'},
  }),
  DiscoveryOutcome: strict({
    source: {type: 'string', enum: [...SYNC_SOURCES]},
    name: {...nullable('string'), description: 'The organisation (and project) read; null for Microsoft Entra ID'},
    isOk: {type: 'boolean'},
    found: {type: 'integer', minimum: 0},
    proposed: {type: 'integer', minimum: 0, description: 'New candidates; one already proposed (or ignored) is not proposed again'},
    isCapped: {type: 'boolean', description: 'The read stopped at the most repositories one organisation or project is read for, with more left unread'},
    total: {...nullable('integer'), description: 'How many repositories the organisation or project has in all, when the code host says; null: not known (GitHub says only that more follow)'},
    error: {...nullable('string'), description: 'Why it could not be read: never read as "nothing found"'},
  }),
  DiscoverySource: strict({
    source: {type: 'string', enum: [...DISCOVERY_SOURCES]},
    connections: {type: 'array', items: strict({name: nullable('string'), found: {...nullable('integer'), description: 'Repositories listed by the last read, or the SaaS apps or Azure resources found; null before the first read'}, isCapped: {type: 'boolean', description: 'The last read stopped at the cap with more left unread'}, total: {...nullable('integer'), description: 'How many repositories in all, when the code host says'}})},
  }),
  AddedWithoutRepository: strict({
    appId: {type: 'string', format: 'uuid'},
    app: {type: 'string'},
    repository: {type: 'string', description: 'organisation[/project]/name: link it from the app'},
  }),
  Candidate: strict({
    id: {...id, description: 'The proposal id'},
    name: text,
    kind: {type: 'string', enum: [...APP_KINDS]},
    source: {type: 'string', enum: [...SYNC_SOURCES]},
    sourceLabel: text,
    location: {...nullable('string'), description: 'The organisation (and project) a repository was found in; the subscription and resource group of an Azure group'},
    description: nullable('string'),
    leftOutReason: {...nullable('string'), enum: [...Object.values(CANDIDATE_LEFT_OUT_REASON), null], description: 'Why it starts unticked'},
    guessedOwner: {oneOf: [strict({id, name: text}), {type: 'null'}], description: 'The active person whose email exactly matched the latest commit or push; null: no owner yet'},
    packageCount: {...nullable('integer'), description: 'Packages its manifest declares; null: none, or see readError'},
    detail: {...nullable('string'), description: 'A SaaS app: how many people signed in; an Azure group: the kinds of its resources'},
    readError: {...nullable('string'), description: 'Why its packages or owner could not be read'},
    resources: {type: 'array', items: strict({name: text, kind: text, environment: nullable('string')}), description: 'An Azure group: its resources, added as one application; empty for any other'},
    registerApp: {oneOf: [strict({id, name: text}), {type: 'null'}], description: 'A repository or Azure group: the active application of its name already in the register, to link it to (see leftOutReason)'},
    foundAt: timestamp,
  }),
  SourceCredential: strict({
    id,
    provider: {type: 'string', enum: [...SOURCE_PROVIDERS]},
    label: text,
    hint: {...text, description: 'The last four characters of the token; the token itself is never answered'},
    isRevoked: {type: 'boolean'},
    repositories: {type: 'integer', description: 'How many linked repositories use it'},
    organization: {...nullable('string'), description: '[84] The GitHub organisation or Azure DevOps organization whose repositories "Find my applications" reads; null: a token for linking only'},
    project: {...nullable('string'), description: '[84] Azure DevOps: the project whose repositories are read; null for GitHub'},
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  AzureConnection: strict({
    tenantId: id,
    clientId: id,
    hint: {...text, description: 'The last four characters of the client secret; the secret itself is never answered'},
    connectedAt: timestamp,
    updatedAt: timestamp,
    lastAttemptAt: nullable('string', {format: 'date-time'}),
    lastSuccessAt: {...nullable('string', {format: 'date-time'}), description: 'The last read that worked'},
    lastError: {...nullable('string'), description: 'Why the last read failed, and how to fix it'},
    subscriptionCount: {...nullable('integer'), description: 'Subscriptions the last good read could see'},
    skippedCount: {...nullable('integer'), description: 'Rows the last good read skipped: their values were not ones Azure could have'},
    resourceCount: {type: 'integer'},
    linkedCount: {type: 'integer', description: 'Resources linked to an app, by its tag or by a person'},
    unlinked: {
      type: 'array',
      maxItems: AZURE_UNLINKED_SHOWN,
      items: strict({
        id,
        name: text,
        kind: {type: 'string', enum: [...AZURE_RESOURCE_KINDS]},
        place: {...text, description: "Its resource group, and a database's server"},
        subscriptionName: nullable('string'),
      }),
    },
  }),
  AzureSync: strict({
    isOk: {type: 'boolean'},
    error: {...nullable('string'), description: 'Why the read failed, and how to fix it'},
    resources: {type: 'integer'},
    linked: {type: 'integer'},
    proposed: {type: 'integer', description: 'New proposals: link a resource to an app, or add it as an environment'},
    facts: {type: 'integer', description: 'Runtime changes recorded in the change log'},
    skipped: {type: 'integer', description: 'Rows whose values were not ones Azure could have'},
  }),
  Repository: strict({
    appId: id,
    provider: {type: 'string', enum: [...SOURCE_PROVIDERS]},
    owner: {...text, description: 'GitHub: the account or organization. Azure DevOps: the organization'},
    project: {...nullable('string'), description: '[43] Azure DevOps: the project; null for GitHub'},
    name: text,
    credentialId: id,
    defaultBranch: nullable('string'),
    lastPushAt: nullable('string', {format: 'date-time'}),
    isArchived: nullable('boolean'),
    manifestFile: {...nullable('string', {enum: [...MANIFEST_FILES, null]}), description: 'Which agreed file the dependencies came from'},
    syncedAt: {...nullable('string', {format: 'date-time'}), description: 'The last read that worked'},
    syncError: {...nullable('string'), description: 'Why the last read failed, or that no manifest was found'},
  }),
  Relationship: strict({
    id,
    appId: id,
    appName: text,
    isAppArchived: {type: 'boolean', description: 'The app that depends is archived'},
    targetKind: {type: 'string', enum: [...RELATIONSHIP_TARGETS]},
    targetAppId: {...nullable('string', {format: 'uuid'}), description: 'When the target is another app'},
    targetName: {...text, description: "The other app's name, or the API, data store or service"},
    isTargetArchived: {type: 'boolean'},
    description: nullable('string'),
    verification: {type: 'string', enum: [...RELATIONSHIP_VERIFICATIONS], description: 'How it is known: entered by a person, or imported from a source. Nothing unverified is stored'},
    verifiedBy: {...text, description: 'Who entered it, or the source it was imported from'},
    createdAt: timestamp,
  }),
  RepositoryChoice: strict({
    owner: {...text, description: 'GitHub: the organisation. Azure DevOps: the organization. What linking it sends as owner'},
    project: {...nullable('string'), description: 'Azure DevOps: the project; null for GitHub'},
    name: text,
    isArchived: {type: 'boolean', description: 'Archived on GitHub (or disabled there), or disabled on Azure DevOps'},
  }),
  RepositorySync: strict({appId: id, isOk: {type: 'boolean'}, manifestFile: nullable('string', {enum: [...MANIFEST_FILES, null]}), error: nullable('string')}),
  NotificationSettingsView: strict({
    settings: strict({
      toOwner: {type: 'boolean'},
      toBackup: {type: 'boolean'},
      extraRecipientIds: {type: 'array', items: id},
      isSendingEnabled: {type: 'boolean'},
      dryRunAt: nullable('string', {format: 'date-time'}),
    }),
    deliveries: {type: 'array', items: ref('AlertDelivery')},
    emailProvider: {type: 'string', enum: [...EMAIL_PROVIDERS], description: 'sink: no provider is set up, so reminders are recorded but nobody receives them'},
  }),
  ScoringSettings: strict({
    version: {type: 'string', enum: [...SCORING_VERSIONS], description: 'The scoring every health score in this workspace uses (docs/product/scoring.md)'},
    comparison: {
      type: 'array',
      description: 'The dry run: every active app scored by v1 and by v2 from the same facts. Nothing is changed by reading it',
      items: strict({
        appId: id,
        name: text,
        v1: strict({score: nullable('integer'), status: healthStatus}),
        v2: strict({
          score: {...nullable('integer'), description: 'null below the coverage threshold (Insufficient data)'},
          status: healthStatus,
          coverage: strict({checked: {type: 'integer', minimum: 0}, total: {type: 'integer', minimum: 0}}),
        }),
      }),
    },
  }),
  NoticeMatch: strict({
    id,
    app: personRef,
    component: text,
    version: nullable('string'),
    region: nullable('string'),
    matchReason: {...text, description: 'Why we think this notice concerns the app'},
    confidence: {type: 'string', enum: [...MATCH_CONFIDENCES], description: 'A match the source does not tie to the app is never high'},
    firstSeenAt: timestamp,
    lastSeenAt: timestamp,
    resolvedAt: {...nullable('string', {format: 'date-time'}), description: 'Set when the app no longer has what matched, or the source stopped reporting it'},
    status: {type: 'string', enum: [...MATCH_STATUSES], description: 'Where it stands for this app; never changes the severity. A snooze whose date has come reads as new'},
    statusNote: {...nullable('string'), description: 'Reason for a snooze, or evidence for handled'},
    snoozedUntil: nullable('string', {format: 'date'}),
    statusChangedAt: nullable('string', {format: 'date-time'}),
    assignee: {oneOf: [personRef, {type: 'null'}]},
    whereItRuns: {
      oneOf: [
        strict({
          deploy: {
            oneOf: [strict({environment: text, branch: nullable('string'), commit: text, deployedAt: timestamp}), {type: 'null'}],
            description: `The app's latest ${DEPLOY_ENVIRONMENT_PRODUCTION} deploy report while deploys say what runs (the last ${DEPLOYS_ARE_TRUTH_DAYS} days); null otherwise`,
          },
          repository: {
            oneOf: [
              strict({
                branch: nullable('string'),
                readAt: timestamp,
                versions: {type: 'array', items: text, description: 'The versions of the package the lockfile lists'},
                fix: {type: 'string', enum: [...REPOSITORY_FIXES], description: 'fixed: only versions at or above the highest fixed version OSV lists for the advisory; same: the affected version; gone: not the package; other: a version not known to fix it'},
              }),
              {type: 'null'},
            ],
            description: "What the linked repository's last read has of the package; null when no read recorded its lockfile",
          },
          sourceHost: {...nullable('string'), description: '[157] The host the affected version was downloaded from when not the npm registry; null for the registry or not known'},
        }),
        {type: 'null'},
      ],
      description: '[150] An OSV advisory\'s: where the affected version runs and whether the repository already has a fix; null for other notices',
    },
  }),
  StatusChange: input(
    {
      status: {type: 'string', enum: [...MATCH_STATUSES]},
      note: {...nullable('string'), maxLength: ACTION_NOTE_MAX_LENGTH, description: 'Required for snoozed (the reason) and handled (the evidence)'},
      snoozedUntil: {...nullable('string', {format: 'date'}), description: 'Required for snoozed; a date after today'},
    },
    ['status'],
  ),
  Assignment: input({assigneeId: {type: ['string', 'null'], format: 'uuid'}, note: {...nullable('string'), maxLength: ACTION_NOTE_MAX_LENGTH}}, ['assigneeId']),
  UndoTarget: input(
    {
      action: {type: 'string', enum: [AUDIT_ACTION.noticeStatusChanged, AUDIT_ACTION.noticeAssigned], description: 'The action this Undo is for; refused if it is no longer the latest'},
      toValue: {...nullable('string'), description: 'The value that action set (a status, or a person id or null)'},
    },
    [],
  ),
  AuditEvent: strict({
    id,
    occurredAt: timestamp,
    actor: {...text, description: 'Who did it: an API key by name until people sign in, or System for jobs and checks'},
    actorKeyId: {...nullable('string', {format: 'uuid'}), description: 'The API key that acted (key names are not unique); null for System'},
    action: {type: 'string', enum: [...AUDIT_ACTIONS]},
    subjectKind: {type: 'string', enum: [...AUDIT_SUBJECTS]},
    subjectId: id,
    appId: nullable('string', {format: 'uuid'}),
    appName: {...nullable('string'), description: 'The app\'s current name (archived apps keep theirs)'},
    noticeId: nullable('string', {format: 'uuid'}),
    noticeTitle: {...nullable('string'), description: 'The notice\'s title'},
    noticeSource: {...nullable('string'), description: '[50] Who reports the notice (a source, or Entered by a person)'},
    fromValue: nullable('string'),
    toValue: nullable('string'),
    snoozedUntil: nullable('string', {format: 'date'}),
    note: nullable('string'),
    fromName: {...nullable('string'), description: '[50] For an owner change or an assignment: who it was (fromValue is their id); null for nobody or someone no longer in People'},
    toName: {...nullable('string'), description: '[50] For an owner change or an assignment: who it is now (toValue is their id)'},
    reason: {...nullable('string'), description: "[160] A Not affected mark's reason, in the person's words, read from the mark (the trail never stores it); null for every other event"},
  }),
  Access: strict({
    id,
    appId: id,
    appName: text,
    isAppArchived: {type: 'boolean'},
    personId: id,
    personName: text,
    personStatus: {type: 'string', enum: [...PERSON_STATUSES]},
    note: nullable('string'),
    source: {type: 'string', enum: [...ACCESS_SOURCES], description: 'How it was recorded: by hand, from a CSV import, or through the API (a script or an AI agent)'},
    addedAt: timestamp,
    addedBy: {...text, description: 'Who recorded it, as the audit trail names them'},
    removedAt: {...nullable('string', {format: 'date-time'}), description: 'When it was marked removed; null while it is active'},
    removedBy: nullable('string'),
    removalReason: nullable('string'),
  }),
  Footprint: strict({
    person: strict({id, name: text, status: {type: 'string', enum: [...PERSON_STATUSES]}, leftOn: nullable('string', {format: 'date'})}),
    owns: {type: 'array', items: strict({id, name: text}), description: 'Active applications they own'},
    backs: {type: 'array', items: strict({id, name: text}), description: 'Active applications they back up'},
    access: {type: 'array', items: ref('Access'), description: 'Their access not yet marked removed'},
    notices: {type: 'array', items: strict({matchId: id, noticeId: id, title: text, appId: id, appName: text}), description: 'Open notices on active applications assigned to them'},
    arrangements: {
      type: 'array',
      items: strict({id, entityId: id, providerId: id, providerName: text, service: text}),
      description: '[97] Open CIMA outsourcing arrangements they are the accountable owner of, on entities the caller may read',
    },
    risks: {type: 'array', items: strict({id, entityId: id, title: text}), description: '[99] CIMA risks they are the accountable owner of, on entities the caller may read'},
    agreements: {
      type: 'array',
      items: strict({id, entityId: id, title: text, providerName: text}),
      description: '[98] CIMA contract agreements they are the accountable owner of, on entities the caller may read',
    },
    obligations: {
      type: 'array',
      items: strict({id, entityId: id, agreementId: id, description: text, dueOn: day}),
      description: '[98] Open CIMA contract obligations they own, on entities the caller may read',
    },
    progress: strict({done: {type: 'integer', minimum: 0}, total: {type: 'integer', minimum: 0}}),
  }),
  Leaver: strict({
    id,
    name: text,
    leftOn: day,
    owns: {type: 'integer', minimum: 0},
    backs: {type: 'integer', minimum: 0},
    activeAccess: {type: 'integer', minimum: 0},
    openNotices: {type: 'integer', minimum: 0},
    arrangements: {type: 'integer', minimum: 0, description: '[97] Open CIMA arrangements they own, on entities the caller may read'},
    risks: {type: 'integer', minimum: 0, description: '[99] CIMA risks they own, on entities the caller may read'},
    agreements: {type: 'integer', minimum: 0, description: '[98] CIMA contract agreements they own, on entities the caller may read'},
    obligations: {type: 'integer', minimum: 0, description: '[98] Open CIMA contract obligations they own, on entities the caller may read'},
  }),
  AccessImportPlan: strict({
    rows: {
      type: 'array',
      items: strict({
        line: {type: 'integer', description: 'The line in the file (the header is line 1)'},
        appName: text,
        personName: text,
        action: {type: 'string', enum: [...IMPORT_ROW_ACTIONS], description: 'create adds the access; skip: it is already recorded; error: see errors'},
        errors: {type: 'array', items: text},
      }),
    },
    counts: strict(Object.fromEntries(IMPORT_ROW_ACTIONS.map((action) => [action, {type: 'integer'}]))),
    newPeople: {type: 'array', items: text, description: 'People the commit adds to People, by name'},
    planHash: {...text, description: 'Pass to the commit, which refuses if the file or the register changed since'},
  }),
  ImportPlan: strict({
    rows: {
      type: 'array',
      items: strict({
        line: {type: 'integer', description: 'The line in the file (the header is line 1)'},
        name: text,
        action: {type: 'string', enum: [...IMPORT_ROW_ACTIONS]},
        appId: {...nullable('string', {format: 'uuid'}), description: 'The registered application an update or skip matches'},
        errors: {type: 'array', items: text, description: 'Why the row cannot be imported; empty unless action is error'},
        factChanges: {type: 'array', items: text, description: '[96] Asset import only: the CIMA columns whose recorded fact the row changes'},
      }, ['factChanges']),
    },
    counts: strict(Object.fromEntries(IMPORT_ROW_ACTIONS.map((action) => [action, {type: 'integer'}]))),
    newPeople: {type: 'array', items: text, description: 'People the commit adds to People, by name'},
    planHash: {...text, description: 'Pass to the commit, which refuses if the file or the register changed since'},
    appsRoom: {...nullable('integer'), description: '[83] How many more active applications the plan has room for; null when it has no limit. The commit refuses (403) when counts.create is more'},
  }),
  Onboarding: strict({
    steps: {
      type: 'array',
      items: strict({step: {type: 'string', enum: [...ONBOARDING_STEPS]}, isDone: {type: 'boolean'}}),
      description: 'The first-run checklist in order: add applications, connect sources (an application with dependencies or hosting to check), configure notices (deadline alerts turned on)',
    },
    isDismissed: {type: 'boolean'},
    demoLoadedAt: {
      ...nullable('string', {format: 'date-time'}),
      description: 'When demo data was loaded; while set, every application, person and notice is fictional demo data, new applications and people are refused, and nothing is exported or emailed',
    },
  }),
  HistoryEntry: strict({
    change: {type: 'string', enum: [...HISTORY_CHANGES]},
    event: ref('AuditEvent'),
  }),
  HistoryPage: strict({
    range: strict({period: {type: 'string', enum: [...HISTORY_PERIODS]}, from: day, to: day}),
    summary: strict({
      handled: {type: 'integer', description: 'Notices on applications handled in the period (each once)'},
      newCritical: {type: 'integer', description: 'Critical notices first reported for an application in the period'},
      medianSecondsToHandle: {...nullable('number'), description: 'Median time from first reported to handled; null when nothing was handled'},
    }),
    total: {type: 'integer', description: '[51] Every change the period and filters hold, on all pages'},
    entries: {type: 'array', items: ref('HistoryEntry')},
    nextCursor: {...nullable('string'), description: 'Pass as `before` for the next, older page; null on the last page'},
  }),
  Notice: strict({
    id,
    dedupeKey: text,
    category: {type: 'string', enum: [...NOTICE_CATEGORIES]},
    severity: {type: 'string', enum: [...NOTICE_SEVERITIES], description: 'Potential impact; never changed by a status'},
    title: text,
    summary: text,
    source: {type: 'string', enum: [...NOTICE_SOURCES]},
    sourceName: text,
    sourceUrl: nullable('string'),
    externalId: {...nullable('string'), description: 'The source\'s own id, such as an advisory id'},
    origin: {type: 'string', enum: [...NOTICE_ORIGINS], description: 'person: entered by a person; external: an outside source\'s claim'},
    publishedAt: nullable('string', {format: 'date-time'}),
    dueOn: nullable('string', {format: 'date'}),
    firstSeenAt: timestamp,
    lastSeenAt: {...timestamp, description: 'The last time the stored check results still showed it'},
    resolvedUpstreamAt: {...nullable('string', {format: 'date-time'}), description: 'Set when no app is affected any more: the source stopped reporting it, or the apps no longer have what matched'},
    matches: {type: 'array', items: ref('NoticeMatch')},
    generatedSummary: {
      ...nullable('string'),
      description:
        "[46] Generated, extractive: the first sentences of `summary`, quoted as they are, when the workspace turned summaries on and the text is long. Never stored, and never changes severity, matching or score",
    },
  }),
};

const appId = pathId('id', 'App id');

const HOSTING_WRITE_NOTE =
  `400 when the provider, service, region or runtime is longer than ${HOSTING_NAME_MAX_LENGTH} characters, or a version longer than ${HOSTING_VERSION_MAX_LENGTH}. ` +
  'The answer is the row as saved; the check runs after the write has committed, never inside its transaction, ' +
  `and takes at most ${MONITORING_FOLLOW_UP_BUDGET_MS / 1000} seconds. A row it does not reach stays unchecked (status na) until the next refresh. ` +
  'Replaying a stored response (same Idempotency-Key) does not check again.';
const body = (name: string) => ({required: true, content: {'application/json': {schema: ref(name)}}});

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'App Register API',
    version: '1.0.0',
    description:
      'Register of bought SaaS and in-house apps. Every request except this document needs ' +
      '`Authorization: Bearer <API key>`; the key decides the workspace. Keys created in Settings ' +
      'are scoped to the applications register (apps, dependencies, hosting); keys from ' +
      '`npm run api-key:create` (including APP_REGISTER_API_KEY) have full access. [110] On the daily job\'s five calls, ' +
      'the bearer equal to the server\'s own APP_REGISTER_API_KEY runs the work for every workspace. Expired and ' +
      'revoked keys get 401; a scoped key on an out-of-scope route gets 403. POST and PATCH need an ' +
      '`Idempotency-Key` header (except the refresh endpoints, which are safe to repeat). Dates are YYYY-MM-DD; timestamps are ISO 8601 UTC.',
  },
  servers: [{url: '/'}],
  security: [{bearerAuth: []}],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description:
          'Create a full-access key with `npm run api-key:create -- <name>`, or a scoped applications-register key from Settings / POST /api/api-keys. Optional expiry; only the SHA-256 hash is stored.',
      },
    },
    schemas,
  },
  paths: {
    '/api/apps': {
      get: {
        summary: 'List active apps, or archived ones with state=archived',
        parameters: [
          {name: API_QUERY.state, in: 'query', description: 'archived lists archived apps by name; the other filters then do not apply', schema: {type: 'string', enum: [...APP_STATES], default: APP_STATE.active}},
          {name: 'kind', in: 'query', schema: {type: 'string', enum: [...APP_KINDS]}},
          {name: 'sort', in: 'query', schema: {type: 'string', enum: [...APP_SORTS], default: 'name'}},
          {
            name: 'noticeDeadlineWithinDays',
            in: 'query',
            description: 'Only apps whose notice deadline is between today and today + N (inclusive)',
            schema: {type: 'integer', minimum: 0, maximum: NOTICE_WINDOW_MAX_DAYS},
          },
        ],
        responses: {
          200: json(strict({apps: {type: 'array', items: ref('App')}}), 'Apps'),
          400: errors[400],
          401: errors[401],
          403: errors[403],
        },
      },
      post: {
        summary: 'Create an app and schedule its notice alerts',
        parameters: [idempotencyKey],
        requestBody: body('AppInput'),
        responses: {201: json(strict({app: ref('AppDetail')}), 'Created'), ...errorsAtPlanLimit},
      },
    },
    '/api/apps/import/dry-run': {
      post: {
        summary: '[39] Dry run of a CSV import of applications: what each row would do, writing nothing',
        description:
          `The body is the CSV file (UTF-8, at most ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB and ${CSV_IMPORT_MAX_ROWS} rows). ` +
          `Columns: ${APP_CSV_COLUMNS.join(', ')} (${APP_CSV_REQUIRED.join(', ')} required). A row with the same name and supplier as a registered ` +
          'application is a duplicate: `onDuplicate=update` updates it, `skip` (the default) leaves it. Owners are matched to People by email; ' +
          'someone not there yet is added with the name given. An update changes only the columns the file has. Needs a signed-in user or a ' +
          'full-access key (the plan names People). Safe to repeat. 400 when the file is too big, not UTF-8, or has unknown, repeated or missing columns.',
        parameters: [{name: API_QUERY.onDuplicate, in: 'query', schema: {type: 'string', enum: [...ON_DUPLICATES]}}],
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({plan: ref('ImportPlan')}), 'The plan'), 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/apps/import': {
      post: {
        summary: '[39] Import applications from CSV: applies the dry run\'s plan in one transaction',
        description:
          'Send the same file and `onDuplicate` as the dry run, and its `planHash`. 400 and nothing changes when the file or the register ' +
          'changed since the dry run, or any row has an error. A repeat with the same Idempotency-Key answers the same counts. ' +
          '`added` are created applications, `updated` updated ones, `unchanged` the rows skipped; `removed` is always 0. Needs a signed-in user or a full-access key.',
        parameters: [idempotencyKey, {name: API_QUERY.onDuplicate, in: 'query', schema: {type: 'string', enum: [...ON_DUPLICATES]}}, {name: API_QUERY.planHash, in: 'query', required: true, schema: text}],
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({import: ref('DependencyImport')}), 'Imported'), ...errorsAtPlanLimit},
      },
    },
    '/api/apps/export': {
      get: {
        summary: '[39] The active applications as CSV: stable headers, owners by name and email, cells safe from spreadsheet formulas',
        description: `Columns, in this order: ${APP_CSV_COLUMNS.join(', ')}. UTF-8 with a byte order mark. 400 while the workspace holds demo data. A cell starting with =, +, -, @, a tab, a carriage return or an apostrophe gets a leading apostrophe; an import removes it again. Holds owners' emails, so it needs a signed-in user or a full-access key.`,
        responses: {200: {description: 'CSV', content: {'text/csv': {schema: {type: 'string'}}}}, 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/reports/portfolio': {
      get: {
        summary: "[45] The portfolio report as CSV: each active application's score, status, coverage, scoring version and open notices",
        description: `Columns, in this order: ${PORTFOLIO_CSV_COLUMNS.join(', ')}. One row per active application; score is empty when there is none. Open notices are new or in review. UTF-8 with a byte order mark; cells are escaped against spreadsheet formulas like the application export. Names no people. 400 while the workspace holds demo data.`,
        responses: {200: {description: 'CSV', content: {'text/csv': {schema: {type: 'string'}}}}, 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/apps/{id}': {
      get: {
        summary: 'One app (archived too) with alerts, dependencies and hosting',
        parameters: [appId],
        responses: {
          200: json(strict({app: ref('AppDetail')}), 'App'),
          401: errors[401],
          403: errors[403],
          404: errors[404],
        },
      },
      patch: {
        summary: 'Update an active app; a new notice deadline replaces scheduled alerts',
        parameters: [appId, idempotencyKey],
        requestBody: body('AppPatch'),
        responses: {200: json(strict({app: ref('AppDetail')}), 'Updated'), ...errors},
      },
    },
    '/api/apps/{id}/icon': {
      get: {
        summary:
          `[80] The icon fetched from the app's website (archived apps too). Served with Cache-Control: ${ICON_CACHE_CONTROL} and X-Content-Type-Options: nosniff; ` +
          `an SVG also with Content-Security-Policy: ${SVG_ICON_CSP}. 404 when there is none`,
        parameters: [appId],
        responses: {
          200: {description: 'The icon', content: Object.fromEntries(ICON_TYPES.map((type) => [type, {schema: {type: 'string', format: 'binary'}}]))},
          401: errors[401],
          403: errors[403],
          404: errors[404],
          500: errors[500],
        },
      },
    },
    '/api/apps/{id}/icon/refresh': {
      post: {
        summary: "[80] Fetch the icon from the app's website again now (only public http or https addresses). Default ports only. A failure is in app.iconFailure, never an error. Within a minute of the last fetch of the same website it answers that fetch. Safe to repeat",
        parameters: [appId],
        responses: {200: json(strict({app: ref('AppDetail')}), 'Fetched, or why not'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/apps/{id}/icon/initials': {
      post: {
        summary: '[80] Use the initials instead: forgets the fetched icon until it is fetched again or the website changes. Safe to repeat',
        parameters: [appId],
        responses: {200: json(strict({app: ref('AppDetail')}), 'Initials shown'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/apps/{id}/archive': {
      post: {
        summary: 'Archive (soft delete) an app: hides it, frees its name, drops scheduled alerts, resolves its notice matches; appends an audit event',
        parameters: [appId, idempotencyKey],
        responses: {200: json(strict({app: ref('AppDetail')}), 'Archived'), ...errors},
      },
    },
    '/api/apps/{id}/unarchive': {
      post: {
        summary: 'Unarchive an app: active again (its name must be free), notice alerts rescheduled, notices checked again; appends an audit event',
        parameters: [appId, idempotencyKey],
        responses: {200: json(strict({app: ref('AppDetail')}), 'Unarchived'), ...errorsAtPlanLimit},
      },
    },
    '/api/agent-connections': {
      post: {
        summary: '[59] An AI agent asks to connect (no token needed). Show the user approveUrl and userCode; keep pollToken to yourself and poll /api/agent-connections/token',
        security: [],
        requestBody: {required: false, content: {'application/json': {schema: input({agentName: {...text, maxLength: AGENT_NAME_MAX_LENGTH, description: 'Shown to the user who approves; "AI agent" when left out'}}, [])}}},
        responses: {
          201: json(
            strict({
              request: strict({
                userCode: {...text, description: 'Two groups of four letters and digits, for the user to compare'},
                approveUrl: {...text, description: 'The page where the signed-in user approves this request'},
                pollToken: {...text, description: 'Secret: only the agent keeps it'},
                expiresAt: timestamp,
                pollIntervalSeconds: {type: 'integer', minimum: 1},
              }),
            }),
            'Requested',
          ),
          400: errors[400],
          500: errors[500],
        },
      },
      get: {
        summary: '[59] AI agents connected now: an Admin sees everyone\'s, a Member their own. A signed-in person only (not an agent, not an API key)',
        responses: {200: json(strict({sessions: {type: 'array', items: ref('AgentSession')}}), 'Agent sessions'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/agent-connections/token': {
      post: {
        summary: "[59] The agent picks up its session (no token needed): pending until the user answers; approved comes with the session token once; denied, expired and delivered come with none",
        security: [],
        requestBody: {required: true, content: {'application/json': {schema: input({pollToken: text}, [])}}},
        responses: {
          200: json(
            strict(
              {
                status: {type: 'string', enum: [...AGENT_PICKUP_STATUSES]},
                token: {...text, description: `Only with approved, once: a session token for ${AGENT_SESSION_MINUTES} minutes, sent as Authorization: Bearer`},
                expiresAt: timestamp,
              },
              ['token', 'expiresAt'],
            ),
            'Status',
          ),
          404: errors[404],
          500: errors[500],
        },
      },
    },
    '/api/agent-connections/{id}': {
      delete: {
        summary: '[59] Disconnect an AI agent: its session ends at once (its user, or an Admin). A signed-in person only',
        parameters: [pathId('id', 'Agent session id')],
        responses: {204: {description: 'Disconnected'}, 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/agent-connections/requests/{code}': {
      get: {
        summary: '[59] An AI agent\'s request, for the approval page. A signed-in person only',
        parameters: [pathId('code', 'The code the agent shows, with or without its dash')],
        responses: {200: json(strict({request: ref('AgentRequest')}), 'Request'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/agent-connections/requests/{code}/decision': {
      post: {
        summary: `[59] Approve or deny an AI agent's request. Approving lets it act as you, with fewer rights (no deletes, nothing Admin only), for ${AGENT_SESSION_MINUTES} minutes; an audit event. The same answer again changes nothing, so no Idempotency-Key is needed`,
        parameters: [pathId('code', 'The code the agent shows')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  decision: {type: 'string', enum: [...AGENT_DECISIONS]},
                  workspaceId: {...id, description: '[81] The workspace the agent will work in, one of yours; the session\'s own when left out'},
                },
                ['decision'],
              ),
            },
          },
        },
        responses: {200: json(strict({request: ref('AgentRequest')}), 'Answered'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/sessions': {
      post: {
        summary: '[37] Sign in with email and password (no token needed). A wrong email or password is a 401 that never says which; the account locks for a while after repeated failures. [82] 404 while people sign in with AWS Cognito',
        security: [],
        requestBody: {required: true, content: {'application/json': {schema: input({email: text, password: text}, ['email', 'password'])}}},
        responses: {201: json(ref('SessionStart'), 'Signed in'), 400: errors[400], 401: errors[401], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/sessions/cognito': {
      post: {
        summary:
          `[82] Finish signing in with AWS Cognito (no token needed): the code, its PKCE verifier and the nonce. The ID token is verified (RS256, issuer, audience, token_use, expiry, nonce, verified email); the person is matched by Cognito subject, then by verified email, else created. [111] No invitation is accepted by signing in alone. Someone in no workspace gets a 403 with code no-workspace, their open invitations and a sealed, short-lived reference (for POST /api/sessions/cognito/invitations), unless they chose one to join (invitationId: only that one, still open and theirs, else a 403 with code invitation-closed) or named a workspace to start (workspaceName): then it is made with them as its Admin, on the free plan, and the session starts there. At most ${WORKSPACE_CREATE_RATE_LIMIT} workspaces an hour per person and per visitor address, and none while everyone together made ${WORKSPACE_CREATE_RATE_LIMIT_TOTAL} in the hour (429). 404 unless AUTH_PROVIDER is cognito; 403 when the email is not verified`,
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input({code: text, codeVerifier: text, nonce: text, invitationId: id, workspaceName: {type: 'string', minLength: 1, maxLength: WORKSPACE_NAME_MAX_LENGTH}}, ['code', 'codeVerifier', 'nonce']),
            },
          },
        },
        responses: {
          201: json(strict({token: text, expiresAt: timestamp, workspace: strict({id, name: text})}), 'Signed in'),
          400: errors[400],
          401: errors[401],
          403: json(
            strict(
              {error: text, code: {type: 'string', enum: [...SIGN_IN_ERRORS]}, email: text, invitations: {type: 'array', items: ref('MyInvitation')}, reference: nullable('string')},
              ['email', 'invitations', 'reference'],
            ),
            `Refused for a reason the person can act on: an unverified email, an account linked to a different sign-in, an email another account has, an invitation no longer open, or no workspace yet, with none chosen to join or named to start (email: the one they signed in with; invitations: their open ones, to join; reference: lists them again for ${COGNITO_SIGNED_IN_AS_MINUTES} minutes, null when the server has no CREDENTIALS_KEY)`,
          ),
          404: errors[404],
          429: json(ref('Error'), 'Too many workspaces started by this person, from this address or by everyone: try again after Retry-After seconds'),
          500: errors[500],
        },
      },
    },
    '/api/sessions/cognito/invitations': {
      post: {
        summary: `[111] For the sign-in page, each time it shows someone in no workspace yet (no token needed): the reference from the no-workspace 403 of POST /api/sessions/cognito gives their email and every open invitation, newest first, for ${COGNITO_SIGNED_IN_AS_MINUTES} minutes. A missing, changed, made-up or ended reference is a 401, and so is one whose person has since joined or started a workspace. 404 unless AUTH_PROVIDER is cognito`,
        security: [],
        requestBody: {required: true, content: {'application/json': {schema: input({reference: text}, ['reference'])}}},
        responses: {
          200: json(strict({email: text, invitations: {type: 'array', items: ref('MyInvitation')}}), 'The person and their open invitations'),
          400: errors[400],
          401: errors[401],
          404: errors[404],
          500: errors[500],
        },
      },
    },
    '/api/sessions/current': {
      get: {
        summary: '[37] Who is signed in, with their role in the workspace (user is null for an API key)',
        responses: {200: json(strict({user: {oneOf: [ref('SignedInUser'), {type: 'null'}]}, workspace: strict({id, name: text})}), 'Session'), 401: errors[401], 500: errors[500]},
      },
      delete: {
        summary: '[37] Sign out: the session token stops working at once',
        responses: {204: {description: 'Signed out'}, 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/sessions/current/password': {
      post: {
        summary: "[37] Change the signed-in user's own password; their other sessions end. [82] 404 while people sign in with AWS Cognito",
        requestBody: {required: true, content: {'application/json': {schema: input({currentPassword: text, newPassword: {type: 'string', minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH}}, ['currentPassword', 'newPassword'])}}},
        responses: {204: {description: 'Changed'}, 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/setup': {
      get: {
        summary: '[37] Whether first-run setup is still needed (no user exists yet). No token needed',
        security: [],
        responses: {200: json(strict({isNeeded: {type: 'boolean'}}), 'Setup state'), 500: errors[500]},
      },
      post: {
        summary: '[37] First-run setup: creates the first Admin, signed in at once. Needs the old shared UI_PASSWORD; refused once any user exists. [82] 404 while people sign in with AWS Cognito',
        security: [],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({setupPassword: text, name: text, email: text, password: {type: 'string', minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH}}, ['setupPassword', 'name', 'email', 'password'])}},
        },
        responses: {201: json(ref('SessionStart'), 'Created and signed in'), 400: errors[400], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/stack-checks': {
      post: {
        summary: '[91] The free public stack check. No token needed',
        description:
          'The body is a package.json as it is on disk, or the address of a public GitHub repository (https://github.com/owner/repository), ' +
          `at most ${STACK_CHECK_INPUT_MAX_BYTES / BYTES_PER_KB} KB and ${STACK_CHECK_MAX_PACKAGES} packages. A repository is read only through the GitHub API ` +
          '(its root package.json, without a token, so only a public one); no other address is ever fetched. The packages are checked against the npm registry, ' +
          'OSV.dev and endoflife.date and the result is kept under a random share token (only its hash is stored). ' +
          `Each visitor may run ${STACK_CHECK_DAILY_LIMIT_PER_ADDRESS} checks a day (429 past it; the address is kept only as a salted hash, deleted the next day). ` +
          '503 when a public source does not answer in time.',
        security: [],
        requestBody: {required: true, content: {'application/json': {schema: {description: 'A package.json, or a GitHub repository address'}}}},
        responses: {
          201: json(strict({token: {...text, description: `Opens the shared result at /check/r/{token}; shown only here`}, check: ref('StackCheck')}), 'Checked'),
          400: errors[400],
          429: json(ref('Error'), 'Too many checks today, from this visitor or in all'),
          500: errors[500],
          503: json(ref('Error'), 'A public source did not answer, or the check took too long'),
        },
      },
    },
    '/api/stack-checks/{token}': {
      get: {
        summary: '[91] A shared stack check result, for anyone with its link. No token needed',
        security: [],
        parameters: [pathId('token', 'The share token')],
        responses: {200: json(strict({check: ref('StackCheck')}), 'The result'), 404: json(ref('Error'), 'Unknown or expired'), 500: errors[500]},
      },
    },
    '/api/stack-checks/{token}/application': {
      post: {
        summary: '[91] Keep watching a checked stack: its packages become an in-house application of the workspace, owned by the signed-in person (added to People if needed)',
        description: 'Only a person signed in themselves, not an API key or an AI agent (403). Its dependencies are then checked, for a bounded time.',
        parameters: [pathId('token', 'The share token'), idempotencyKey],
        responses: {201: json(strict({app: ref('AppDetail')}), 'Created'), ...errors},
      },
    },
    '/api/users': {
      get: {
        summary: '[37] Everyone with access to the workspace and their role (Admin only)',
        responses: {200: json(strict({users: {type: 'array', items: ref('WorkspaceUser')}}), 'Users'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary: '[37] Give someone access with a role (Admin only). A new email gets an account with the starting password; an email whose account has access elsewhere is a 400. [82] 404 while people sign in with AWS Cognito: members are invited by email instead ([81])',
        parameters: [idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({name: text, email: text, password: {type: 'string', minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH}, role: {type: 'string', enum: [...MEMBER_ROLES]}}, ['email', 'role'])}},
        },
        responses: {201: json(strict({user: ref('WorkspaceUser')}), 'Added'), ...errors},
      },
    },
    '/api/users/{id}': {
      patch: {
        summary: "[37] Change a user's role (Admin only); the last Admin cannot become a Member",
        parameters: [pathId('id', 'User id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({role: {type: 'string', enum: [...MEMBER_ROLES]}}, ['role'])}}},
        responses: {200: json(strict({user: ref('WorkspaceUser')}), 'Changed'), ...errors},
      },
      delete: {
        summary: "[37] Remove a user's access and end their sessions here (Admin only); the last Admin cannot be removed",
        parameters: [pathId('id', 'User id')],
        responses: {204: {description: 'Removed'}, 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/apps/{id}/score-history': {
      get: {
        summary: "[33] An app's stored scores, oldest first, each with the deductions behind it (a snapshot whenever the score, status, coverage, version or deductions changed)",
        parameters: [appId],
        responses: {200: json(strict({snapshots: {type: 'array', items: ref('ScoreSnapshot')}}), 'Score history'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/apps/{id}/contract': {
      post: {
        summary: "[34] Save a new version of the app's contract (the history keeps every version); the app's renewal date and notice deadline follow it",
        parameters: [appId, idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: ref('ContractInput')}}},
        responses: {200: json(strict({app: ref('AppDetail')}), 'Saved'), ...errors},
      },
    },
    '/api/apps/{id}/contract/decision': {
      post: {
        summary: '[34] Record what happens at the current cancellation deadline (renew, cancel or renegotiate, with a note); appends an audit event',
        parameters: [appId, idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: strict({decision: {type: 'string', enum: [...CONTRACT_DECISIONS]}, note: {type: 'string', maxLength: CONTRACT_DECISION_NOTE_MAX_LENGTH}})}},
        },
        responses: {200: json(strict({app: ref('AppDetail')}), 'Recorded'), ...errors},
      },
    },
    '/api/apps/{id}/dependencies': {
      get: {
        summary: "An app's dependencies",
        parameters: [appId],
        responses: {
          200: json(strict({dependencies: {type: 'array', items: ref('Dependency')}}), 'Dependencies'),
          401: errors[401],
          403: errors[403],
          404: errors[404],
        },
      },
      post: {
        summary: 'Add a dependency (name unique per app, case-insensitive); it is then checked against the registry',
        parameters: [appId, idempotencyKey],
        requestBody: body('DependencyInput'),
        responses: {201: json(strict({dependency: ref('Dependency')}), 'Added'), ...errors},
      },
    },
    '/api/apps/{id}/dependencies/import': {
      post: {
        summary: 'Import direct dependencies from a package.json or package-lock.json, then check them',
        description:
          'The body is the file itself. Runtime, optional and dev dependencies are taken (dev ones flagged `isDev`), ' +
          'each under its real package name (an npm alias is resolved). ' +
          'A lockfile gives exact installed versions; a package.json gives its ranges with the operators stripped. ' +
          `A version that is still a range (\`^16\`, \`4.x\`, \`*\`) cannot be checked for advisories: it gets status attention and costs ${RANGE_VERSION_POINTS} point. ` +
          'By name: new ones are added, known ones get the file\'s version, and ones no longer in the file are ' +
          'removed only if an earlier import created them. Imports of one app run one at a time. ' +
          '400 and nothing changes when: the body is not JSON or not a package file, it is larger than the cap, ' +
          'two entries of one list have the same name after trimming (ignoring case), ' +
          `a name is longer than ${DEPENDENCY_NAME_MAX_LENGTH} characters or a version longer than ${DEPENDENCY_VERSION_MAX_LENGTH}. ` +
          `The check afterwards takes at most ${MONITORING_FOLLOW_UP_BUDGET_MS / 1000} seconds; what it does not reach stays unchecked until the next refresh. ` +
          'A replay (same Idempotency-Key) does not check again.',
        parameters: [appId, idempotencyKey],
        requestBody: body('PackageFile'),
        responses: {200: json(strict({import: ref('DependencyImport')}), 'Imported'), ...errors},
      },
    },
    '/api/apps/{id}/dependencies/refresh': {
      post: {
        summary: "[131] Check now: read the linked repository's package file, then check the app's dependencies against the npm registry and OSV",
        description:
          'Safe to repeat, so it needs no Idempotency-Key. With a linked repository, its package file is read first, as `POST …/repository/sync` ' +
          'does, and the packages are checked after. The answer is this request\'s own: what was read (or why the read failed, and the date of ' +
          'the last good read whose versions were checked instead), what changed, the notices it closed and each package still at risk. With no ' +
          'repository, or a failed read, `storedVersions` says where the versions checked came from. One package failing never fails the check; ' +
          'a package a source did not answer for in time counts in `refresh.unavailable` and keeps its last reading. An archived app is a 404.',
        parameters: [appId],
        responses: {
          200: json(ref('CheckNow'), 'Checked'),
          401: errors[401],
          403: errors[403],
          404: errors[404],
        },
      },
    },
    '/api/apps/{id}/dependencies/{dependencyId}': {
      patch: {
        summary: 'Update a dependency; it is then checked again',
        parameters: [appId, pathId('dependencyId', 'Dependency id'), idempotencyKey],
        requestBody: body('DependencyPatch'),
        responses: {200: json(strict({dependency: ref('Dependency')}), 'Updated'), ...errors},
      },
      delete: {
        summary: 'Remove a dependency (a second delete answers 404)',
        parameters: [appId, pathId('dependencyId', 'Dependency id')],
        responses: {204: {description: 'Removed'}, 401: errors[401], 403: errors[403], 404: errors[404]},
      },
    },
    '/api/apps/{id}/indirect-packages': {
      get: {
        summary: "[130] An app's indirect runtime packages, from its lockfile, at risk first",
        description:
          'What the last package-lock.json (an import, a repository read or a production deploy report) installs besides the direct dependencies, ' +
          'once per name and version, without dev or devOptional packages, each with the direct dependencies that bring it in. Read-only. ' +
          'A package that is also a direct dependency at the same version is listed as direct only.',
        parameters: [appId],
        responses: {
          200: json(strict({indirectPackages: {type: 'array', items: ref('IndirectPackage')}}), 'Indirect packages'),
          401: errors[401],
          403: errors[403],
          404: errors[404],
        },
      },
    },
    '/api/apps/{id}/indirect-packages/{packageId}/not-affected': {
      post: {
        summary: "[130] Mark an advisory OSV found Not affected on an indirect package's installed version",
        description:
          "[129]'s rules (AC8): a signed-in person only (an API key or an AI agent gets 403). While the app has that name and version " +
          'installed, the advisory counts nowhere: status, at-risk counts, score, notices (the match closes), alerts and digest. Marking ' +
          'it again while one applies, or an archived app, is refused; an advisory not on the package, or a package that is also a direct ' +
          'dependency at that version, is a 404.',
        parameters: [appId, pathId('packageId', 'Indirect package id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  advisoryId: {...text, description: 'The advisory id, or one of its aliases'},
                  reason: {type: 'string', minLength: NOT_AFFECTED_REASON_MIN_LENGTH, maxLength: NOT_AFFECTED_REASON_MAX_LENGTH, description: 'Why this version is not affected (trimmed)'},
                },
                ['advisoryId', 'reason'],
              ),
            },
          },
        },
        responses: {201: json(strict({app: ref('AppDetail')}), 'Marked'), ...errors},
      },
    },
    '/api/apps/{id}/indirect-packages/{packageId}/not-affected/withdraw': {
      post: {
        summary: "[130] Withdraw the Not affected record that applies to an indirect package's advisory: it counts again at once",
        description: 'The same callers as marking. One with no record in force on the version installed is a 400.',
        parameters: [appId, pathId('packageId', 'Indirect package id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({advisoryId: text}, ['advisoryId'])}}},
        responses: {200: json(strict({app: ref('AppDetail')}), 'Withdrawn'), ...errors},
      },
    },
    '/api/apps/{id}/dependencies/{dependencyId}/not-affected': {
      post: {
        summary: '[129] Mark an advisory monitoring found Not affected on the version of the package in use now',
        description:
          'A signed-in person only (an API key or an AI agent gets 403): a risk decision a person makes. While the version in use stays ' +
          'the one recorded, the advisory counts nowhere: status, score, notices (the match closes), alerts and digest. Marking it again ' +
          'while one applies, an id only recorded by hand, or an archived app are refused; an advisory not on the package is a 404.',
        parameters: [appId, pathId('dependencyId', 'Dependency id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  advisoryId: {...text, description: 'The advisory id, or one of its aliases'},
                  reason: {type: 'string', minLength: NOT_AFFECTED_REASON_MIN_LENGTH, maxLength: NOT_AFFECTED_REASON_MAX_LENGTH, description: 'Why this version is not affected (trimmed)'},
                },
                ['advisoryId', 'reason'],
              ),
            },
          },
        },
        responses: {201: json(strict({dependency: ref('Dependency')}), 'Marked'), ...errors},
      },
    },
    '/api/apps/{id}/dependencies/{dependencyId}/not-affected/withdraw': {
      post: {
        summary: '[129] Withdraw the Not affected record that applies to an advisory: it counts again at once',
        description: 'The same callers as marking. One with no record in force on the version in use is a 400.',
        parameters: [appId, pathId('dependencyId', 'Dependency id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({advisoryId: text}, ['advisoryId'])}}},
        responses: {200: json(strict({dependency: ref('Dependency')}), 'Withdrawn'), ...errors},
      },
    },
    '/api/apps/{id}/hosting': {
      get: {
        summary: 'Where an app runs',
        parameters: [appId],
        responses: {
          200: json(strict({hosting: {type: 'array', items: ref('Hosting')}}), 'Hosting'),
          401: errors[401],
          403: errors[403],
          404: errors[404],
        },
      },
      post: {
        summary: 'Add a hosting entry (one per provider + service + region); it is then checked against the monitoring sources',
        description: HOSTING_WRITE_NOTE,
        parameters: [appId, idempotencyKey],
        requestBody: body('HostingInput'),
        responses: {201: json(strict({hosting: ref('Hosting')}), 'Added'), ...errors},
      },
    },
    '/api/apps/{id}/hosting/refresh': {
      post: {
        summary: "Check an app's hosting now: end-of-support dates and open provider incidents",
        description:
          'Safe to repeat, so it needs no Idempotency-Key. One source failing never fails the check: it is named in ' +
          '`healthError` and what earlier checks found from it is kept. An answer is dropped when the row changed meanwhile.',
        parameters: [appId],
        responses: {
          200: json(strict({hosting: {type: 'array', items: ref('Hosting')}}), 'Checked'),
          401: errors[401],
          403: errors[403],
          404: errors[404],
        },
      },
    },
    '/api/apps/{id}/hosting/{hostingId}': {
      patch: {
        summary: 'Update a hosting entry; it is then checked again',
        description: HOSTING_WRITE_NOTE,
        parameters: [appId, pathId('hostingId', 'Hosting entry id'), idempotencyKey],
        requestBody: body('HostingPatch'),
        responses: {200: json(strict({hosting: ref('Hosting')}), 'Updated'), ...errors},
      },
      delete: {
        summary: 'Remove a hosting entry (a second delete answers 404)',
        parameters: [appId, pathId('hostingId', 'Hosting entry id')],
        responses: {204: {description: 'Removed'}, 401: errors[401], 403: errors[403], 404: errors[404]},
      },
    },
    '/api/hosting/catalog': {
      get: {
        summary: 'Providers, services and runtimes the hosting check knows (anything else is free text, unmonitored)',
        responses: {200: json(strict({catalog: ref('HostingCatalog')}), 'Catalog'), 401: errors[401], 403: errors[403]},
      },
    },
    '/api/monitoring/dependencies/refresh': {
      post: {
        summary: 'Check the dependencies of every active app',
        description: 'Safe to repeat, so it needs no Idempotency-Key.',
        responses: {
          200: json(strict({refresh: ref('WorkspaceDependencyRefresh')}), 'Checked'),
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/monitoring/hosting/refresh': {
      post: {
        summary: 'Check the hosting of every active app',
        description: 'Safe to repeat, so it needs no Idempotency-Key. An app archived while it runs is skipped.',
        responses: {
          200: json(strict({refresh: ref('WorkspaceHostingRefresh')}), 'Checked'),
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/monitoring/refresh': {
      post: {
        summary: 'Run both checks for every active app: dependencies, then hosting (the daily scheduled job calls this)',
        description: 'Safe to repeat, so it needs no Idempotency-Key.',
        responses: {
          ...dailyJob(
            strict({
              refresh: strict({
                dependencies: ref('WorkspaceDependencyRefresh'),
                hosting: {oneOf: [ref('WorkspaceHostingRefresh'), notRead], description: '[110] "notRead" when the call\'s deadline came before the hosting check and there were hosting rows to check'},
                notices: strict({
                  apps: {...count, description: 'Active apps whose notices and daily score were brought up to date'},
                  notRead: {...count, description: '[110] Active apps the daily job call\'s deadline came before: the next call syncs the workspace again'},
                }),
              }),
            }),
            'Checked',
          ),
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/people': {
      get: {
        summary: 'Active people, by name',
        parameters: [{name: API_QUERY.status, in: 'query', schema: {type: 'string', enum: [PERSON_STATUS.active, PERSON_STATUS.left]}, description: '[41] left: people who left and still have their name and email'}],
        responses: {
          200: json(strict({people: {type: 'array', items: ref('Person')}}), 'People'),
          401: errors[401],
          403: errors[403],
        },
      },
      post: {
        summary: 'Add a person (email trimmed and lowercased; unique per workspace)',
        parameters: [idempotencyKey],
        requestBody: body('PersonInput'),
        responses: {201: json(strict({person: ref('Person')}), 'Created'), ...errors},
      },
    },
    '/api/people/{id}': {
      patch: {
        summary: 'Rename, re-email, or mark a person as left',
        parameters: [pathId('id', 'Person id'), idempotencyKey],
        requestBody: body('PersonPatch'),
        responses: {200: json(strict({person: ref('Person')}), 'Updated'), ...errors},
      },
    },
    '/api/notice-alerts': {
      get: {
        summary: 'Notice alerts by due date (includes archived apps as history)',
        parameters: [
          {name: 'status', in: 'query', schema: {type: 'string', enum: [...NOTICE_ALERT_STATUSES]}},
          {name: 'appId', in: 'query', schema: id},
        ],
        responses: {
          200: json(strict({alerts: {type: 'array', items: ref('NoticeAlert')}}), 'Alerts'),
          400: errors[400],
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/notice-alerts/send': {
      post: {
        summary: '[35] Send due deadline alerts (the daily scheduled job calls this)',
        description:
          'Does nothing while sending is off (Settings › Notifications). Queues one delivery per recipient for the latest checkpoint due per deadline in its contract time zone (earlier ones still waiting are skipped; a passed deadline sends nothing), ' +
          'checks each again just before sending, sends it, and retries failed ones with backoff. ' +
          'Each delivery is recorded and never sent twice, so it is safe to repeat and needs no Idempotency-Key. ' +
          '[100] It also emails each CIMA incident alert still due to the entity\'s compliance owners; an alert is marked sent only once its email has gone. ' +
          '[102] And it runs every open legal entity\'s CIMA calendar: tasks follow the registers\' dates, reminders whose day has come go to the compliance owners and an overdue task escalates once (to them and the workspace\'s admins), each once per task, recipient and offset. ' +
          `An overdue task escalates only within ${CALENDAR_ESCALATION_WINDOW_DAYS} days of its due day. The calendar follows the same sending switch: off, it does nothing (isSendingEnabled false); a dry run records without sending. ` +
          `The three parts run independently: one that fails does not stop the others, and the call then answers with its error. An entity whose run fails is counted in calendar.errors and the others still run; for the operator's job credential that workspace then reads as failed (${DAILY_JOB_PART_FAILED}). Entities left when the deadline passes are counted in calendar.notRead.`,
        responses: {
          ...dailyJob(
            strict({
              send: strict({
                isSendingEnabled: {type: 'boolean'},
                queued: {type: 'integer', minimum: 0},
                sent: {type: 'integer', minimum: 0},
                failed: {type: 'integer', minimum: 0},
                interrupted: {type: 'integer', minimum: 0, description: 'Claims a run never finished: they may have gone out, so they wait for a person to retry'},
                skipped: {type: 'integer', minimum: 0, description: 'Deliveries checked just before sending and no longer right to send'},
              }),
              calendar: strict({
                isSendingEnabled: {type: 'boolean', description: 'False while sending is off (or the workspace holds demo data): the calendar is not run'},
                entities: count,
                tasksOpened: count,
                tasksClosed: count,
                queued: count,
                escalated: count,
                sent: count,
                failed: count,
                skipped: count,
                interrupted: count,
                errors: {...count, description: 'Entities whose run failed (logged by the error name only); the others still ran'},
                notRead: {...count, description: 'Entities and reminders left for the next run because the deadline passed'},
              }),
            }),
            'Sent',
          ),
          400: errors[400],
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/notice-alerts/dry-run': {
      post: {
        summary: '[35] What the next send would email, to whom, sending nothing (recorded: sending can only be turned on after one)',
        responses: {200: json(strict({plan: {type: 'array', items: ref('PlannedEmail')}}), 'Plan'), 401: errors[401], 403: errors[403]},
      },
    },
    '/api/notice-alerts/deliveries/{id}/retry': {
      post: {
        summary: '[35] Put a failed or interrupted delivery back in the queue for the next send',
        parameters: [{name: 'id', in: 'path', required: true, schema: id}],
        responses: {200: json(strict({deliveries: {type: 'array', items: ref('AlertDelivery')}}), 'Queued'), 401: errors[401], 403: errors[403], 404: errors[404]},
      },
    },
    '/api/settings/notifications': {
      get: {
        summary: '[35] Who gets deadline alerts, whether they are sent, and the latest deliveries',
        responses: {200: json(ref('NotificationSettingsView'), 'Notifications'), 401: errors[401], 403: errors[403]},
      },
      patch: {
        summary:
          '[35] Change the recipients or turn sending on or off, with an audit event. On needs a dry run since the recipients last changed; changing them turns sending off, and asking for on in the same request is a 400. Sets values, so no Idempotency-Key is needed',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: strict(
                {toOwner: {type: 'boolean'}, toBackup: {type: 'boolean'}, extraRecipientIds: {type: 'array', items: id}, isSendingEnabled: {type: 'boolean'}},
                ['toOwner', 'toBackup', 'extraRecipientIds', 'isSendingEnabled'],
              ),
            },
          },
        },
        responses: {200: json(ref('NotificationSettingsView'), 'Notifications'), 400: errors[400], 401: errors[401], 403: errors[403]},
      },
    },
    '/api/settings/digest': {
      get: {
        summary: '[40] Who gets the weekly digest, whether it is sent, in which time zone its weeks run, and the latest digests (Admin only)',
        responses: {200: json(strict({settings: ref('DigestSettings'), deliveries: {type: 'array', items: ref('DigestDelivery')}}), 'Weekly digest'), 401: errors[401], 403: errors[403]},
      },
      patch: {
        summary: '[40] Change who gets the weekly digest (people opt in and out here), whether it is sent, whether empty weeks are sent, and its time zone, with an audit event (Admin only). Sets values, so no Idempotency-Key is needed',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: strict({isSendingEnabled: {type: 'boolean'}, isSentWhenEmpty: {type: 'boolean'}, timeZone: text, recipientIds: {type: 'array', items: id}}, ['isSendingEnabled', 'isSentWhenEmpty', 'timeZone', 'recipientIds']),
            },
          },
        },
        responses: {200: json(strict({settings: ref('DigestSettings'), deliveries: {type: 'array', items: ref('DigestDelivery')}}), 'Weekly digest'), 400: errors[400], 401: errors[401], 403: errors[403]},
      },
    },
    '/api/digests/dry-run': {
      post: {
        summary: '[40] Who the next run would send the weekly digest of the last complete week to, and why not to the others (Admin only). Sends and records nothing',
        responses: {
          200: json(
            strict({
              digest: strict({
                week: ref('DigestWeek'),
                plan: {type: 'array', items: strict({personId: id, name: text, itemCount: {type: 'integer', minimum: 0}, willSend: {type: 'boolean'}, note: text})},
              }),
            }),
            'Dry run',
          ),
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/digests/send': {
      post: {
        summary:
          '[40] The daily job sends each recipient the digest of the last complete week (Monday to Sunday in the digest time zone), once per person and week (Admin only). Does nothing while the digest is off or the workspace holds demo data; safe to repeat, no Idempotency-Key',
        responses: {
          ...dailyJob(
            strict({
              digest: strict({
                isSendingEnabled: {type: 'boolean'},
                week: {oneOf: [ref('DigestWeek'), {type: 'null'}], description: 'Null when the digest is off or the workspace holds demo data'},
                sent: {type: 'integer'},
                skipped: {type: 'integer'},
                failed: {type: 'integer'},
                interrupted: {type: 'integer'},
              }),
            }),
            'Run',
          ),
          400: errors[400],
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/settings/source-credentials': {
      get: {
        summary: '[42] Code-host tokens by label and last four characters, never the token (Admin only)',
        responses: {200: json(strict({credentials: {type: 'array', items: ref('SourceCredential')}, isKeySet: {type: 'boolean', description: 'Whether CREDENTIALS_KEY is set, so a token can be added'}}), 'Tokens'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary:
          '[42][53] Add a fine-grained, read-only token; it is encrypted before it is stored and never answered again (Admin only). 400 when CREDENTIALS_KEY is not set. Needs an Idempotency-Key: a repeat answers with the first credential (never the secret)',
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: strict(
                {
                  provider: {type: 'string', enum: [...SOURCE_PROVIDERS]},
                  label: text,
                  token: text,
                  organization: {...nullable('string'), description: '[84] Optional: the organisation whose repositories are found as applications'},
                  project: {...nullable('string'), description: '[84] Azure DevOps, with organization: the project'},
                },
                ['label', 'token'],
              )}}},
        responses: {201: json(strict({credential: ref('SourceCredential')}), 'Added'), 400: errors[400], 401: errors[401], 403: planLimited, 422: errors[422], 500: errors[500]},
      },
    },
    '/api/settings/source-credentials/{id}/rotate': {
      post: {
        summary: '[42][53] Replace a token (Admin only); linked repositories keep using it. Refused once revoked. Needs an Idempotency-Key',
        parameters: [pathId('id', 'Token id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: strict({token: text}, ['token'])}}},
        responses: {200: json(strict({credential: ref('SourceCredential')}), 'Rotated'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 422: errors[422], 500: errors[500]},
      },
    },
    '/api/settings/source-credentials/{id}/revoke': {
      post: {
        summary:
          '[42][53] Revoke a token for good (Admin only): its secret is wiped and repositories that used it stop syncing. Needs an Idempotency-Key; a service-level repeat changes nothing',
        parameters: [pathId('id', 'Token id'), idempotencyKey],
        responses: {200: json(strict({credential: ref('SourceCredential')}), 'Revoked'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 422: errors[422], 500: errors[500]},
      },
    },
    '/api/settings/source-credentials/{id}/repositories': {
      get: {
        summary: '[113] The repositories this token can see, read from the code host now for the Repository field (Admin only). Nothing is stored and the token is never answered',
        description:
          `[84]'s list: a GitHub organisation's repositories, or an Azure DevOps project's, at most ${DISCOVERY_MAX_REPOSITORIES} (isCapped says more were left unread; total says how many in all when the code host does). ` +
          'Only the list is read. organization (and project for Azure DevOps) names where to look for a token that names none, checked as when a token is added; a token that names none and no organization is 400, so is an organization or project for a token that names its own (it lists only that one), and so is a revoked token. ' +
          '503 with the reason when the code host cannot be read (the token refused, the code host down): never an empty list on an error.',
        parameters: [
          pathId('id', 'Token id'),
          {name: API_QUERY.organization, in: 'query', description: 'Only for a token that names no organisation (400 for one that does): the GitHub organisation, or the Azure DevOps organization', schema: text},
          {name: API_QUERY.project, in: 'query', description: 'Azure DevOps, with organization: the project', schema: text},
        ],
        responses: {
          200: json(
            strict({
              repositories: {type: 'array', maxItems: DISCOVERY_MAX_REPOSITORIES, items: ref('RepositoryChoice'), description: 'By name'},
              isCapped: {type: 'boolean', description: `The code host has more than ${DISCOVERY_MAX_REPOSITORIES}: only the first are listed`},
              total: {...nullable('integer'), description: 'How many in all, when the code host says (Azure DevOps does; GitHub only says that more follow)'},
            }),
            'Repositories',
          ),
          400: errors[400],
          401: errors[401],
          403: errors[403],
          404: errors[404],
          500: errors[500],
          503: json(ref('Error'), 'The code host could not be read: the token refused, or the code host down or too slow'),
        },
      },
    },
    '/api/apps/{id}/repository': {
      get: {
        summary: '[42] The linked repository and what was last read of it (metadata only), or null',
        parameters: [pathId('id', 'App id')],
        responses: {200: json(strict({repository: {oneOf: [ref('Repository'), {type: 'null'}]}}), 'Repository'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
      post: {
        summary: `[42][43] Link a GitHub or Azure DevOps repository (replacing any earlier link) with a token of the same code host, and read it at once (Admin only). Only its metadata and ${MANIFEST_FILES.join(', ')} at its root are read ([132] the lockfile is chosen by packageManager, else the only one, else the one changed most recently)`,
        parameters: [pathId('id', 'App id')],
        requestBody: {
          required: true,
          content: {'application/json': {schema: strict({provider: {type: 'string', enum: [...SOURCE_PROVIDERS]}, owner: text, project: {...text, description: '[43] Azure DevOps only'}, name: text, credentialId: id}, ['owner', 'name', 'credentialId'])}},
        },
        responses: {200: json(strict({repository: ref('Repository'), sync: ref('RepositorySync')}), 'Linked'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
      delete: {
        summary: '[42] Unlink the repository (Admin only); the dependencies it brought stay',
        parameters: [pathId('id', 'App id')],
        responses: {204: {description: 'Unlinked'}, 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/apps/{id}/relationships': {
      get: {
        summary: '[44] What the app depends on and what depends on it: verified relationships only (removed ones left out)',
        parameters: [pathId('id', 'App id')],
        responses: {200: json(strict({relationships: strict({dependsOn: {type: 'array', items: ref('Relationship')}, usedBy: {type: 'array', items: ref('Relationship')}})}), 'Relationships'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
      post: {
        summary: '[44] Record a verified relationship from an active app to an active target, with an audit event',
        description:
          'verification is required: person (a signed-in person only; an API key gets 400), or source with sourceName. targetAppId for an app, targetName for an API, data store or service. The same target cannot be recorded twice while the first is in place (400).',
        parameters: [pathId('id', 'App id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: strict(
                {targetKind: {type: 'string', enum: [...RELATIONSHIP_TARGETS]}, targetAppId: id, targetName: text, description: text, verification: {type: 'string', enum: [...RELATIONSHIP_VERIFICATIONS]}, sourceName: text},
                ['targetAppId', 'targetName', 'description', 'sourceName'],
              ),
            },
          },
        },
        responses: {201: json(strict({relationship: ref('Relationship')}), 'Recorded'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/apps/{id}/relationships/{relationshipId}': {
      delete: {
        summary: '[44] Remove a relationship of an active app; the record and its history stay. A repeat changes nothing. Needs a signed-in user or a full-access key, like every delete',
        description: '400 while the app it points at is archived: an archived app\'s relationships stay as they are until it is unarchived.',
        parameters: [pathId('id', 'App id'), pathId('relationshipId', 'Relationship id')],
        responses: {204: {description: 'Removed'}, 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/apps/{id}/deploy-reports': {
      get: {
        summary: `[128] The app's deploy reports, newest first, ${DEPLOY_HISTORY_PAGE_DEFAULT} at a time, each with what it changed`,
        description:
          `A ${DEPLOY_ENVIRONMENT_PRODUCTION} report has its counts (packages added, removed and changed, notices resolved) and its facts from the change log; one that changed nothing is listed with zero counts. ` +
          'A report of another environment changes nothing: its counts are zero, and differencesFromProduction says what it ran differently from production. ' +
          'Active and archived apps. Needs the apps:read scope (a deploy key gets 403); another workspace\'s app is a 404. 400 for a limit outside the range, or a before that is not a report of this app.',
        parameters: [
          pathId('id', 'App id'),
          {name: 'limit', in: 'query', schema: {type: 'integer', minimum: 1, maximum: DEPLOY_HISTORY_PAGE_MAX}, description: `Default ${DEPLOY_HISTORY_PAGE_DEFAULT}`},
          {name: 'before', in: 'query', schema: id, description: 'Page back: pass nextCursor of the previous page'},
        ],
        responses: {
          200: json(
            strict({
              reports: {type: 'array', maxItems: DEPLOY_HISTORY_PAGE_MAX, items: ref('DeployReportDetail')},
              nextCursor: nullable('string', {format: 'uuid', description: 'Null on the last page'}),
            }),
            'Deploy reports',
          ),
          400: errors[400],
          401: errors[401],
          403: errors[403],
          404: errors[404],
          500: errors[500],
        },
      },
      post: {
        summary: "[85] Report the packages a build deployed: compared with the app's packages and recorded as facts",
        description:
          'Idempotent by buildId and environment (per app): the same report again answers 200 with the first one and changes nothing, so no Idempotency-Key is needed. ' +
          "A deploy key for this application (purpose deploys, scope deploys:write; another application is a 404), a full-access key or a signed-in session; an AI agent's report removes nothing. " +
          `Only a ${DEPLOY_ENVIRONMENT_PRODUCTION} report (the default) changes the app's packages; another environment's is recorded as facts only. A report removes only packages its component (default ${DEPLOY_COMPONENT_DEFAULT}) reported before. ` +
          'A notice closes only when the check that follows finds its advisory no longer applies to the deployed version. ' +
          `400 for an empty list, more than ${DEPLOY_REPORT_MAX_PACKAGES} packages, a body over ${DEPLOY_REPORT_MAX_BYTES / BYTES_PER_MB} MB, an ecosystem other than ${PACKAGE_ECOSYSTEMS.join(', ')}, a name that breaks npm's naming rule, a version with whitespace or control characters, or a buildId, environment, component or commit longer than ${DEPLOY_FIELD_MAX_LENGTH} characters or with control characters. ` +
          'Dev dependencies are never removed by a report. A new package of a known vendor becomes a proposal. ' +
          `[130] Optional indirectPackages: the build's indirect runtime packages, held to the same rules and cap as packages, each with via (at most ${INDIRECT_VIA_MAX} direct package names that bring it in) and viaCount; ` +
          'a production report replaces the app\'s indirect packages of its component with them, another environment\'s is recorded as one fact, and a report without the list leaves them as they are. ' +
          '400 for the same name and version twice, or a via or viaCount that breaks those rules. One that is also a direct package at the same version is counted once, as direct.',
        parameters: [pathId('id', 'App id')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  buildId: text,
                  environment: {type: 'string', description: `Default ${DEPLOY_ENVIRONMENT_PRODUCTION}`},
                  component: {type: 'string', description: `The pipeline of the application that deployed it; default ${DEPLOY_COMPONENT_DEFAULT}`},
                  commit: text,
                  branch: {type: 'string', description: `[150] The branch the build came from (optional). Kept when it is 1 to ${DEPLOY_FIELD_MAX_LENGTH} letters, digits and . _ / + -; any other branch is recorded as none, and the report is still accepted`},
                  packages: {
                    type: 'array',
                    maxItems: DEPLOY_REPORT_MAX_PACKAGES,
                    items: input({ecosystem: {type: 'string', enum: [...PACKAGE_ECOSYSTEMS]}, name: text, version: text, sourceHost: reportedSourceHost}, ['ecosystem', 'name', 'version']),
                  },
                  indirectPackages: {
                    type: 'array',
                    maxItems: DEPLOY_REPORT_MAX_PACKAGES,
                    items: input(
                      {
                        ecosystem: {type: 'string', enum: [...PACKAGE_ECOSYSTEMS]},
                        name: text,
                        version: text,
                        via: {type: 'array', maxItems: INDIRECT_VIA_MAX, items: text},
                        viaCount: {type: 'integer', minimum: 0},
                        sourceHost: reportedSourceHost,
                      },
                      ['ecosystem', 'name', 'version'],
                    ),
                  },
                },
                ['buildId', 'commit', 'packages'],
              ),
            },
          },
        },
        responses: {
          200: json(strict({report: ref('DeployReport')}), 'That build was already reported: nothing changed'),
          201: json(strict({report: ref('DeployReport')}), 'Recorded'),
          400: errors[400],
          401: errors[401],
          403: errors[403],
          404: errors[404],
          500: errors[500],
        },
      },
    },
    '/api/apps/{id}/last-deployed': {
      get: {
        summary: `[128] When the app was last deployed: the latest report of each environment, ${DEPLOY_ENVIRONMENT_PRODUCTION} first`,
        description:
          `lastDeployed is the latest report of each environment the app has reported, ${DEPLOY_ENVIRONMENT_PRODUCTION} first, then the most recently deployed (at most ${LAST_DEPLOYED_MAX_ENVIRONMENTS}); empty when none was. ` +
          'moreEnvironments counts the environments it leaves out. Active and archived apps. Needs the apps:read scope (a deploy key gets 403); another workspace\'s app is a 404.',
        parameters: [pathId('id', 'App id')],
        responses: {
          200: json(
            strict({
              lastDeployed: {type: 'array', maxItems: LAST_DEPLOYED_MAX_ENVIRONMENTS, items: strict({environment: text, receivedAt: timestamp})},
              moreEnvironments: {type: 'integer', minimum: 0},
            }),
            'Last deployed',
          ),
          401: errors[401],
          403: errors[403],
          404: errors[404],
          500: errors[500],
        },
      },
    },
    '/api/changes': {
      get: {
        summary: `[85] New this week: open proposals, then the facts recorded in the last ${CHANGES_WINDOW_DAYS} days and the notices a deploy resolved (active apps only)`,
        responses: {
          200: json(
            strict({
              changes: strict({
                since: timestamp,
                proposals: {type: 'array', items: ref('Proposal')},
                facts: {type: 'array', items: ref('ChangeFact')},
                factCount: {type: 'integer', description: 'Every fact of the window; facts lists the newest ones'},
                resolved: {type: 'array', items: ref('ResolvedChange')},
                lastChangeAt: nullable('string', {format: 'date-time'}),
              }),
            }),
            'New this week',
          ),
          401: errors[401],
          403: errors[403],
          500: errors[500],
        },
      },
    },
    '/api/discovery': {
      get: {
        summary: '[84] Where are your apps: the sources offered and what each has connected, and the applications they found that wait to be added',
        responses: {
          200: json(
            strict({sources: {type: 'array', items: ref('DiscoverySource')}, candidates: {type: 'array', items: ref('Candidate')}}),
            'Sources and candidates',
          ), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/discovery/find': {
      post: {
        summary: '[84] Find my applications: reads every connected source and adds what it finds as candidates (Admin only). Safe to repeat',
        responses: {200: json(strict({outcomes: {type: 'array', items: ref('DiscoveryOutcome')}}), 'What each connection found, or why not'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/discovery/add': {
      post: {
        summary: '[84] Add the ticked candidates in one go (Admin only); all or nothing, within the free plan\'s limit',
        description:
          'Each item is owned by `ownerId`, else the guessed owner; a row with neither is a 400 and nothing is added. More new applications than the free plan ' +
          'has room for is a 403 and nothing is added. `added` are the candidates accepted, `unchanged` those already added. Needs an Idempotency-Key.',
        parameters: [idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({items: {type: 'array', minItems: 1, maxItems: DISCOVERY_MAX_ADD, items: input({id, ownerId: {...nullable('string'), description: 'Who owns it; defaults to the guessed owner'}}, ['id'])}}, ['items'])}},
        },
        responses: {200: json(strict({import: ref('DependencyImport'), withoutRepository: {type: 'array', items: ref('AddedWithoutRepository')}}), 'Added'), ...errorsAtPlanLimit},
      },
    },
    '/api/discovery/candidates/{id}/link': {
      post: {
        summary: '[84] Link to ‹App›: links a found repository or Azure group to the active application of its name already in the register (Admin only), and takes it off the review. Safe to repeat',
        description:
          'The name is checked again under the application\'s row lock, so a rename meanwhile is a 409, never a link to an app of another name. A repository is never linked to an app that holds another one (409). An application of another workspace, or archived, is a 404. Each Azure resource linked is an audit event, as Link to… in Settings. Then the app\'s repository is read and it is scored, as a single accept does.',
        parameters: [pathId('id', 'Candidate id (as the review lists it)')],
        requestBody: {required: true, content: {'application/json': {schema: input({appId: {...id, description: 'The application the review names (registerApp)'}}, ['appId'])}}},
        responses: {
          200: json(strict({appId: id}), 'Linked'),
          400: errors[400],
          401: errors[401],
          403: errors[403],
          404: errors[404],
          409: conflict,
          500: errors[500],
        },
      },
    },
    '/api/proposals/{id}/decision': {
      post: {
        summary: '[85] Accept or ignore a proposal: accepting records it (a third-party service becomes a relationship of the app); who decided and when are kept',
        description: 'Answering the same again changes nothing; the other answer to a decided proposal is a 400.',
        parameters: [pathId('id', 'Proposal id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({decision: {type: 'string', enum: [...PROPOSAL_DECISIONS]}, ownerId: {...id, description: '[87] Who owns a new SaaS app when it is accepted; defaults to the person with your email'}}, ['decision'])}},
        },
        responses: {200: json(strict({proposal: ref('Proposal')}), 'Decided'), ...errors, 409: conflict},
      },
    },
    '/api/apps/{id}/access': {
      get: {
        summary: '[79] Who has access to the app (active first), then the access marked removed. Needs a signed-in user or a full-access key',
        parameters: [pathId('id', 'App id')],
        responses: {200: json(strict({access: {type: 'array', items: ref('Access')}}), 'Access'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
      post: {
        summary: '[79] Record that a person has access to an active app, in some role (no role levels), with an audit event',
        description:
          'Send personId, or the email (and name, when they are not in People yet: they are added). A person who left can be recorded too. ' +
          `note: at most ${ACCESS_NOTE_MAX_LENGTH} characters. 400 when they already have active access. Admins only (403 for a Member); an Admin's AI agent may record access it found, and a full-access key may too.`,
        parameters: [pathId('id', 'App id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({personId: id, email: text, name: text, note: text})}}},
        responses: {201: json(strict({access: ref('Access')}), 'Recorded'), ...errors},
      },
    },
    '/api/apps/{id}/access/{accessId}/remove': {
      post: {
        summary: '[79] Mark access removed, with who, when and why. App Register does not revoke it: remove it in the system first',
        description: 'The row leaves the active list and stays in the history. A repeat changes nothing (the first who, when and why are kept). Admins only, signed in themselves, or a full-access key.',
        parameters: [pathId('id', 'App id'), pathId('accessId', 'Access id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({reason: text}, ['reason'])}}},
        responses: {200: json(strict({access: ref('Access')}), 'Marked removed'), ...errors},
      },
    },
    '/api/access/import/dry-run': {
      post: {
        summary: '[79] Dry run of a CSV import of access: what each row would do, writing nothing',
        description:
          `The body is the CSV file (UTF-8, at most ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB and ${CSV_IMPORT_MAX_ROWS} rows). Columns: ${ACCESS_CSV_COLUMNS.join(', ')} ` +
          `(${ACCESS_CSV_REQUIRED.join(', ')} required). Applications are matched by name, people by email; someone not in People yet is added with person_name. ` +
          'Access already recorded is skipped. Admins only. Safe to repeat.',
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({plan: ref('AccessImportPlan')}), 'The plan'), 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/access/import': {
      post: {
        summary: "[79] Import access from CSV: applies the dry run's plan in one transaction",
        description:
          'Send the same file as the dry run and its planHash. 400 and nothing changes when the file or the register changed since, or any row has an error. `added` is the access recorded, `unchanged` the rows skipped. Admins only. A repeat with the same Idempotency-Key answers the same counts.',
        parameters: [idempotencyKey, {name: API_QUERY.planHash, in: 'query', required: true, schema: text}],
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({import: ref('DependencyImport')}), 'Imported'), ...errors},
      },
    },
    '/api/people/{id}/footprint': {
      get: {
        summary: "[79] What the person owns, backs up and has access to, their open notices, and the leaver checklist's progress (names, never emails)",
        parameters: [pathId('id', 'Person id')],
        responses: {200: json(strict({footprint: ref('Footprint')}), 'Footprint'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/people/{id}/hand-over': {
      post: {
        summary: "[79] Hand the person's applications (as owner or backup) and open notices to one active person: the items named, or all",
        description:
          `items: a list of {kind, id} (kind ${HAND_OVER_ITEMS.join(', ')}; id an app id, or a notice match id), or left out for everything. ` +
          'An app is never left without an owner; a new owner who was the backup leaves the backup empty. 400 when toPersonId has left, is the same person, or an item is no longer theirs. ' +
          'Records ownership changes and audit events. Admins only, signed in themselves, or a full-access key.',
        parameters: [pathId('id', 'Person id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({toPersonId: id, items: {type: 'array', items: input({kind: {type: 'string', enum: [...HAND_OVER_ITEMS]}, id}, ['kind', 'id'])}}, ['toPersonId'])}},
        },
        responses: {200: json(strict({footprint: ref('Footprint')}), 'Handed over'), ...errors},
      },
    },
    '/api/leavers': {
      get: {
        summary: '[79] People who left with applications, access or notices still to hand over or remove: names and counts, no emails',
        responses: {200: json(strict({leavers: {type: 'array', items: ref('Leaver')}}), 'Leavers'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/apps/{id}/repository/sync': {
      post: {
        summary: '[42] Read the linked repository now; its dependencies are then checked. Safe to repeat',
        parameters: [pathId('id', 'App id')],
        responses: {200: json(strict({repository: ref('Repository'), sync: ref('RepositorySync')}), 'Synced'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/sources/sync': {
      post: {
        summary: '[42] The daily job reads every linked repository of an active application, then [86] Azure and [87] Microsoft Entra ID (Admin only). Safe to repeat',
        responses: {
          ...dailyJob(
            strict({
              sync: strict({
                synced: {type: 'integer'},
                failed: {type: 'integer'},
                notRead: {...count, description: '[110] Repositories the call\'s deadline stopped before or during their read: they keep what they had'},
              }),
              azure: {oneOf: [ref('AzureSync'), notRead, {type: 'null'}], description: '[86] The Azure read; null when Azure is not connected'},
              entra: {oneOf: [ref('EntraSync'), notRead, {type: 'null'}], description: '[87] Null when Entra ID is not connected'},
            }),
            'Synced',
          ),
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/sources/entra/sync': {
      post: {
        summary: '[87] Read Microsoft Entra ID now: its SaaS apps and, where permitted, how many people signed in to each (Admin only). Safe to repeat',
        responses: {200: json(strict({entra: {oneOf: [ref('EntraSync'), {type: 'null'}], description: 'Null when Entra ID is not connected'}}), 'Read'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/settings/entra': {
      get: {
        summary: '[87] The Microsoft Entra ID connection and its last read, or null; the client secret by its last four characters only (Admin only)',
        responses: {200: json(strict({connection: {oneOf: [ref('EntraConnection'), {type: 'null'}]}, isKeySet: {type: 'boolean', description: 'Whether CREDENTIALS_KEY is set, so a secret can be stored'}}), 'Connection'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary:
          '[87] Connect an app registration with client credentials (or replace them); the secret is encrypted before it is stored and never answered again (Admin only). 400 when CREDENTIALS_KEY is not set; [83] 403 `plan-limit-sources` when a new connection is past the free plan (replacing the secret is not). Needs an Idempotency-Key',
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: strict({tenantId: id, clientId: id, clientSecret: {type: 'string', maxLength: ENTRA_SECRET_MAX_LENGTH}}, ['tenantId', 'clientId', 'clientSecret'])}}},
        responses: {201: json(strict({connection: ref('EntraConnection')}), 'Connected'), 400: errors[400], 401: errors[401], 403: planLimited, 422: errors[422], 500: errors[500]},
      },
    },
    '/api/settings/entra/disconnect': {
      post: {
        summary: '[87] Disconnect Microsoft Entra ID (Admin only): the secret is wiped for good and the reads stop; what was read stays. Needs an Idempotency-Key',
        parameters: [idempotencyKey],
        responses: {200: json(strict({connection: ref('EntraConnection')}), 'Disconnected'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 422: errors[422], 500: errors[500]},
      },
    },
    '/api/sources/azure/sync': {
      post: {
        summary: '[86] Read Azure now (Admin only): Resource Graph across every subscription the service principal can see. 404 when Azure is not connected. Safe to repeat',
        responses: {200: json(strict({azure: ref('AzureSync')}), 'Read'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/settings/azure': {
      get: {
        summary: '[86] The Azure connection and what its reads found, or null; never the client secret (Admin only)',
        responses: {200: json(strict({azure: {oneOf: [ref('AzureConnection'), {type: 'null'}]}, isKeySet: {type: 'boolean', description: 'Whether CREDENTIALS_KEY is set, so a secret can be stored'}}), 'Azure'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary:
          '[86] Connect Azure with a service principal that holds the Reader role only, or replace it (Admin only). The client secret is encrypted before it is stored and never answered again; Azure is read once it is saved. 400 when CREDENTIALS_KEY is not set. Needs an Idempotency-Key',
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({tenantId: id, clientId: id, clientSecret: text}, ['tenantId', 'clientId', 'clientSecret'])}}},
        responses: {200: json(strict({azure: ref('AzureConnection')}), 'Connected'), 400: errors[400], 401: errors[401], 403: planLimited, 422: errors[422], 500: errors[500]},
      },
      delete: {
        summary: '[86] Disconnect Azure (Admin only): the connection and its secret are deleted; the resources read, their links and the facts recorded stay',
        responses: {204: {description: 'Disconnected'}, 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/settings/azure/resources/{id}/link': {
      post: {
        summary: '[86] Link an Azure resource no app is linked to yet to an active app (Admin only), with an audit event; its open proposals are closed. Safe to repeat',
        parameters: [pathId('id', 'Azure resource id (as `unlinked` lists it)')],
        requestBody: {required: true, content: {'application/json': {schema: input({appId: id}, ['appId'])}}},
        responses: {
          200: json(strict({azure: {oneOf: [ref('AzureConnection'), {type: 'null'}]}}), 'Linked'),
          400: errors[400],
          401: errors[401],
          403: errors[403],
          404: errors[404],
          409: conflict,
          500: errors[500],
        },
      },
    },
    [MCP_PATH]: {
      post: {
        summary: '[89] App Register as an MCP server for AI assistants (Streamable HTTP, stateless, JSON answers)',
        description:
          'The body is one JSON-RPC message of the Model Context Protocol (initialize, tools/list, tools/call); a batch is a 400. ' +
          `The tools are ${Object.values(MCP_TOOL).join(', ')}. Each tool call is made through its REST route with the same bearer token, so its rights, scopes and audit trail are that route's: ` +
          "an AI agent's session ([59]) or an API key, bound to one workspace. Every record_packages report sent here removes nothing, whatever the token. A refused or failed call answers 200 with a tool result marked isError that keeps the route's status and error. " +
          `Send Accept: ${MCP_ACCEPT}. 401 without a valid token, before anything is read; 406 without that Accept; 413 over ${MCP_REQUEST_MAX_BYTES / BYTES_PER_MB} MB; 415 for a body that is not JSON. There is no GET stream (405).`,
        requestBody: {required: true, content: {'application/json': {schema: {type: jsonRpcTypes, description: 'One JSON-RPC 2.0 message'}}}},
        responses: {
          200: json(mcpMessage, 'The JSON-RPC answer (a tool result, or a JSON-RPC error)'),
          202: {description: 'Notifications only: nothing to answer'},
          400: json(mcpMessage, 'Not a JSON-RPC message, or a batch: send one message per request'),
          401: errors[401],
          406: json(mcpMessage, 'The client does not accept JSON and event streams'),
          413: json(mcpMessage, 'The body is too large'),
          415: json(mcpMessage, 'The body is not JSON'),
          500: errors[500],
        },
      },
    },
    '/api/workspace': {
      get: {
        summary: "[81] The workspace this session or key works in. An AI agent says its name to its person and gets their confirmation before saving anything",
        responses: {200: json(strict({workspace: ref('Workspace')}), 'Workspace'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      patch: {
        summary: '[81] Rename the workspace (Admin only); an audit event',
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({name: {type: 'string', minLength: 1, maxLength: WORKSPACE_NAME_MAX_LENGTH}}, ['name'])}}},
        responses: {200: json(strict({workspace: ref('Workspace')}), 'Renamed'), ...errors},
      },
    },
    '/api/workspace/plan': {
      get: {
        summary: `[83] The workspace's plan and how much of each limit it uses. The free plan holds ${FREE_PLAN_LIMIT.apps} active applications and ${FREE_PLAN_LIMIT.sources} connected source; monitoring, notices, digests and share links are never limited`,
        responses: {200: json(strict({plan: ref('PlanUsage')}), 'Plan'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/workspace/invitations': {
      get: {
        summary: '[81] The invitations to this workspace not yet accepted or revoked, each with its expiry (Admin only)',
        responses: {200: json(strict({invitations: {type: 'array', items: ref('Invitation')}}), 'Invitations'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary:
          `[81] Invite an email with a role (Admin only). Always an invitation, whether or not the email has an account, and the answer is the same either way. It becomes a membership only when the person with that email, verified by Cognito, joins it ([111]: their own click, never signing in alone), within ${INVITATION_DAYS} days. With password sign-in it is a 400: nothing there checks the email. [111] At most ${INVITATION_RATE_LIMIT} invitations an hour per inviting person, in all their workspaces (an API key: per workspace's keys); 429 with Retry-After`,
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({email: text, role: {type: 'string', enum: [...MEMBER_ROLES]}}, ['email', 'role'])}}},
        responses: {
          201: json(strict({invitation: ref('Invitation')}), 'Invited'),
          ...errors,
          429: json(ref('Error'), 'Too many invitations sent by this person in the last hour: try again after Retry-After seconds'),
        },
      },
    },
    '/api/workspace/invitations/{id}/revoke': {
      post: {
        summary: '[81] Revoke an open invitation (Admin only): it can never be accepted; an audit event. A repeat changes nothing; an accepted invitation is a 400',
        parameters: [pathId('id', 'Invitation id'), idempotencyKey],
        responses: {200: json(strict({invitation: ref('Invitation')}), 'Revoked'), ...errors},
      },
    },
    '/api/share-links': {
      get: {
        summary: '[90] The read-only share links that still work (not revoked, not expired), each with its maker and expiry (Admin only)',
        responses: {200: json(strict({shareLinks: {type: 'array', items: ref('ShareLink')}}), 'Share links'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary: `[90] Make a read-only share link to the workspace summary (an Admin signed in themselves; not an API key or an AI agent). It expires after expiresInDays (default ${SHARE_LINK_DEFAULT_DAYS}, at most ${SHARE_LINK_MAX_DAYS}); the token and url are only in this answer; an audit event`,
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({expiresInDays: {type: 'integer', minimum: 1, maximum: SHARE_LINK_MAX_DAYS}})}}},
        responses: {201: json(strict({shareLink: ref('ShareLink')}), 'Made'), ...errors},
      },
    },
    '/api/share-links/{id}/revoke': {
      post: {
        summary: '[90] Revoke a share link (Admin only): it stops working at once; an audit event. A repeat changes nothing',
        parameters: [pathId('id', 'Share link id'), idempotencyKey],
        responses: {200: json(strict({shareLink: ref('ShareLink')}), 'Revoked'), ...errors},
      },
    },
    '/api/shared/{token}': {
      get: {
        summary: `[90] The read-only workspace summary a share link opens (no token needed): Overview counts, applications needing attention, coming dates and portfolio health, with owners as initials and no email. An expired, revoked or unknown token is the same 404. At most ${SHARE_VIEW_RATE_LIMIT} requests a minute per visitor address`,
        security: [],
        parameters: [pathId('token', 'The share link token')],
        responses: {
          200: json(strict({summary: ref('SharedSummary')}), 'Summary'),
          404: json(ref('Error'), 'This link is no longer available (expired, revoked or unknown)'),
          429: json(ref('Error'), 'Too many requests from this address: try again after Retry-After seconds'),
          500: errors[500],
        },
      },
    },
    '/api/cima/entities': {
      get: {
        summary: '[93] The CIMA legal entities the caller can see, active first: every one for a workspace Admin (the tenant admin) or an API key, else only those the caller holds a role on. Never an AI agent or a restricted key',
        responses: {200: json(strict({entities: {type: 'array', items: ref('LegalEntity')}}), 'Legal entities'), 401: errors[401], 403: entityErrors[403], 500: errors[500]},
      },
      post: {
        summary: `[93] Add a legal entity (Admin only); an audit event. The time zone is ${DEFAULT_ENTITY_TIME_ZONE} unless given; complianceOwnerUserId, a member of the workspace, gets the compliance owner role. Nothing is switched on because the entity is in Cayman`,
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({...entityProfileInput, complianceOwnerUserId: id}, ['legalName', 'licenceType'])}}},
        responses: {201: json(strict({entity: ref('LegalEntity')}), 'Added'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}': {
      get: {
        summary: '[93] One legal entity: anyone with a role on it, or a tenant admin',
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({entity: ref('LegalEntity')}), 'Legal entity'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary: "[93] Change the entity's profile (its compliance owner or a tenant admin); only the fields sent change. An audit event naming the fields; an archived entity is a 400",
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(entityProfileInput)}}},
        responses: {200: json(strict({entity: ref('LegalEntity')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/archive': {
      post: {
        summary: '[93] Archive the legal entity (Admin only): it stays, read-only, with its history; an audit event. A repeat changes nothing',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        responses: {200: json(strict({entity: ref('LegalEntity')}), 'Archived'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/roles': {
      get: {
        summary: '[93] Who holds which role on the legal entity, by name: anyone with a role on it, or a tenant admin',
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({roles: {type: 'array', items: ref('EntityRole')}}), 'Roles'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: '[93] Give a member of the workspace a role on the legal entity (Admin only); an audit event. One active role per person: remove it first to change it',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({userId: id, role: {type: 'string', enum: [...ENTITY_ROLES]}}, ['userId', 'role'])}}},
        responses: {201: json(strict({role: ref('EntityRole')}), 'Given'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/roles/{roleId}/remove': {
      post: {
        summary: '[93] Remove a role (Admin only): it stops granting anything at once and stays as history; an audit event. A repeat changes nothing',
        parameters: [pathId('id', 'Legal entity id'), pathId('roleId', 'Role id'), idempotencyKey],
        responses: {200: json(strict({role: ref('EntityRole')}), 'Removed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/providers': {
      get: {
        summary: '[97] The outsourcing register: every provider of the entity with its apps and arrangements, the concentration by provider and jurisdiction, and suggestions from the register. Anyone with a role on the entity, or a tenant admin',
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(ref('CimaProviderRegister'), 'Providers'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: '[97] Record a provider, with the apps a person confirmed for it (compliance owner, contributor or tenant admin); an audit event. One provider per legal name and entity',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({...providerInput, appIds: {type: 'array', items: id, maxItems: PROVIDER_APPS_MAX}}, ['legalName'])}}},
        responses: {201: json(strict({provider: ref('CimaProvider')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/providers/export': {
      get: {
        summary: '[97] The outsourcing register as CSV: every active arrangement, unknown materiality written as "unknown", with its gaps',
        description: `Columns, in this order: ${PROVIDER_CSV_COLUMNS.join(', ')}. UTF-8 with a byte order mark; cells are escaped against spreadsheet formulas. Owners by name only, never an email.`,
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: {description: 'CSV', content: {'text/csv': {schema: {type: 'string'}}}}, 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
    },
    '/api/cima/entities/{id}/providers/{providerId}': {
      get: {
        summary: '[97] One provider with its apps, arrangements and history',
        parameters: [pathId('id', 'Legal entity id'), pathId('providerId', 'Provider id')],
        responses: {200: json(strict({provider: ref('CimaProvider')}), 'Provider'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary: '[97] Change a provider (compliance owner, contributor or tenant admin); only the fields sent change. An audit event naming the fields',
        parameters: [pathId('id', 'Legal entity id'), pathId('providerId', 'Provider id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(providerInput)}}},
        responses: {200: json(strict({provider: ref('CimaProvider')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/providers/{providerId}/apps': {
      post: {
        summary: '[97] Link applications from the register to the provider, as a person confirmed; an audit event per new link. The applications are not changed',
        parameters: [pathId('id', 'Legal entity id'), pathId('providerId', 'Provider id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({appIds: {type: 'array', items: id, minItems: 1, maxItems: PROVIDER_APPS_MAX}}, ['appIds'])}}},
        responses: {200: json(strict({provider: ref('CimaProvider')}), 'Linked'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/providers/{providerId}/arrangements': {
      post: {
        summary: '[97] Record an outsourcing arrangement with the provider; an audit event. Materiality left out is unknown, a gap. [99] It starts proposed: active only when not material',
        parameters: [pathId('id', 'Legal entity id'), pathId('providerId', 'Provider id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(arrangementInput, ['service'])}}},
        responses: {201: json(strict({arrangement: ref('CimaArrangement')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/arrangements/{arrangementId}': {
      patch: {
        summary:
          '[97] Change an arrangement; only the fields sent change. An audit event naming the fields, never their values. A terminated arrangement stays terminated. [99] Becoming active needs due diligence done or an exception in force (400); a criticality raised to high or critical brings the next review forward',
        parameters: [pathId('id', 'Legal entity id'), pathId('arrangementId', 'Arrangement id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(arrangementInput)}}},
        responses: {200: json(strict({arrangement: ref('CimaArrangement')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/arrangements/{arrangementId}/due-diligence': {
      patch: {
        summary: '[99] Record what due diligence found for one area (compliance owner, contributor or tenant admin); a concern or not applicable needs a note. The due diligence is then in progress; each change is in the history',
        parameters: [pathId('id', 'Legal entity id'), pathId('arrangementId', 'Arrangement id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({area: {type: 'string', enum: [...DUE_DILIGENCE_AREAS]}, result: {type: 'string', enum: [...DUE_DILIGENCE_RESULTS]}, notes: nullable('string', {maxLength: PROVIDER_TEXT_MAX_LENGTH}), checkedOn: {...day, description: 'Today when left out; never in the future'}}, ['area', 'result'])}},
        },
        responses: {200: json(strict({arrangement: ref('CimaArrangement')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/arrangements/{arrangementId}/due-diligence/review': {
      post: {
        summary:
          "[99] Mark the due diligence reviewed: a person signed in themselves who may approve (compliance owner, independent reviewer or tenant admin; never an API key or an AI agent). Refused while any area is not recorded, or when reviewed already. The next review follows the entity's policy; an exception pending or in force ends",
        parameters: [pathId('id', 'Legal entity id'), pathId('arrangementId', 'Arrangement id'), idempotencyKey],
        responses: {200: json(strict({arrangement: ref('CimaArrangement')}), 'Reviewed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/arrangements/{arrangementId}/exceptions': {
      post: {
        summary:
          '[99] Ask for an exception to the due diligence review, with a reason and an expiry: a person signed in themselves. Refused with no due diligence gap to cover. It covers nothing until another person approves it, and never erases the gap',
        parameters: [pathId('id', 'Legal entity id'), pathId('arrangementId', 'Arrangement id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({reason: {type: 'string', minLength: 1, maxLength: PROVIDER_TEXT_MAX_LENGTH}, expiresOn: {...day, description: "After today, at most 12 months ahead, in the entity's time zone"}}, ['reason', 'expiresOn'])}}},
        responses: {201: json(strict({arrangement: ref('CimaArrangement')}), 'Asked'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/arrangements/{arrangementId}/exceptions/{exceptionId}/approve': {
      post: {
        summary:
          '[99] Approve an exception: a person signed in themselves who may approve and did not ask for it (403 for the requester, an API key or an AI agent). It covers the gaps open now, never one opened later. A repeat, an expired or ended exception, or nothing to cover is a 400',
        parameters: [pathId('id', 'Legal entity id'), pathId('arrangementId', 'Arrangement id'), pathId('exceptionId', 'Exception id'), idempotencyKey],
        responses: {200: json(strict({arrangement: ref('CimaArrangement')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/risks': {
      get: {
        summary: "[99] The entity's risk register, escalated risks first, and its risk policy. Anyone with a role on the entity, or a tenant admin",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({risks: {type: 'array', items: ref('CimaRisk')}, policy: ref('CimaRiskPolicy')}), 'Risk register'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: '[99] Record a risk (compliance owner, contributor or tenant admin); an audit event. Ratings left out are unknown, a gap. An API key records a title only (403 for any other field)',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(riskInput, ['title'])}}},
        responses: {201: json(strict({risk: ref('CimaRiskDetail')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/risks/{riskId}': {
      get: {
        summary: '[99] One risk with its history, from what to what (free text named only)',
        parameters: [pathId('id', 'Legal entity id'), pathId('riskId', 'Risk id')],
        responses: {200: json(strict({risk: ref('CimaRiskDetail')}), 'Risk'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary:
          '[99] Change a risk; only the fields sent change, each in the history. Changing the assessment, its owner or its review date is for a person signed in themselves (403 for an API key) and clears its approval',
        parameters: [pathId('id', 'Legal entity id'), pathId('riskId', 'Risk id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(riskInput)}}},
        responses: {200: json(strict({risk: ref('CimaRiskDetail')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/risks/{riskId}/approve': {
      post: {
        summary:
          "[99] Approve a risk's complete assessment: a person signed in themselves who may approve and changed none of it since its last approval (403 otherwise; never an API key or an AI agent). A repeat is a 400",
        parameters: [pathId('id', 'Legal entity id'), pathId('riskId', 'Risk id'), idempotencyKey],
        responses: {200: json(strict({risk: ref('CimaRiskDetail')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/risk-policy': {
      patch: {
        summary:
          '[99] Record the tolerance the governing body approved (with when and the decision) and the reassessment policy: the compliance owner or a tenant admin, signed in themselves. A new tolerance needs a new approval date and reference in the same request (400). Only the fields sent change, each in the history from and to',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(riskPolicyProperties)}}},
        responses: {200: json(strict({policy: ref('CimaRiskPolicy')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/arrangements/{arrangementId}/terminate': {
      post: {
        summary: '[97] Terminate an arrangement (today unless a date is given): it and its history stay, and missing exit or data-return evidence shows as a gap. A repeat changes nothing',
        parameters: [pathId('id', 'Legal entity id'), pathId('arrangementId', 'Arrangement id'), idempotencyKey],
        requestBody: {content: {'application/json': {schema: input({terminatedOn: day, exitEvidence: providerNote, dataReturnEvidence: providerNote})}}},
        responses: {200: json(strict({arrangement: ref('CimaArrangement')}), 'Terminated'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/agreements': {
      get: {
        summary: "[98] The entity's contract agreements, soonest notice deadline first, each with its current version, notice deadline, reminders, obligations and gaps, and the entity's reminder offsets. Anyone with a role on the entity, or a tenant admin",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({agreements: {type: 'array', items: ref('CimaAgreementSummary')}, reminders: ref('CimaContractReminders')}), 'Agreements'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: "[98] Record an agreement with one of the entity's providers (compliance owner, contributor or tenant admin): version 1 of its terms, with a pending clause checklist; an audit event",
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  providerId: id,
                  title: {type: 'string', minLength: 1, maxLength: AGREEMENT_TITLE_MAX_LENGTH},
                  ownerId: {...nullable('string', {format: 'uuid'}), description: 'The accountable owner: an active person from People'},
                  arrangementIds: {type: 'array', items: id, maxItems: AGREEMENT_ARRANGEMENTS_MAX, description: "Open arrangements with the agreement's provider"},
                  ...agreementTerms,
                },
                ['providerId', 'title'],
              ),
            },
          },
        },
        responses: {201: json(strict({agreement: ref('CimaAgreement')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/agreements/{agreementId}': {
      get: {
        summary: '[98] One agreement with every version and its clause review, its obligations and its history',
        parameters: [pathId('id', 'Legal entity id'), pathId('agreementId', 'Agreement id')],
        responses: {200: json(strict({agreement: ref('CimaAgreement')}), 'Agreement'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary: '[98] Change an agreement’s title, accountable owner or the arrangements it covers (the whole list); only the fields sent change. An audit event per field',
        parameters: [pathId('id', 'Legal entity id'), pathId('agreementId', 'Agreement id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({title: {type: 'string', minLength: 1, maxLength: AGREEMENT_TITLE_MAX_LENGTH}, ownerId: nullable('string', {format: 'uuid'}), arrangementIds: {type: 'array', items: id, maxItems: AGREEMENT_ARRANGEMENTS_MAX}})}}},
        responses: {200: json(strict({agreement: ref('CimaAgreement')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/agreements/{agreementId}/versions': {
      post: {
        summary: '[98] A new version of the terms (fields left out are kept from the current one) with a pending clause checklist; the earlier version and its review stay. An audit event per term changed',
        parameters: [pathId('id', 'Legal entity id'), pathId('agreementId', 'Agreement id'), idempotencyKey],
        requestBody: {content: {'application/json': {schema: input(agreementTerms)}}},
        responses: {201: json(strict({agreement: ref('CimaAgreement')}), 'Versioned'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/agreements/{agreementId}/obligations': {
      post: {
        summary: '[98] An obligation of the agreement, with an owner (an active person) and a due date; an audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('agreementId', 'Agreement id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({description: {type: 'string', minLength: 1, maxLength: AGREEMENT_TEXT_MAX_LENGTH}, ownerId: id, dueOn: day}, ['description', 'ownerId', 'dueOn'])}}},
        responses: {201: json(strict({agreement: ref('CimaAgreement')}), 'Added'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/clauses/{clauseId}': {
      patch: {
        summary: "[98] Record a clause of an agreement's current version, as a signed-in person (an API key or AI agent gets 403); only the fields sent change. A reading with source ai stays the AI's, unverified, until another person approves it or records their own reading with a status (source person without a status is a 400); audit and regulator access marked not_applicable also waits for another person's approval. An earlier version's clause is refused",
        parameters: [pathId('id', 'Legal entity id'), pathId('clauseId', 'Clause id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({status: {type: 'string', enum: [...CLAUSE_STATUSES]}, pageReference: nullable('string', {maxLength: AGREEMENT_TITLE_MAX_LENGTH}), evidence: agreementNote, source: {type: 'string', enum: [...CLAUSE_SOURCES], description: 'A person unless an AI extraction is named'}})}}},
        responses: {200: json(strict({agreement: ref('CimaAgreement')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/clauses/{clauseId}/approve': {
      post: {
        summary: '[98] A compliance owner or an independent reviewer (or a tenant admin), signed in, approves a clause that is not verified yet; never the person who recorded it. An API key or an AI agent is refused (403); approving again is a 400',
        parameters: [pathId('id', 'Legal entity id'), pathId('clauseId', 'Clause id'), idempotencyKey],
        responses: {200: json(strict({agreement: ref('CimaAgreement')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/obligations/{obligationId}': {
      patch: {
        summary: `[98] Change an open obligation (only the fields sent), or record it met (status ${OBLIGATION_STATUS.met}, on metOn or today in the entity's time zone, never in the future). A met obligation refuses every change. Moving an overdue obligation to a later due date also needs the approve role and a signed-in person (403 otherwise)`,
        parameters: [pathId('id', 'Legal entity id'), pathId('obligationId', 'Obligation id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({description: {type: 'string', minLength: 1, maxLength: AGREEMENT_TEXT_MAX_LENGTH}, ownerId: id, dueOn: day, status: {type: 'string', enum: [OBLIGATION_STATUS.met]}, metOn: day})}}},
        responses: {200: json(strict({agreement: ref('CimaAgreement')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/calendar': {
      get: {
        summary: "[102] The entity's CIMA calendar: every dated thing it owes, read from its registers (assessment, vendor reviews, contract notices, testing, board reporting, remediation), each with its recurrence, the clause its cadence cites or policy, and its state in the entity's time zone; the reminder offsets and the latest deliveries. Anyone with a role on it",
        parameters: [
          pathId('id', 'Legal entity id'),
          {name: 'kind', in: 'query', schema: {type: 'string', enum: [...CALENDAR_KINDS]}},
          {name: 'state', in: 'query', schema: {type: 'string', enum: [...CALENDAR_STATES]}},
        ],
        responses: {200: json(strict({calendar: ref('CimaCalendar')}), 'The calendar'), 400: errors[400], 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
    },
    '/api/cima/entities/{id}/calendar/reminders': {
      patch: {
        summary: "[102] How many days before each calendar task's due day its reminders fall (90/60/30 until set; contract notices keep the contract reminders). The compliance owner or a tenant admin; an audit event with the earlier and new offsets",
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({offsetDays: {type: 'array', items: {type: 'integer', minimum: 1, maximum: CALENDAR_REMINDER_MAX_DAYS}, minItems: 1, maxItems: CALENDAR_REMINDERS_MAX}}, ['offsetDays'])}}},
        responses: {200: json(strict({reminders: ref('CimaCalendarReminders')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/calendar/deliveries/{deliveryId}/retry': {
      post: {
        summary: '[102] Put a failed or interrupted calendar reminder back in the queue for the next daily run (anything else is a 400). The compliance owner or a tenant admin; an audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('deliveryId', 'Calendar reminder id'), idempotencyKey],
        responses: {200: json(strict({delivery: ref('CimaCalendarDelivery')}), 'Queued'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/contract-reminders': {
      patch: {
        summary: "[98] How many days before each agreement's notice deadline its reminders fall (the notice alerts' 90/60/30 until set). The compliance owner or a tenant admin; an audit event with the earlier and new offsets",
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({offsetDays: {type: 'array', items: {type: 'integer', minimum: 1, maximum: CONTRACT_REMINDER_MAX_DAYS}, minItems: 1, maxItems: CONTRACT_REMINDERS_MAX}}, ['offsetDays'])}}},
        responses: {200: json(strict({reminders: ref('CimaContractReminders')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/controls': {
      get: {
        summary: "[94] The entity's control packs (every version, newest first, with its change report), the controls of the version shown for each pack with their source clause and status, the readiness of the active in-force controls (N/A with none applicable; pending applicability counted apart), and the packs that can be loaded. Anyone with a role on it",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {
          200: json(
            strict({
              packs: {type: 'array', items: ref('ControlPack')},
              controls: {type: 'array', items: ref('EntityControl')},
              readiness: strict({
                applicable: {type: 'integer', minimum: 0},
                verified: {type: 'integer', minimum: 0},
                pendingApplicability: {type: 'integer', minimum: 0},
                byStatus: strict(Object.fromEntries(CONTROL_STATUSES.map((status) => [status, {type: 'integer', minimum: 0}]))),
                percent: {...nullable('integer'), description: 'Verified applicable controls ÷ applicable controls × 100, rounded down; null (N/A) with none applicable'},
                isFullyReady: {type: 'boolean'},
              }),
              available: {
                type: 'array',
                items: strict({key: {type: 'string', enum: [...PACK_KEYS]}, title: text, version: {type: 'integer'}, isPreview: {type: 'boolean'}, isExcluded: {type: 'boolean'}, exclusionNote: text, loadedVersion: nullable('integer')}),
              },
            }),
            'Controls',
          ),
          401: errors[401],
          403: entityErrors[403],
          404: entityErrors[404],
          500: errors[500],
        },
      },
    },
    '/api/cima/entities/{id}/controls/{controlId}': {
      patch: {
        summary: '[94] Record whether the control applies and who owns it (compliance owner or contributor). Not applicable needs a rationale and counts only once someone else approves it; a change clears the approval. An audit event naming the fields',
        parameters: [pathId('id', 'Legal entity id'), pathId('controlId', 'Control id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({applicability: {type: 'string', enum: [...APPLICABILITIES]}, rationale: {type: 'string', maxLength: CONTROL_RATIONALE_MAX_LENGTH}, ownerUserId: {...nullable('string'), format: 'uuid'}})}},
        },
        responses: {200: json(strict({control: ref('EntityControl')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/controls/{controlId}/approve': {
      post: {
        summary: '[94] Approve the rationale of a control marked not applicable (compliance owner or independent reviewer, signed in; never its author). An audit event. A repeat changes nothing',
        parameters: [pathId('id', 'Legal entity id'), pathId('controlId', 'Control id'), idempotencyKey],
        responses: {200: json(strict({control: ref('EntityControl')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/packs': {
      post: {
        summary: "[94] Load the latest version of a control pack for the entity (compliance owner), unreviewed. Refused for a licence the pack's instruments exclude (a mutual or private fund for the CIMA cybersecurity pack). An audit event",
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({packKey: {type: 'string', enum: [...PACK_KEYS]}}, ['packKey'])}}},
        responses: {201: json(strict({pack: ref('ControlPack')}), 'Loaded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/packs/{packId}/review': {
      post: {
        summary: '[94] Review the source mapping of an unreviewed version (compliance owner, signed in: never a script or an API key), with a note; the reviewer and date are kept. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('packId', 'Control pack id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({note: {type: 'string', minLength: 1, maxLength: PACK_REVIEW_NOTE_MAX_LENGTH}}, ['note'])}}},
        responses: {200: json(strict({pack: ref('ControlPack')}), 'Reviewed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/packs/{packId}/publish': {
      post: {
        summary: '[94] Publish a reviewed, in-force version (compliance owner, signed in): it becomes active, the version before is superseded and kept, and a change report is recorded. Refused for an unreviewed version, a preview, an excluded licence, or a control without source metadata or tests. markObligationsApplicable also marks every control that asks for something, and nobody has decided on, as applicable',
        parameters: [pathId('id', 'Legal entity id'), pathId('packId', 'Control pack id'), idempotencyKey],
        requestBody: {required: false, content: {'application/json': {schema: input({markObligationsApplicable: {type: 'boolean'}})}}},
        responses: {200: json(strict({pack: ref('ControlPack')}), 'Published'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assets': {
      get: {
        summary: "[96] The entity's asset register: applications of the register linked to it with their CIMA facts and gaps (archived ones last), and the orphans: its assets whose owner has left or that relate to an archived item, and active applications linked to no entity",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({assets: {type: 'array', items: ref('EntityAsset')}, orphans: {type: 'array', items: ref('AssetOrphan')}}), 'Asset register'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: '[96] Link an application of the register to the entity as its asset, with any facts (the compliance owner, a contributor or a tenant admin). The application is changed in the register, never here. An audit event',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({appId: id, ...assetFactInput}, ['appId'])}}},
        responses: {201: json(strict({asset: ref('EntityAsset')}), 'Linked'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assets/{assetId}': {
      get: {
        summary: '[96] One asset of the entity, removed or not',
        parameters: [pathId('id', 'Legal entity id'), pathId('assetId', 'Asset id')],
        responses: {200: json(strict({asset: ref('EntityAsset')}), 'Asset'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary: "[96] Change the asset's facts; a fact left out keeps its value. An audit event naming the facts changed",
        parameters: [pathId('id', 'Legal entity id'), pathId('assetId', 'Asset id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(assetFactInput)}}},
        responses: {200: json(strict({asset: ref('EntityAsset')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assets/{assetId}/remove': {
      post: {
        summary: '[96] The application stops being the entity\'s asset; the link stays as history and the application stays in the register; an audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('assetId', 'Asset id'), idempotencyKey],
        responses: {200: json(strict({asset: ref('EntityAsset')}), 'Removed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assets/{assetId}/evidence': {
      post: {
        summary: '[96] Add a link to evidence about the asset (an http(s) address and what it shows); an audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('assetId', 'Asset id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({url: {type: 'string', maxLength: ASSET_LINK_MAX_LENGTH}, label: {type: 'string', maxLength: EVIDENCE_LABEL_MAX_LENGTH}}, ['url', 'label'])}}},
        responses: {201: json(strict({asset: ref('EntityAsset')}), 'Added'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/evidence': {
      get: {
        summary: "[95] The entity's evidence records, newest first, each with every version (never the files) and its gaps; the retention period per measure; and whether a malware scanner is set up. Anyone with a role on it",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {
          200: json(strict({evidence: {type: 'array', items: ref('Evidence')}, retention: {type: 'array', items: ref('RetentionPeriod')}, isScannerSetUp: {type: 'boolean'}}), 'Evidence'),
          401: errors[401],
          403: entityErrors[403],
          404: entityErrors[404],
          500: errors[500],
        },
      },
      post: {
        summary: '[95] Add evidence (compliance owner or contributor, signed in: an API key gets 403): a link, or a file kept in the database. A file waits for its malware scan and cannot be downloaded until it is clean. Uploads count against the limit before the file is checked. An audit event',
        description:
          `A file is sent as base64 (contentBase64) with its name: at most ${EVIDENCE_FILE_MAX_BYTES / BYTES_PER_MB} MB, one of ${EVIDENCE_FILE_EXTENSIONS.join(', ')}, and its bytes must match its type. ` +
          `Its name is cleaned (no path). At most ${EVIDENCE_UPLOAD_RATE_LIMIT} uploads per person every ${EVIDENCE_RATE_WINDOW_MS / 60_000} minutes (429). ` +
          `controlIds are the entity's controls, assetIds its assets (at most ${EVIDENCE_LINKS_MAX} each). collectedOn is today or earlier; expiresOn is after it.`,
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  ...evidenceInput,
                  collectedOn: day,
                  expiresOn: day,
                  url: {type: 'string', maxLength: ASSET_LINK_MAX_LENGTH},
                  file: input({name: text, contentBase64: text}, ['name', 'contentBase64']),
                },
                ['title', 'collectedOn', 'expiresOn'],
              ),
            },
          },
        },
        responses: {201: json(strict({evidence: ref('Evidence')}), 'Added'), ...entityErrors, 429: json(ref('Error'), 'Too many uploads by this person: try again after Retry-After seconds')},
      },
    },
    '/api/cima/entities/{id}/evidence/{evidenceId}': {
      get: {
        summary: '[95] One evidence record with every version',
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id')],
        responses: {200: json(strict({evidence: ref('Evidence')}), 'Evidence'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary: "[95] Change the fields sent of open evidence (compliance owner or contributor); a field left out keeps its value. Linking another control clears the current version's review, so every linked control waits for a new one; removing a link keeps it. An audit event per field changed, with its earlier and new value (free text by name only). Archived evidence is a 400",
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(evidenceInput)}}},
        responses: {200: json(strict({evidence: ref('Evidence')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/evidence/{evidenceId}/versions': {
      post: {
        summary: '[95] Replace the evidence with a new version (a link or a file, with its dates), signed in (an API key gets 403); every earlier version keeps its checksum. A file waits for its malware scan. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({collectedOn: day, expiresOn: day, url: {type: 'string', maxLength: ASSET_LINK_MAX_LENGTH}, file: input({name: text, contentBase64: text}, ['name', 'contentBase64'])}, ['collectedOn', 'expiresOn'])}},
        },
        responses: {201: json(strict({evidence: ref('Evidence')}), 'Replaced'), ...entityErrors, 429: json(ref('Error'), 'Too many uploads by this person: try again after Retry-After seconds')},
      },
    },
    '/api/cima/entities/{id}/evidence/{evidenceId}/review': {
      post: {
        summary: '[95] Review the current version (compliance owner or independent reviewer, signed in): never the person who added it, never a file before its scan is clean, never an expired one. Only a reviewed version verifies a control. A repeat is a 400',
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({version: {type: 'integer', minimum: 1}}, ['version'])}}},
        responses: {200: json(strict({evidence: ref('Evidence')}), 'Reviewed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/evidence/{evidenceId}/archive': {
      post: {
        summary: '[95] Archive the evidence (compliance owner or contributor): it stays as history and stops counting for its controls. A repeat is a 400',
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id'), idempotencyKey],
        responses: {200: json(strict({evidence: ref('Evidence')}), 'Archived'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/evidence/{evidenceId}/legal-hold': {
      post: {
        summary: '[95] Put the evidence on legal hold with a reason, or take it off (compliance owner, signed in). Its files cannot be deleted while on hold. Asking for the state it is in is a 400',
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({isOnHold: {type: 'boolean'}, reason: {type: 'string', maxLength: EVIDENCE_TEXT_MAX_LENGTH}}, ['isOnHold'])}}},
        responses: {200: json(strict({evidence: ref('Evidence')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/evidence/{evidenceId}/delete-files': {
      post: {
        summary: '[95] Delete the stored files of the evidence once past its retention (compliance owner, signed in): refused (400) on legal hold, for evidence never linked to a control, while a measure it was ever linked to has no retention period (unlinking keeps the measure), and until the longest of those periods has passed since it expired. The records, checksums and history stay; the evidence is archived. A repeat is a 400',
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id'), idempotencyKey],
        responses: {200: json(strict({evidence: ref('Evidence')}), 'Files deleted'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/evidence/{evidenceId}/download-links': {
      post: {
        summary: `[95] A single-use link to download one version's file (the current one unless version says), for this person or key only, valid ${EVIDENCE_DOWNLOAD_LINK_MS / 60_000} minutes. Only a clean file that is still kept. Anyone with a role on the entity; at most ${EVIDENCE_DOWNLOAD_RATE_LIMIT} per person every ${EVIDENCE_RATE_WINDOW_MS / 60_000} minutes (429). Safe to repeat`,
        parameters: [pathId('id', 'Legal entity id'), pathId('evidenceId', 'Evidence id')],
        requestBody: {required: false, content: {'application/json': {schema: input({version: {type: 'integer', minimum: 1}})}}},
        responses: {
          200: json(strict({link: strict({url: text, expiresAt: timestamp, version: {type: 'integer', minimum: 1}})}), 'Link'),
          ...entityErrors,
          429: json(ref('Error'), 'Too many downloads by this person: try again after Retry-After seconds'),
        },
      },
    },
    '/api/cima/entities/{id}/evidence-downloads/{token}': {
      get: {
        summary: '[95] The file behind a download link: once, for the person or key it was made for, while it lasts and the file is clean. Always an attachment (application/octet-stream, nosniff, never cached); an audit event records the download. Any other link is a 404',
        parameters: [pathId('id', 'Legal entity id'), {name: 'token', in: 'path', required: true, schema: text}],
        responses: {200: {description: 'The file, as an attachment', content: {[OCTET_STREAM]: {schema: {type: 'string', format: 'binary'}}}}, ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/evidence-scans': {
      post: {
        summary: "[95] Scan the entity's files still waiting for their malware scan (compliance owner or contributor). With no scanner set up (CLAMAV_ADDRESS), nothing is scanned and every file keeps waiting. Safe to repeat",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {
          200: json(strict({scan: strict({isScannerSetUp: {type: 'boolean'}, scanned: {type: 'integer'}, clean: {type: 'integer'}, infected: {type: 'integer'}, failed: {type: 'integer'}, waiting: {type: 'integer'}})}), 'Scanned'),
          ...entityErrors,
        },
      },
    },
    '/api/cima/entities/{id}/evidence-retention': {
      post: {
        summary: '[95] Set how many months evidence of one measure is kept after it expires (compliance owner, signed in). No period is assumed for any measure. An audit event with the earlier and new period',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({measure: {type: 'string', enum: [...RETENTION_MEASURES]}, retentionMonths: {type: 'integer', minimum: 1, maximum: RETENTION_MONTHS_MAX}}, ['measure', 'retentionMonths'])}},
        },
        responses: {200: json(strict({retention: {type: 'array', items: ref('RetentionPeriod')}}), 'Set'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/findings': {
      get: {
        summary: "[95] The entity's findings, newest first, with their retests and gaps. Anyone with a role on it",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({findings: {type: 'array', items: ref('Finding')}}), 'Findings'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: '[95] Open a finding (compliance owner or contributor): title, severity and source are required. Its controls are failed while it is open. An audit event',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(findingInput, ['title', 'severity', 'source'])}}},
        responses: {201: json(strict({finding: ref('Finding')}), 'Opened'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/findings/{findingId}': {
      patch: {
        summary: '[95] Change the fields sent of an open finding (compliance owner or contributor). A closure rationale needs a signed-in person, recorded as its writer. A contributor can only add controls: taking one off needs the compliance owner or a tenant admin (403). An audit event per field changed. A closed finding is a 400',
        parameters: [pathId('id', 'Legal entity id'), pathId('findingId', 'Finding id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({...findingInput, closureRationale: {...nullable('string'), maxLength: EVIDENCE_TEXT_MAX_LENGTH}})}}},
        responses: {200: json(strict({finding: ref('Finding')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/findings/{findingId}/retests': {
      post: {
        summary: '[95] Record a retest of an open finding, signed in (an API key gets 403): pass or fail, the day it was done (not in the future, not before the finding was opened), a note and optional evidence of this entity. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('findingId', 'Finding id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({result: {type: 'string', enum: [...RETEST_RESULTS]}, testedOn: day, note: {type: 'string', maxLength: EVIDENCE_TEXT_MAX_LENGTH}, evidenceId: {...nullable('string'), format: 'uuid'}}, ['result', 'testedOn'])}},
        },
        responses: {201: json(strict({finding: ref('Finding')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/findings/{findingId}/close': {
      post: {
        summary: '[95] Close a finding (compliance owner or independent reviewer, signed in) on its latest retest when it passed, or on its rationale; never on a retest the closer recorded or a rationale they wrote (403). With neither it is a 400; so is closing it again',
        parameters: [pathId('id', 'Legal entity id'), pathId('findingId', 'Finding id'), idempotencyKey],
        responses: {200: json(strict({finding: ref('Finding')}), 'Closed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assessments': {
      get: {
        summary: "[101] The entity's assessment schedule and where it stands against it, its annual self-assessments with their attestations, and the board's decisions and actions. Anyone with a role on it",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Assessments and board'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: '[101] Start the assessment due next on the approved schedule, against the active pack version (compliance owner or contributor). Without an approved schedule or an active pack, or for a cycle already started, it is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        responses: {201: json(strict({register: ref('AssessmentRegister')}), 'Started'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assessment-schedule': {
      post: {
        summary: '[101] Set and approve the assessment schedule (compliance owner, signed in; an API key gets 403): the first due date (later ones on its anniversary; 29 February falls on 28 February in a common year), whether approval needs independence, and whether the monthly board pack (a product default) is on. Only the fields sent change; an audit event per field changed',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({firstDueOn: day, requiresIndependence: {type: 'boolean'}, hasMonthlyBoardPack: {type: 'boolean'}})}}},
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Set'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assessments/{assessmentId}': {
      patch: {
        summary: "[101] Change the fields sent of a draft assessment (compliance owner or contributor): its risk appetite, its documents (evidence of this entity, each with its purpose) and the people responsible (members). An audit event per field changed; free text by name only. A submitted or approved one is a 400",
        parameters: [pathId('id', 'Legal entity id'), pathId('assessmentId', 'Assessment id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input({
                riskAppetite: {...nullable('string'), maxLength: ASSESSMENT_TEXT_MAX_LENGTH},
                documents: {type: 'array', maxItems: ASSESSMENT_DOCUMENTS_MAX, items: input({evidenceId: id, purpose: {type: 'string', enum: [...ASSESSMENT_DOCUMENT_PURPOSES]}}, ['evidenceId', 'purpose'])},
                personnel: {type: 'array', maxItems: ASSESSMENT_PERSONNEL_MAX, items: input({userId: id, responsibility: {type: 'string', minLength: 1, maxLength: BOARD_TITLE_MAX_LENGTH}}, ['userId', 'responsibility'])},
              }),
            },
          },
        },
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assessments/{assessmentId}/attestations': {
      post: {
        summary: '[101] Attest one applicable control of a draft (compliance owner or contributor, signed in; an API key gets 403). Satisfied needs current evidence a person reviewed and no open finding: an uploaded file alone is a 400. A note is required unless satisfied. An audit event with the earlier and new result',
        parameters: [pathId('id', 'Legal entity id'), pathId('assessmentId', 'Assessment id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({controlId: id, result: {type: 'string', enum: [...ATTESTATION_RESULTS]}, note: {...nullable('string'), maxLength: ASSESSMENT_TEXT_MAX_LENGTH}}, ['controlId', 'result'])}},
        },
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Attested'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assessments/{assessmentId}/submit': {
      post: {
        summary: "[101] Submit a draft for approval (compliance owner or contributor, signed in), once every control's applicability is decided and every applicable control is attested; otherwise a 400. An audit event",
        parameters: [pathId('id', 'Legal entity id'), pathId('assessmentId', 'Assessment id'), idempotencyKey],
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Submitted'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assessments/{assessmentId}/return': {
      post: {
        summary: '[101] Return a submitted assessment to draft (compliance owner or independent reviewer, signed in), saying what needs to change. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('assessmentId', 'Assessment id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({note: {type: 'string', minLength: 1, maxLength: ASSESSMENT_TEXT_MAX_LENGTH}}, ['note'])}}},
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Returned'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assessments/{assessmentId}/approve': {
      post: {
        summary: '[101] Sign off a submitted assessment (compliance owner or independent reviewer, signed in). Never someone who started or submitted it, nor, where independence is required, someone who attested any of it (403). Approving it again is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('assessmentId', 'Assessment id'), idempotencyKey],
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/board-decisions': {
      post: {
        summary: '[101] Record a decision of the governing body (compliance owner or contributor, signed in): the day (not in the future), what was decided and optionally the assessment it is about. Never changed afterwards. An audit event',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {decidedOn: day, title: {type: 'string', minLength: 1, maxLength: BOARD_TITLE_MAX_LENGTH}, details: {...nullable('string'), maxLength: ASSESSMENT_TEXT_MAX_LENGTH}, assessmentId: {...nullable('string'), format: 'uuid'}},
                ['decidedOn', 'title'],
              ),
            },
          },
        },
        responses: {201: json(strict({register: ref('AssessmentRegister')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/board-decisions/{decisionId}/actions': {
      post: {
        summary: '[101] Add a follow-up action to a board decision (compliance owner or contributor): a title, an owner (a member) and a due date not before the decision. Open until verified. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('decisionId', 'Board decision id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({title: {type: 'string', minLength: 1, maxLength: BOARD_TITLE_MAX_LENGTH}, ownerUserId: {...nullable('string'), format: 'uuid'}, dueOn: nullable('string', {format: 'date'})}, ['title'])}},
        },
        responses: {201: json(strict({register: ref('AssessmentRegister')}), 'Added'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/board-actions/{actionId}/complete': {
      post: {
        summary: '[101] Mark an open board action done (compliance owner or contributor, signed in), with an optional note. It stays open until someone else verifies it. Completing it again is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('actionId', 'Board action id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({note: {...nullable('string'), maxLength: ASSESSMENT_TEXT_MAX_LENGTH}})}}},
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Completed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/board-actions/{actionId}/verify': {
      post: {
        summary: '[101] Verify a completed board action, which closes it (compliance owner or independent reviewer, signed in). Never the person who completed it (403). An open or verified action is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('actionId', 'Board action id'), idempotencyKey],
        responses: {200: json(strict({register: ref('AssessmentRegister')}), 'Verified'), ...entityErrors},
      },
    },
    // [106] Inspection reports, snapshots and the bundle (spec F12, T12).
    '/api/cima/entities/{id}/reports': {
      get: {
        summary: "[106] The nine inspection reports of the entity's current state, with how many records and unresolved gaps each holds. Anyone with a role on it",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {
          200: json(
            strict({
              asOf: day,
              reports: {
                type: 'array',
                items: strict({kind: {type: 'string', enum: [...CIMA_REPORT_KINDS]}, title: text, rowCount: {type: 'integer', minimum: 0}, gapCount: {type: 'integer', minimum: 0}}),
              },
            }),
            'Reports',
          ),
          401: errors[401],
          403: entityErrors[403],
          404: entityErrors[404],
          500: errors[500],
        },
      },
    },
    '/api/cima/entities/{id}/reports/{kind}': {
      get: {
        summary: `[106] Preview one report as it will download: its cover (legal entity, as-of date, pack version, scope, owner, approval status, the inspection-aid label), register (the first ${REPORT_PDF_ROWS_MAX} rows), unresolved gaps, evidence references, source clauses and exclusions. Of the current state (always Draft), or of a snapshot (?snapshot=id); ?redacted=true leaves out sensitive values. Anyone with a role on the entity`,
        parameters: [
          pathId('id', 'Legal entity id'),
          {name: 'kind', in: 'path', required: true, schema: {type: 'string', enum: [...CIMA_REPORT_KINDS]}},
          {name: 'snapshot', in: 'query', required: false, schema: {type: 'string', format: 'uuid'}},
          {name: 'redacted', in: 'query', required: false, schema: {type: 'string', enum: [REPORT_FLAG_ON]}},
        ],
        responses: {
          200: json(
            strict({
              kind: {type: 'string', enum: [...CIMA_REPORT_KINDS]},
              status: {type: 'string', enum: [...REPORT_STATUSES]},
              rowCount: {type: 'integer', minimum: 0},
              report: strict({
                title: text,
                cover: {type: 'array', items: strict({label: text, value: text})},
                sections: {
                  type: 'array',
                  items: strict({
                    title: text,
                    blocks: {
                      type: 'array',
                      items: strict(
                        {
                          heading: text,
                          lines: {type: 'array', items: text},
                          table: strict({columns: {type: 'array', items: text}, rows: {type: 'array', items: {type: 'array', items: text}}, more: {type: 'integer', minimum: 0}}),
                          empty: text,
                        },
                        ['heading', 'lines', 'table', 'empty'],
                      ),
                    },
                  }),
                },
              }),
            }),
            'Preview',
          ),
          401: errors[401],
          403: entityErrors[403],
          404: entityErrors[404],
          500: errors[500],
        },
      },
    },
    '/api/cima/entities/{id}/report-snapshots': {
      get: {
        summary: "[106] The entity's report snapshots, newest first. Anyone with a role on it",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({snapshots: {type: 'array', items: ref('ReportSnapshot')}}), 'Snapshots'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: `[106] Freeze all nine reports as they stand now (compliance owner or contributor, signed in: an API key or an agent is a 403). A draft until someone else approves it. Not on an archived entity (400). At most ${REPORT_EXPORT_RATE_LIMIT} per person every ${REPORT_RATE_WINDOW_MS / 60_000} minutes (429). An audit event`,
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        responses: {
          201: json(strict({snapshot: ref('ReportSnapshot')}), 'Generated'),
          ...entityErrors,
          429: json(ref('Error'), 'Too many snapshots by this person: try again after Retry-After seconds'),
        },
      },
    },
    '/api/cima/entities/{id}/report-snapshots/{snapshotId}/approve': {
      post: {
        summary: '[106] Approve a draft snapshot (compliance owner or independent reviewer, signed in). Never the person who generated it, an API key or an agent (403). Its PDFs are stored as approved and it never changes again; approving it again is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('snapshotId', 'Report snapshot id'), idempotencyKey],
        responses: {200: json(strict({snapshot: ref('ReportSnapshot')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/report-links': {
      post: {
        summary: `[106] A single-use link to download one report (PDF or CSV, kind required) or the inspection bundle (ZIP: every report, a manifest of file names, SHA-256 and record ids, and the evidence files; no kind), of a snapshot (snapshotId) or of the current state, redacted when isRedacted. For this person or key only, valid ${REPORT_DOWNLOAD_LINK_MS / 60_000} minutes. Anyone with a role on the entity; at most ${REPORT_EXPORT_RATE_LIMIT} per person every ${REPORT_RATE_WINDOW_MS / 60_000} minutes, counted before the request is checked (429). Safe to repeat`,
        parameters: [pathId('id', 'Legal entity id')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  snapshotId: {type: ['string', 'null'], format: 'uuid'},
                  kind: {type: ['string', 'null'], enum: [...CIMA_REPORT_KINDS, null]},
                  format: {type: 'string', enum: [...REPORT_FORMATS]},
                  isRedacted: {type: 'boolean'},
                },
                ['format'],
              ),
            },
          },
        },
        responses: {
          200: json(strict({link: strict({url: text, expiresAt: timestamp, fileName: text})}), 'Link'),
          ...entityErrors,
          429: json(ref('Error'), 'Too many downloads by this person: try again after Retry-After seconds'),
        },
      },
    },
    '/api/cima/entities/{id}/report-downloads/{token}': {
      get: {
        summary: '[106] The report or bundle behind a download link: once, for the person or key it was made for, while it lasts. Always an attachment (nosniff, never cached); an audit event records the export with the file name and its SHA-256. Any other link is a 404',
        parameters: [pathId('id', 'Legal entity id'), {name: 'token', in: 'path', required: true, schema: text}],
        responses: {
          200: {
            description: 'The file, as an attachment',
            content: {
              [PDF_CONTENT_TYPE]: {schema: {type: 'string', format: 'binary'}},
              [CSV_CONTENT_TYPE]: {schema: {type: 'string'}},
              [ZIP_CONTENT_TYPE]: {schema: {type: 'string', format: 'binary'}},
            },
          },
          ...entityErrors,
        },
      },
    },
    // [104] Continuity plans, recovery exercises and exit tasks (spec F08, T08).
    '/api/cima/entities/{id}/continuity-plans': {
      get: {
        summary: "[104] The entity's continuity plans with their apps, providers, exercises and gaps, every exit task of its arrangements, and the critical apps and material providers no plan covers. Anyone with a role on it",
        parameters: [pathId('id', 'Legal entity id')],
        responses: {
          200: json(
            strict({
              plans: {type: 'array', items: ref('ContinuityPlan')},
              exitTasks: {type: 'array', items: ref('ExitTask'), description: 'Open first, the earliest due first'},
              uncoveredApps: {type: 'array', items: uncoveredRef, description: 'Critical apps of the entity, or apps of unknown criticality, in no plan: a gap'},
              uncoveredProviders: {type: 'array', items: uncoveredRef, description: 'Providers of open material arrangements, or of unknown materiality, in no plan: a gap'},
            }),
            'Continuity',
          ),
          401: errors[401],
          403: entityErrors[403],
          404: entityErrors[404],
          500: errors[500],
        },
      },
      post: {
        summary: '[104] Add a continuity plan (compliance owner or contributor): a title, and its scope, owner, plan document, backups, critical apps and providers when known. Evidence must be of this entity. An audit event',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(continuityPlanInput, ['title'])}}},
        responses: {201: json(strict({plan: ref('ContinuityPlan')}), 'Added'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/continuity-plans/{planId}': {
      get: {
        summary: '[104] One continuity plan of the entity',
        parameters: [pathId('id', 'Legal entity id'), pathId('planId', 'Continuity plan id')],
        responses: {200: json(strict({plan: ref('ContinuityPlan')}), 'The plan'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary: '[104] Change the fields sent of a plan (compliance owner or contributor). assetIds and providerIds replace the lists; a provider taken off loses what the plan recorded about it. An audit event per field changed, free text by name only',
        parameters: [pathId('id', 'Legal entity id'), pathId('planId', 'Continuity plan id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(continuityPlanInput)}}},
        responses: {200: json(strict({plan: ref('ContinuityPlan')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/continuity-plans/{planId}/providers/{providerId}': {
      patch: {
        summary: '[104] What the plan records about one of its providers: an alternative, evidence of its recovery commitments and its exit plan. Only the fields sent change; a provider not linked to the plan is a 404',
        parameters: [pathId('id', 'Legal entity id'), pathId('planId', 'Continuity plan id'), pathId('providerId', 'Provider id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input({
                alternative: {...nullable('string'), maxLength: CONTINUITY_TEXT_MAX_LENGTH, description: 'Who could take over the service'},
                recoveryEvidenceId: {...nullable('string'), format: 'uuid'},
                exitPlanEvidenceId: {...nullable('string'), format: 'uuid'},
              }),
            },
          },
        },
        responses: {200: json(strict({plan: ref('ContinuityPlan')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/continuity-plans/{planId}/exercises': {
      post: {
        summary: '[104] Schedule a recovery exercise (a restoration test, a failover) of one app the plan covers. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('planId', 'Continuity plan id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({title: {type: 'string', minLength: 1, maxLength: CONTINUITY_TITLE_MAX_LENGTH}, assetId: id, scheduledOn: day}, ['title', 'assetId', 'scheduledOn'])}},
        },
        responses: {201: json(strict({exercise: ref('RecoveryExercise')}), 'Scheduled'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/exercises/{exerciseId}/result': {
      post: {
        summary:
          "[104] T08: record how an exercise went, signed in (an API key gets 403), once: the day it ran (not in the future), whether the app was recovered, recovery and data loss in minutes (null: unknown), exceptions, follow-up (required unless it passed) and evidence. Judged against the app's RTO and RPO; recording it again is a 400. An audit event",
        parameters: [pathId('id', 'Legal entity id'), pathId('exerciseId', 'Exercise id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  performedOn: day,
                  isRecovered: {type: 'boolean'},
                  recoveryMinutes: minutes,
                  dataLossMinutes: minutes,
                  exceptions: {...nullable('string'), maxLength: CONTINUITY_TEXT_MAX_LENGTH},
                  followUp: {...nullable('string'), maxLength: CONTINUITY_TEXT_MAX_LENGTH},
                  evidenceId: {...nullable('string'), format: 'uuid'},
                },
                ['performedOn', 'isRecovered'],
              ),
            },
          },
        },
        responses: {200: json(strict({exercise: ref('RecoveryExercise')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/arrangements/{arrangementId}/exit-tasks': {
      post: {
        summary: "[104] Add an exit step to an outsourcing arrangement (or its one data return or destruction task), before or after it ends, with an optional due date not in the past. Terminating an arrangement adds both when missing. An audit event",
        parameters: [pathId('id', 'Legal entity id'), pathId('arrangementId', 'Arrangement id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({kind: {type: 'string', enum: [...EXIT_TASK_KINDS]}, title: {...nullable('string'), maxLength: CONTINUITY_TITLE_MAX_LENGTH}, dueOn: nullable('string', {format: 'date'})})}},
        },
        responses: {201: json(strict({exitTask: ref('ExitTask')}), 'Added'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/exit-tasks/{taskId}/complete': {
      post: {
        summary: '[104] T08: record an exit task done, signed in (an API key gets 403), on a day not in the future. Data return or destruction needs its method and evidence of this entity. Completing it again is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('taskId', 'Exit task id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({doneOn: day, disposalMethod: {type: ['string', 'null'], enum: [...DISPOSAL_METHODS, null]}, evidenceId: {...nullable('string'), format: 'uuid'}}, ['doneOn'])}},
        },
        responses: {200: json(strict({exitTask: ref('ExitTask')}), 'Done'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/security': {
      get: {
        summary: "[103] The entity's technical security evidence: one task per area with its cadence, state and gaps, the outside results imported (newest first), and the critical dependency notices on its applications with the remediation assigned. Anyone with a role on it",
        description:
          '`noticeSource` is OSV.dev, the source of the notices, for the entity\'s applications only: when it last answered, and which of them it checks. ' +
          'No notice means nothing only while it is current: with no application it checks, the entity is not monitored.',
        parameters: [pathId('id', 'Legal entity id')],
        responses: {
          200: json(
            strict({tasks: {type: 'array', items: ref('SecurityTask')}, results: {type: 'array', items: ref('SecurityResult')}, notices: {type: 'array', items: ref('CriticalDependencyNotice')}, noticeSource: ref('MonitoringSource')}),
            'Technical security evidence',
          ),
          401: errors[401],
          403: entityErrors[403],
          404: entityErrors[404],
          500: errors[500],
        },
      },
    },
    '/api/cima/entities/{id}/security/tasks': {
      post: {
        summary: '[103] Set up one evidence task for each area that has none (compliance owner or contributor, signed in; an API key gets 403): a clause cadence where a verified clause sets one, else a policy cadence you set, waiting for someone else to approve it. Nothing left to set up is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        responses: {201: json(strict({tasks: {type: 'array', items: ref('SecurityTask')}}), 'Set up'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/security/tasks/{taskId}': {
      patch: {
        summary: '[103] Change the fields sent of an evidence task (compliance owner or contributor): its owner, its cadence (a new policy cadence waits for approval again; a clause cadence can only be made more frequent) and the vault evidence linked to it. An audit event per field changed',
        parameters: [pathId('id', 'Legal entity id'), pathId('taskId', 'Evidence task id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input({
                ownerUserId: {...nullable('string'), format: 'uuid'},
                cadenceMonths: {type: 'integer', minimum: 1, maximum: SECURITY_CADENCE_MONTHS_MAX},
                evidenceIds: {type: 'array', items: id, maxItems: EVIDENCE_LINKS_MAX},
              }),
            },
          },
        },
        responses: {200: json(strict({task: ref('SecurityTask')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/security/tasks/{taskId}/approve': {
      post: {
        summary: '[103] Approve a task\'s policy cadence (compliance owner or independent reviewer, signed in; an API key gets 403), never one you set (403). A clause cadence, or one already approved, is a 400. An audit event',
        parameters: [pathId('id', 'Legal entity id'), pathId('taskId', 'Evidence task id'), idempotencyKey],
        responses: {200: json(strict({task: ref('SecurityTask')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/security/results/import/dry-run': {
      post: {
        summary: '[103] Dry run of a CSV import of outside scanner and test results: what each row would do, or why it cannot, writing nothing',
        description:
          `The body is the CSV file (UTF-8, at most ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB and ${CSV_IMPORT_MAX_ROWS} rows). Columns: ${SECURITY_CSV_COLUMNS.join(', ')} ` +
          `(${SECURITY_CSV_REQUIRED.join(', ')} required; severity for a fail only). App Register runs no scan: each row is what the file says. ` +
          'A row for an area only outside evidence can satisfy (training, data protection) is an error: link reviewed vault evidence instead. ' +
          'Rows about one area and reference form its history, oldest first: a fail opens a finding and each later row retests it, dated no earlier than the fail. ' +
          `A dry run and an import each count towards ${EVIDENCE_UPLOAD_RATE_LIMIT} files per person every ${EVIDENCE_RATE_WINDOW_MS / 60_000} minutes (429). Writes nothing.`,
        parameters: [pathId('id', 'Legal entity id')],
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({plan: ref('SecurityImportPlan')}), 'The plan'), ...entityErrors, 429: json(ref('Error'), 'Too many CSV imports by this person: try again after Retry-After seconds')},
      },
    },
    '/api/cima/entities/{id}/security/results/import': {
      post: {
        summary: '[103] Import outside scanner and test results from CSV (compliance owner or contributor): a fail opens a finding; a result about an open finding with the same area and reference retests it, signed in only',
        description:
          'Send the same file as the dry run and its `planHash`. 400 and nothing changes when the file or the register changed since the dry run, or while any row has an error. ' +
          'Rows already imported are skipped. `added` are new results, `updated` retests recorded, `unchanged` rows already imported; `removed` is always 0.',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey, {name: API_QUERY.planHash, in: 'query', required: true, schema: text}],
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({import: ref('DependencyImport')}), 'Imported'), ...entityErrors, 429: json(ref('Error'), 'Too many CSV imports by this person: try again after Retry-After seconds')},
      },
    },
    '/api/cima/entities/{id}/assets/import/dry-run': {
      post: {
        summary: '[96] Dry run of an asset CSV import: what each row would do, or why it cannot, writing nothing',
        description:
          `The body is the CSV file (UTF-8, at most ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB and ${CSV_IMPORT_MAX_ROWS} rows). Columns: ${ASSET_CSV_COLUMNS.join(', ')} ` +
          `(${APP_CSV_REQUIRED.join(', ')} required; ${ASSET_CSV_ONLY_COLUMNS.join(', ')} are the CIMA facts). Rows are matched to the register as the applications import does. Safe to repeat.`,
        parameters: [pathId('id', 'Legal entity id'), {name: API_QUERY.onDuplicate, in: 'query', schema: {type: 'string', enum: [...ON_DUPLICATES]}}],
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({plan: ref('ImportPlan')}), 'The plan'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/assets/import': {
      post: {
        summary: '[96] Import assets from CSV: saves only the accepted rows without an error, and links each to the entity; an audit event with the counts',
        description:
          'Send the same file and `onDuplicate` as the dry run, its `planHash`, and `accept`: the lines to save, such as 2,5,9. A row with an error is never saved. ' +
          '400 and nothing changes when the file, the register or the facts changed since the dry run. Importing the same file again adds nothing. ' +
          '`added` are created applications, `updated` updated ones, `unchanged` every other row; `removed` is always 0.',
        parameters: [
          pathId('id', 'Legal entity id'),
          idempotencyKey,
          {name: API_QUERY.onDuplicate, in: 'query', schema: {type: 'string', enum: [...ON_DUPLICATES]}},
          {name: API_QUERY.planHash, in: 'query', required: true, schema: text},
          {name: API_QUERY.accept, in: 'query', required: true, schema: text},
        ],
        requestBody: {required: true, content: {'text/csv': {schema: {type: 'string'}}}},
        responses: {200: json(strict({import: ref('DependencyImport')}), 'Imported'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents': {
      get: {
        summary: '[100] The legal entity\'s incidents, most urgent on the notification clock first: anyone with a role on it, or a tenant admin',
        parameters: [pathId('id', 'Legal entity id')],
        responses: {200: json(strict({incidents: {type: 'array', items: ref('CimaIncidentSummary')}}), 'Incidents'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      post: {
        summary: '[100] Record an incident (a compliance owner or contributor). discoveredAt is a wall-clock time in the entity\'s time zone (2026-12-01T10:00), with no offset, never in the future. Severity and materiality start unknown. Material or potentially material raises the immediate alert',
        parameters: [pathId('id', 'Legal entity id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input(incidentInput, ['title', 'discoveredAt'])}}},
        responses: {201: json(strict({incident: ref('CimaIncident')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}': {
      get: {
        summary: '[100] One incident with its chronology, corrections and notifications',
        parameters: [pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')],
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Incident'), 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
      patch: {
        summary: '[100] Change what is known (a compliance owner or contributor): only the fields sent change. A new classification never moves the clock; the discovery time is corrected through /corrections. A closed incident is a 400',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({...incidentInput, response: text, recovery: text, findings: text})}}},
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Changed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}/chronology': {
      post: {
        summary: '[100] Append a chronology line: what happened when. Never edited',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({occurredAt: text, description: text}, ['occurredAt', 'description'])}}},
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Appended'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}/corrections': {
      post: {
        summary: '[100] Correct the discovery time with a reason: the original stays, the correction is appended with who and why, and the clock runs from the earlier of the two',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({discoveredAt: text, reason: text}, ['discoveredAt', 'reason'])}}},
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Corrected'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}/close': {
      post: {
        summary: '[100] Close the incident (a compliance owner or independent reviewer): a 400 while a recovery check is neither done nor not applicable with a note',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], idempotencyKey],
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Closed'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}/notifications': {
      post: {
        summary: '[100] Draft a notification to CIMA (or a follow-up update) from the record. Nothing is sent: a person approves it, sends it outside App Register and records that',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({kind: {type: 'string', enum: [...NOTIFICATION_KINDS]}})}}},
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Drafted'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/approve': {
      post: {
        summary: '[100] Approve a draft (a compliance owner or independent reviewer, signed in themselves: never an API key or an AI agent). A repeat changes nothing',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], pathId('notificationId', 'Notification id'), idempotencyKey],
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Approved'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/sent': {
      post: {
        summary: '[100] A person (not an API key: 403) records that they sent the approved notification outside App Register: when (no earlier than discovery) and how. A draft, or a closed incident, is a 400',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], pathId('notificationId', 'Notification id'), idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({sentAt: text, method: {type: 'string', enum: [...NOTIFICATION_METHODS]}}, ['sentAt', 'method'])}}},
        responses: {200: json(strict({incident: ref('CimaIncident')}), 'Recorded'), ...entityErrors},
      },
    },
    '/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/export': {
      get: {
        summary: '[100] The notification as plain text, headed with whether it is a draft. An audit event; it never marks the notification sent',
        parameters: [...[pathId('id', 'Legal entity id'), pathId('incidentId', 'Incident id')], pathId('notificationId', 'Notification id')],
        responses: {200: {description: 'Text', content: {'text/plain': {schema: {type: 'string'}}}}, 401: errors[401], 403: entityErrors[403], 404: entityErrors[404], 500: errors[500]},
      },
    },
    '/api/workspaces': {
      get: {
        summary: '[81] Every workspace the signed-in person belongs to, with their role in each. A person signed in themselves only (not an AI agent, not an API key)',
        responses: {200: json(strict({workspaces: {type: 'array', items: ref('MyWorkspace')}}), 'Workspaces'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary:
          `[81] Create a workspace: the signed-in person becomes its Admin, and their next session starts in it. Move this session there with POST /api/workspaces/{id}/switch. Never an AI agent or an API key. [111] At most ${WORKSPACE_CREATE_RATE_LIMIT} an hour per person and per visitor address (429); a refused name or a repeat does not count. Someone in no workspace who starts one (a sign-up) also waits while everyone together made ${WORKSPACE_CREATE_RATE_LIMIT_TOTAL} in the hour`,
        parameters: [idempotencyKey],
        requestBody: {required: true, content: {'application/json': {schema: input({name: {type: 'string', minLength: 1, maxLength: WORKSPACE_NAME_MAX_LENGTH}}, ['name'])}}},
        responses: {
          201: json(strict({workspace: ref('Workspace')}), 'Created'),
          ...errors,
          429: json(ref('Error'), 'Too many workspaces created by this person, from this address, or (for a sign-up) by everyone: try again after Retry-After seconds'),
        },
      },
    },
    '/api/invitations': {
      get: {
        summary: `[111] Every open invitation to the signed-in person, newest first: each workspace's name, the role, the inviter's name and their email's domain (never the address), to join. Only for an email verified by Cognito; none with password sign-in. A person signed in themselves only (not an AI agent, not an API key)`,
        responses: {200: json(strict({invitations: {type: 'array', items: ref('MyInvitation')}}), 'Invitations'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/invitations/{id}/accept': {
      post: {
        summary:
          "[111] Join the workspace of one of the signed-in person's own open invitations, with its role (an audit event); move the session there with POST /api/workspaces/{id}/switch. Only an open, unexpired invitation to their email, verified by Cognito: anyone else's, a used, revoked, expired or unknown one is the same 404, and so is a repeat. 400 with password sign-in. Never an AI agent or an API key",
        parameters: [pathId('id', 'Invitation id')],
        responses: {200: json(strict({workspace: ref('Workspace')}), 'Joined'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/workspaces/{id}/switch': {
      post: {
        summary:
          "[81] Move this session to another of the signed-in person's workspaces; one they are not a member of is a 404. Never an AI agent (it is bound to the workspace it was approved for) or an API key. Safe to repeat",
        parameters: [pathId('id', 'Workspace id')],
        responses: {200: json(strict({workspace: ref('Workspace')}), 'Switched'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/workspace/export': {
      get: {
        summary: '[41] Every record of the workspace as a ZIP of CSV files, one per table (Admin only). Password, key and session token hashes are never included',
        responses: {200: {description: 'ZIP archive', content: {[ZIP_CONTENT_TYPE]: {schema: {type: 'string', format: 'binary'}}}}, 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/retention/apply': {
      post: {
        summary: `[41] Removes alert and digest deliveries created more than ${DELIVERY_RETENTION_YEARS} years ago ([102]: and CIMA calendar reminders as old whose task is closed or already escalated), and the free stack check's expired results and earlier days' rate-limit counts and salts ([91]); nothing else (Admin only). The daily job calls it; safe to repeat`,
        responses: {
          ...dailyJob(
            strict({
              retention: strict({
                before: timestamp,
                alertDeliveries: {type: 'integer'},
                digestDeliveries: {type: 'integer'},
                calendarReminders: {type: 'integer'},
                stackCheck: strict({stackChecks: {type: 'integer'}, stackCheckRateLimits: {type: 'integer'}, stackCheckSalts: {type: 'integer'}}),
              }),
            }),
            'Applied',
          ),
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/people/{id}/remove-personal-data': {
      get: {
        summary:
          '[140] Before a removal is confirmed (Admin only): how many approved CIMA inspection report snapshots hold the person\'s current name, or name their sign-in account (the user with their email, counted only when it is or was a member of this workspace). Those keep the name as the regulator\'s record; drafts are deleted by the removal. A report approved before the person was renamed is not counted. A count, never the names; 0 once their data is removed',
        parameters: [pathId('id', 'Person id')],
        responses: {200: json(strict({approvedReportSnapshots: {type: 'integer', minimum: 0}}), 'What the removal keeps'), 401: errors[401], 403: errors[403], 404: errors[404]},
      },
      post: {
        summary:
          '[41] Replaces the person\'s name and email (Admin only): they then read "Removed person" everywhere, and the audit trail stays as it was, with one more event. Refused while they own or back up an active application. A repeat changes nothing. [140] `approvedReportSnapshots`: how many approved CIMA inspection report snapshots kept their name, as the removal\'s audit event recorded it (null for a removal made before that was counted)',
        parameters: [pathId('id', 'Person id')],
        responses: {
          200: json(strict({person: ref('Person'), approvedReportSnapshots: nullable('integer', {minimum: 0})}), 'Removed'),
          400: errors[400],
          401: errors[401],
          403: errors[403],
          404: errors[404],
          500: errors[500],
        },
      },
    },
    '/api/notice-alerts/{id}/acknowledge': {
      post: {
        summary: 'Mark an alert seen (first time wins; never changes the app)',
        parameters: [pathId('id', 'Alert id'), idempotencyKey],
        responses: {200: json(strict({alert: ref('NoticeAlert')}), 'Acknowledged'), ...errors},
      },
    },
    '/api/api-keys': {
      get: {
        summary: 'List API keys for the workspace (name, prefix, scope, dates, status; never the secret)',
        responses: {
          200: json(strict({apiKeys: {type: 'array', items: ref('ApiKey')}}), 'Keys'),
          401: errors[401],
          403: errors[403],
        },
      },
      post: {
        summary: 'Create a Settings-scoped API key (applications register); the full key is returned once',
        parameters: [idempotencyKey],
        requestBody: body('ApiKeyInput'),
        responses: {201: json(strict({apiKey: ref('ApiKey')}), 'Created'), ...errors},
      },
    },
    '/api/api-keys/{id}/revoke': {
      post: {
        summary: 'Revoke an active API key; later requests with it get 401',
        parameters: [pathId('id', 'API key id'), idempotencyKey],
        responses: {200: json(strict({apiKey: ref('ApiKey')}), 'Revoked'), ...errors},
      },
    },
    '/api/notices': {
      get: {
        summary: 'Notices that concern active apps, most severe first (open ones by default)',
        parameters: [
          {name: 'appId', in: 'query', schema: id},
          {name: 'severity', in: 'query', schema: {type: 'string', enum: [...NOTICE_SEVERITIES]}},
          {name: 'category', in: 'query', schema: {type: 'string', enum: [...NOTICE_CATEGORIES]}},
          {name: 'state', in: 'query', schema: {type: 'string', enum: [...NOTICE_STATES]}},
        ],
        responses: {200: json(strict({notices: {type: 'array', items: ref('Notice')}}), 'Notices'), 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      post: {
        summary: '[36] Enter a licensing or pricing notice by hand for one or more active apps (no source reports these); appends an audit event per app',
        parameters: [idempotencyKey],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: input(
                {
                  category: {type: 'string', enum: [...ENTERED_NOTICE_CATEGORIES]},
                  severity: {type: 'string', enum: [...ENTERED_NOTICE_SEVERITIES]},
                  title: {type: 'string', maxLength: NOTICE_TITLE_MAX_LENGTH},
                  summary: {type: 'string', maxLength: NOTICE_SUMMARY_MAX_LENGTH, description: 'What changed'},
                  effectiveOn: {...nullable('string', {format: 'date'}), description: 'When the change takes effect; stored as dueOn'},
                  sourceUrl: {...nullable('string', {maxLength: ENTERED_NOTICE_URL_MAX_LENGTH}), description: 'Where the person read it: https only'},
                  appIds: {type: 'array', items: id, minItems: 1, maxItems: ENTERED_NOTICE_APPS_MAX},
                },
                ['category', 'severity', 'title', 'summary', 'appIds'],
              ),
            },
          },
        },
        responses: {201: json(strict({notice: ref('Notice')}), 'Entered'), ...errors},
      },
    },
    '/api/notices/{id}/links': {
      post: {
        summary: '[36] Link a licensing or pricing notice a person entered to more active apps; appends an audit event per new app',
        parameters: [pathId('id', 'Notice id'), idempotencyKey],
        requestBody: {
          required: true,
          content: {'application/json': {schema: input({appIds: {type: 'array', items: id, minItems: 1, maxItems: ENTERED_NOTICE_APPS_MAX}}, ['appIds'])}},
        },
        responses: {200: json(strict({notice: ref('Notice')}), 'Linked'), ...errors},
      },
    },
    '/api/notices/{id}': {
      get: {
        summary: 'One notice with its source and the active apps it matches',
        parameters: [pathId('id', 'Notice id')],
        responses: {200: json(strict({notice: ref('Notice')}), 'Notice'), 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500]},
      },
    },
    '/api/notice-matches/{id}/status': {
      post: {
        summary: 'Review, snooze (date and reason), mark handled (evidence) or reopen a notice for one app; appends an audit event',
        parameters: [pathId('id', 'Notice match id (from a notice\'s matches)'), idempotencyKey],
        requestBody: body('StatusChange'),
        responses: {200: json(strict({match: ref('NoticeMatch')}), 'Updated'), ...errors},
      },
    },
    '/api/notice-matches/{id}/assign': {
      post: {
        summary: 'Assign an active person to a notice for one app, or clear it; appends an audit event',
        parameters: [pathId('id', 'Notice match id'), idempotencyKey],
        requestBody: body('Assignment'),
        responses: {200: json(strict({match: ref('NoticeMatch')}), 'Assigned'), ...errors},
      },
    },
    '/api/notice-matches/{id}/undo': {
      post: {
        summary: 'Undo the latest status change or assignment with a new audit event (the original stays)',
        parameters: [pathId('id', 'Notice match id'), idempotencyKey],
        requestBody: {...body('UndoTarget'), required: false},
        responses: {200: json(strict({match: ref('NoticeMatch')}), 'Undone'), ...errors},
      },
    },
    '/api/audit-events': {
      get: {
        summary: 'Append-only history of actions, newest first',
        parameters: [
          {name: 'appId', in: 'query', schema: id},
          {name: 'noticeId', in: 'query', schema: id},
          {name: 'matchId', in: 'query', schema: id},
          {name: 'limit', in: 'query', schema: {type: 'integer', minimum: 1, maximum: AUDIT_PAGE_MAX}},
          {name: 'before', in: 'query', schema: id, description: 'Page back: only events before this event (pass the last id of the previous page)'},
        ],
        responses: {200: json(strict({events: {type: 'array', items: ref('AuditEvent')}}), 'Events'), 400: errors[400], 401: errors[401], 403: errors[403]},
      },
    },
    '/api/onboarding': {
      get: {
        summary: '[38] The first-run checklist (which steps are done, whether it was dismissed) and whether the workspace holds demo data. A key that reads the applications may read it',
        responses: {200: json(strict({onboarding: ref('Onboarding')}), 'Onboarding'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/onboarding/dismiss': {
      post: {
        summary: '[38] Hides the first-run checklist for the workspace. Safe to repeat',
        responses: {200: json(strict({onboarding: ref('Onboarding')}), 'Dismissed'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/demo-data': {
      post: {
        summary: '[38] Loads the fictional demo data (Admin only), [107] with its CIMA legal entities. Only into a workspace with no applications, no people and no legal entities (400 otherwise); a repeat changes nothing',
        responses: {200: json(strict({onboarding: ref('Onboarding')}), 'Loaded'), 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500]},
      },
      delete: {
        summary: '[38] Removes the demo data in one transaction: every application, person, notice and [107] legal entity, with what was added to them since (Admin only). Removes nothing when the workspace holds no demo data',
        responses: {
          200: json(strict({onboarding: ref('Onboarding'), removed: strict({apps: {type: 'integer'}, people: {type: 'integer'}, notices: {type: 'integer'}, legalEntities: {type: 'integer'}})}), 'Removed'),
          401: errors[401],
          403: errors[403],
          500: errors[500],
        },
      },
    },
    '/api/governance/history': {
      get: {
        summary: '[50] What changed across the portfolio over a period, newest first, a page at a time, with the period\'s summary. Names only, never email addresses',
        parameters: [
          {name: 'period', in: 'query', schema: {type: 'string', enum: [...HISTORY_PERIODS]}, description: `Default ${DEFAULT_HISTORY_PERIOD}; whole UTC days ending today`},
          {name: 'from', in: 'query', schema: day, description: 'With period=custom: the first day (included)'},
          {name: 'to', in: 'query', schema: day, description: `With period=custom: the last day (included); at most ${HISTORY_MAX_DAYS} days`},
          {name: 'appId', in: 'query', schema: id},
          {name: 'ownerId', in: 'query', schema: id, description: 'Changes to the applications this person owns now'},
          {name: 'change', in: 'query', schema: {type: 'string', enum: [...HISTORY_CHANGES]}},
          {name: 'before', in: 'query', schema: text, description: 'The nextCursor of the previous page'},
        ],
        responses: {200: json(strict({history: ref('HistoryPage')}), 'One page'), 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/settings/connected-sources': {
      get: {
        summary:
          '[88] Every connected source (code-host tokens not revoked, Azure, Microsoft Entra ID, deploy reports, AI assistants over MCP) with its status, last sync, next run and how many active applications it feeds; failing ones first (Admin only)',
        responses: {200: json(strict({sources: {type: 'array', items: ref('ConnectedSource')}}), 'Sources'), 401: errors[401], 403: errors[403], 500: errors[500]},
      },
    },
    '/api/settings/monitoring-sources': {
      get: {
        summary: 'Monitoring data sources the app uses (npm, OSV, endoflife.date, provider status feeds)',
        responses: {
          200: json(strict({sources: {type: 'array', items: ref('MonitoringSource')}}), 'Sources'),
          401: errors[401],
          403: errors[403],
        },
      },
    },
    '/api/settings/scoring': {
      get: {
        summary: 'The workspace health scoring (v1 default; v2 needs stakeholder approval) and the dry run comparing both for every active app',
        responses: {200: json(ref('ScoringSettings'), 'Scoring'), 401: errors[401], 403: errors[403]},
      },
      patch: {
        summary: 'Switch the workspace scoring (an audit event). v2 needs a note saying who approved it. Choosing the version in use changes nothing, so no Idempotency-Key is needed',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: strict(
                {version: {type: 'string', enum: [...SCORING_VERSIONS]}, note: {type: 'string', maxLength: SCORING_APPROVAL_NOTE_MAX_LENGTH, description: 'Who approved, and when; required for v2'}},
                ['note'],
              ),
            },
          },
        },
        responses: {200: json(ref('ScoringSettings'), 'Scoring'), 400: errors[400], 401: errors[401], 403: errors[403]},
      },
    },
    '/api/settings/notice-summaries': {
      get: {
        summary: '[46] Whether long notices show a generated summary: their first sentences, quoted as they are (extractive, no AI service). Off by default',
        responses: {200: json(strict({isEnabled: {type: 'boolean'}}), 'Notice summaries'), 401: errors[401], 403: errors[403]},
      },
      patch: {
        summary: '[46] Turn generated notice summaries on or off (Admin only; an audit event). Choosing what is set changes nothing, so no Idempotency-Key is needed',
        requestBody: {required: true, content: {'application/json': {schema: strict({isEnabled: {type: 'boolean'}})}}},
        responses: {200: json(strict({isEnabled: {type: 'boolean'}}), 'Notice summaries'), 400: errors[400], 401: errors[401], 403: errors[403]},
      },
    },
    [SCANNER_CHECK_PATH]: {
      get: {
        summary: `[139] Proves a real malware scan (no token needed): streams the EICAR anti-virus test string to ClamAV and answers with the verdict, the signature version and date ClamAV reports, and how long it waited for ClamAV and how long the scan took. Takes no input. At most ${SCANNER_CHECK_RATE_LIMIT} real check every ${SCANNER_CHECK_RATE_WINDOW_MS / MS_PER_SECOND} s for the whole server, and only the call that starts it waits for it: any other call answers at once: a 503 with Retry-After while a check is running, else the last result. Never cached`,
        security: [],
        responses: {
          200: json(ref('ScannerCheck'), 'ClamAV has signatures and detected the EICAR test string'),
          503: json(
            {oneOf: [ref('ScannerCheck'), ref('ScannerCheckRunning')]},
            `The check failed (status names the reason: not detected, no signatures, unreachable, timeout), or a check is running (isRunning; ask again after Retry-After, ${SCANNER_CHECK_RUNNING_RETRY_SECONDS} s)`,
          ),
        },
      },
    },
    [APP_VERSION_PATH]: {
      get: {
        summary: "[149] The running build's version (no token needed; Next already sends it with every page). Takes no input. An open page asks for it when shown or focused and every minute, and asks to be reloaded once it differs. Never cached",
        security: [],
        responses: {200: json(ref('AppVersion'), "The running build's version")},
      },
    },
    '/api/openapi.json': {
      get: {
        summary: 'This document',
        security: [],
        responses: {200: {description: 'OpenAPI 3.1 document'}},
      },
    },
  },
} as const;
