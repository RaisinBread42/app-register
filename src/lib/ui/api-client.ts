import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import type {SharedSummary} from '@/lib/services/share-links';
import {
  API_HEADER,
  API_HOSTING_CATALOG,
  API_MONITORING_DEPENDENCIES_REFRESH,
  API_QUERY,
  API_ROUTES,
  API_SUB_ROUTE,
  APP_STATE,
  AUDIT_ACTION,
  BEARER_PREFIX,
  CURRENT_SESSION,
  ENV,
  ROUTES,
  SESSION_COOKIE,
  HTTP_METHOD,
  HTTP_STATUS,
  PERSON_STATUS,
  JSON_CONTENT_TYPE,
  CIMA_INCIDENT_SUB_ROUTE,
  type EvidenceGap,
  type EvidenceKind,
  type EvidenceState,
  type FindingClosure,
  type FindingGap,
  type FindingSeverity,
  type FindingStatus,
  type AssessmentCycleState,
  type AssessmentDocumentPurpose,
  type AssessmentGap,
  type AssessmentStatus,
  type AttestationResult,
  type BoardActionGap,
  type BoardActionStatus,
  type RetentionMeasure,
  type RetestResult,
  type ScanStatus,
  type CadenceBasis,
  type NoticeRemediationGap,
  type SecurityArea,
  type SecurityResult as SecurityResultKind,
  type SecurityRowAction,
  type SecurityTaskGap,
  type SecurityTaskState,
  type IncidentAffectedKind,
  type IncidentCheck,
  type IncidentCheckStatus,
  type IncidentMateriality,
  type IncidentSeverity,
  type NotificationClock,
  type NotificationKind,
  type NotificationMethod,
  type NotificationStatus,
  type AdvisorySeverity,
  type ApiKeyScope,
  type ApiKeyStatus,
  type AppCriticality,
  type AppEnvironment,
  type AppKind,
  type AssetGap,
  type AssetLifecycle,
  type DataClassification,
  type OrphanReason,
  ASSET_IMPORT_ACCEPT_SEPARATOR,
  type AuditAction,
  type ContractDecision,
  type DeliveryStatus,
  type EmailProvider,
  type MatchConfidence,
  type MatchStatus,
  type RepositoryFix,
  type NoticeCategory,
  type HistoryChange,
  type IconFailure,
  type ImportRowAction,
  type Plan,
  type OnDuplicate,
  type OnboardingStep,
  type SourceProvider,
  type CheckNoticesStatus,
  type CheckReadStatus,
  type GithubDeployRead,
  type StoredVersionsOrigin,
  type AzureResourceKind,
  type DiscoverySource,
  type CandidateLeftOutReason,
  type RelationshipTarget,
  type RelationshipVerification,
  type AccessSource,
  type HandOverItem,
  type HistoryPeriod,
  type NoticeOrigin,
  type ScoringVersion,
  type EnteredNoticeCategory,
  type NoticeSeverity,
  type NoticeSource,
  type AppSort,
  type DependencyCheckError,
  type DependencySource,
  type EndOfSupportSource,
  type HealthDimension,
  type HealthStatus,
  type IncidentImpact,
  type IncidentScope,
  type MonitoringSourceStatus,
  type ConnectedSourceKind,
  type SourceSyncStatus,
  type NoticeAlertStatus,
  type PersonStatus,
  type MemberRole,
  type AgentDecision,
  type AgentPickupStatus,
  type ApiKeyPurpose,
  type ChangeKind,
  type ProposalDecision,
  type ProposalKind,
  type ProposalStatus,
  type SyncSource,
  type StackCheckFinding,
  type EntityRiskProfile,
  type EntityRole,
  type Applicability,
  type ControlCadence,
  type ControlCoverage,
  type ControlStatus,
  type ObligationType,
  type PackChange,
  type PackKey,
  type PackStatus,
  type SourceClassification,
  type LicenceType,
  type RegulatedStatus,
  type ArrangementCriticality,
  type ContinuityGap,
  type DisposalMethod,
  type ExerciseResult,
  type ExitTaskKind,
  type ExitTaskStatus,
  type ArrangementGap,
  type ArrangementStatus,
  type DueDiligenceStatus,
  type Materiality,
  type ProviderSuggestionSource,
  type DueDiligenceArea,
  type DueDiligenceResult,
  type ExceptionStatus,
  type RiskGap,
  type RiskTreatment,
  type AgreementGap,
  type ClauseGap,
  type ClauseSource,
  type ClauseStatus,
  type ContractClause,
  type ObligationStatus,
  type RenewalType,
  type CadenceClause,
  type CalendarKind,
  type CalendarRecurrence,
  type CalendarRecipient,
  type CalendarReminderKind,
  type CalendarSource,
  type CalendarState,
} from '@/lib/constants';
import {REPORT_DOWNLOAD_PARAM, type CimaReportKind, type ReportFormat, type ReportStatus} from '@/lib/constants';
import type {GovernanceReport} from '@/lib/ui/governance-report';

/**
 * The one way the UI talks to the JSON API: server side only, over HTTP, with the
 * signed-in user's session token as the bearer ([37]). Never import this from a client
 * component. Types mirror the schemas in `src/lib/api/openapi.ts`.
 */

// Response shapes (OpenAPI components/schemas).

export type PersonRef = {id: string; name: string};

/** The action an Undo is for (a status change or an assignment) and the value it set. */
export type UndoTarget = {action: typeof AUDIT_ACTION.noticeStatusChanged | typeof AUDIT_ACTION.noticeAssigned; toValue: string | null};

type AppFields = {
  name: string;
  kind: AppKind;
  category: string | null;
  vendor: string | null;
  description: string | null;
  renewalDate: string | null;
  noticeDeadline: string | null;
  billingCycle: string | null;
  costCents: number | null;
  runtimeLocation: string | null;
  dataAndKeys: string | null;
  whatBreaksIfStopped: string | null;
  criticality: AppCriticality | null;
  repositoryUrl: string | null;
  /** [80] The application's own website; its icon is fetched from there. */
  websiteUrl: string | null;
};

export type Deduction = {dimension: HealthDimension; label: string; detail: string; points: number};
export type DimensionHealth = {status: HealthStatus; deductions: Deduction[]};
/** `score` is null when nothing is recorded or nothing has been checked yet; a dimension is null until it is monitored. */
export type Health = {
  score: number | null;
  status: HealthStatus;
  dimensions: Record<HealthDimension, DimensionHealth | null>;
  /** When the oldest reading still shown was taken, if a later check of its source failed (status `stale`). */
  staleSince: string | null;
  /** A check of some source failed on its latest attempt. */
  hasFailedCheck: boolean;
  /** [32] The scoring behind the score, and how many monitorable items have a reading. */
  scoringVersion: ScoringVersion;
  coverage: {checked: number; total: number};
};

/** [33][45] One stored score of an app, with the deductions behind it and why it changed from the one before. */
export type ScoreSnapshot = {
  id: string;
  score: number | null;
  status: HealthStatus;
  coverage: {checked: number; total: number};
  scoringVersion: ScoringVersion;
  computedAt: string;
  deductions: Deduction[];
  reason: string;
};

/** [35] Who gets deadline alerts, whether they are sent, and the latest deliveries (names, never addresses). */
export type NotificationSettings = {toOwner: boolean; toBackup: boolean; extraRecipientIds: string[]; isSendingEnabled: boolean; dryRunAt: string | null};
export type AlertDelivery = {
  id: string;
  appId: string;
  appName: string;
  recipient: string;
  deadline: string;
  offsetDays: number;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  sentAt: string | null;
  /** Which email backend took it: `sink` means recorded only, never delivered. */
  provider: EmailProvider | null;
  createdAt: string;
};
export type PlannedEmail = {appId: string; appName: string; deadline: string; offsetDays: number; dueOn: string; recipients: string[]};
export type NotificationsView = {settings: NotificationSettings; deliveries: AlertDelivery[]; emailProvider: EmailProvider};

/** [40] The weekly digest: who gets it, whether it is sent, its week's time zone, and the latest digests (names only). */
export type DigestSettings = {isSendingEnabled: boolean; isSentWhenEmpty: boolean; timeZone: string; recipientIds: string[]};
export type DigestDelivery = {id: string; recipient: string; weekStart: string; status: DeliveryStatus; itemCount: number; attempts: number; lastError: string | null; sentAt: string | null; provider: EmailProvider | null};
export type DigestView = {settings: DigestSettings; deliveries: DigestDelivery[]};
export type DigestDryRun = {week: {start: string; end: string}; plan: {personId: string; name: string; itemCount: number; willSend: boolean; note: string}[]};

/** [32] The workspace's scoring, and every active app scored both ways (the dry run). */
export type ScoringSettings = {
  version: ScoringVersion;
  comparison: {
    appId: string;
    name: string;
    v1: {score: number | null; status: HealthStatus};
    v2: {score: number | null; status: HealthStatus; coverage: Health['coverage']};
  }[];
};

/** [34] A contract's fields as a person enters them. */
export type ContractFields = {renewalDate: string | null; isAutoRenew: boolean; noticePeriodDays: number | null; timeZone: string};
export type ContractInput = ContractFields & {deadlineOverride: string | null};
export type ContractDecisionView = {id: string; deadline: string; decision: ContractDecision; note: string; decidedBy: string; decidedAt: string};
export type ContractSummary = ContractFields & {
  cancellationDeadline: string | null;
  isDeadlineManual: boolean;
  /** The deadline's day is over in the contract's time zone. */
  isDeadlinePassed: boolean;
  /** Passed in the contract's time zone with no decision recorded for it. */
  isOverdue: boolean;
  decision: ContractDecisionView | null;
};
export type ContractVersion = ContractInput & {id: string; cancellationDeadline: string | null; createdBy: string; createdAt: string};

export type App = AppFields & {
  id: string;
  owner: PersonRef;
  backupOwner: PersonRef | null;
  environments: AppEnvironment[];
  health: Health;
  contract: ContractSummary | null;
  /** [80] A fetched icon is stored; `iconFetchedAt` versions its URL; `iconFailure` says why the last fetch stored none. */
  hasIcon: boolean;
  iconFetchedAt: string | null;
  iconFailure: IconFailure | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NoticeAlert = {
  id: string;
  appId: string;
  appName: string;
  noticeDeadline: string;
  offsetDays: number;
  dueOn: string;
  status: NoticeAlertStatus;
  sentAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedById: string | null;
  createdAt: string;
  updatedAt: string;
};

type DependencyFields = {
  name: string;
  currentVersion: string;
  latestVersion: string | null;
  vulnerabilities: string[];
  recommendedAction: string | null;
};

/** [129] A person's record that the advisory does not affect one version of the package; `isApplying` false once the version changed. */
export type NotAffected = {id: string; advisoryId: string; packageName: string; version: string; reason: string; decidedBy: string; decidedByUserId: string | null; decidedAt: string; isApplying: boolean};

/** [157] `fixedVersion`: the first version OSV lists as fixing it above the one in use; null when it lists none. */
export type Advisory = {id: string; aliases: string[]; severity: AdvisorySeverity; summary: string; url: string; fixedVersion?: string | null; notAffected?: NotAffected | null};

export type Dependency = DependencyFields & {
  id: string;
  appId: string;
  source: DependencySource;
  isDev: boolean;
  /** [157] The host its lockfile downloaded it from when not the npm registry; null for the registry or not known. */
  sourceHost?: string | null;
  advisories: Advisory[];
  /** [129] The version in use is newer than the registry's latest: that latest is no upgrade target. */
  isNewerThanLatest?: boolean;
  checkedAt: string | null;
  checkError: DependencyCheckError | null;
  status: HealthStatus;
  createdAt: string;
  updatedAt: string;
};

export type DependencyImport = {added: number; updated: number; unchanged: number; removed: number};
export type DependencyRefresh = {checked: number; notFound: number; unavailable: number; invalidVersion: number; advisories: number};

/** [131] A notice as Check now names it. */
export type CheckNowNotice = {noticeId: string; title: string; externalId: string | null; severity: NoticeSeverity};
export type CheckNowChange = {kind: ChangeKind; name: string; from: string | null; to: string | null};

/** [131] What Check now read, changed, resolved and left open: the answer to that one request. */
export type DependencyCheck = {
  refresh: DependencyRefresh;
  read: {
    status: CheckReadStatus;
    provider: SourceProvider | null;
    repository: string | null;
    branch: string | null;
    file: string | null;
    error: string | null;
    lastGoodReadAt: string | null;
  };
  notChecked: number;
  indirectNotKnown: number;
  notices: CheckNoticesStatus;
  changes: CheckNowChange[];
  notApplied: CheckNowChange[];
  productionDeploy: {buildId: string; receivedAt: string} | null;
  githubDeploy: {status: GithubDeployRead; deployedAt: string | null; commit: string | null} | null;
  resolved: (CheckNowNotice & {component: string})[];
  /** [157] `sourceHost`: where the package was downloaded from when not the npm registry. */
  stillOpen: {name: string; currentVersion: string; isIndirect: boolean; sourceHost?: string | null; notices: CheckNowNotice[]}[];
  storedVersions: {origin: StoredVersionsOrigin; packages: number; at: string | null}[];
};

type HostingFields = {
  provider: string;
  service: string;
  region: string | null;
  version: string | null;
  runtime: string | null;
  runtimeVersion: string | null;
  endOfSupportOn: string | null;
};

export type HostingIncident = {
  title: string;
  impact: IncidentImpact;
  scope: IncidentScope;
  /** A page on the provider's own status site, or null when the feed gave none. */
  url: string | null;
  startedAt: string | null;
};

/** What the hosting check stores on a row. */
type HostingCheckFields = {
  endOfSupportSource: EndOfSupportSource | null;
  /** The version matched several releases; the date is the earliest among them. */
  isVersionInexact: boolean;
  incidents: HostingIncident[];
  healthCheckedAt: string | null;
  healthError: string | null;
  /** The last check every source answered; the reading shown is from then. */
  lastGoodCheckAt: string | null;
  isMonitored: boolean;
  status: HealthStatus;
};

export type Hosting = HostingFields & HostingCheckFields & {id: string; appId: string; createdAt: string; updatedAt: string};

export type HostingCatalogService = {name: string; hasVersion: boolean; hasRuntime: boolean; isEndOfSupportTracked: boolean};
export type HostingCatalog = {
  providers: {name: string; isStatusMonitored: boolean; services: HostingCatalogService[]}[];
  runtimes: {name: string}[];
};

/** [130] An advisory on an indirect package, with the version that fixes it (null: OSV lists none), and (AC8) its Not affected record in force. */
export type IndirectAdvisory = Advisory & {fixedVersion: string | null};

/** [130] A package the lockfile installs besides the direct dependencies, with the direct ones that bring it in. */
export type IndirectPackage = {
  id: string;
  name: string;
  version: string;
  via: string[];
  viaCount: number;
  /** [157] The host its lockfile downloaded it from when not the npm registry; null for the registry or not known. */
  sourceHost?: string | null;
  advisories: IndirectAdvisory[];
  checkedAt: string | null;
  checkError: DependencyCheckError | null;
  isAtRisk: boolean;
};

/**
 * [130] When a lockfile last gave the indirect packages (null: never), how many, how many at risk, how many OSV has not
 * answered for yet or failed to answer for on its latest attempt, and those with an advisory.
 */
export type IndirectSummary = {readAt: string | null; count: number; atRisk: number; notChecked: number; failed: number; withAdvisories: IndirectPackage[]};

/** [132] The package file the dependencies were last read from, when, and what that read left aside. */
export type PackageFile = {file: string; readAt: string; otherLockfiles: string[]; unreadImporters: string[]};

export type AppDetail = App & {
  alerts: NoticeAlert[];
  dependencies: Dependency[];
  indirectPackages: IndirectSummary;
  packageFile: PackageFile | null;
  hosting: Hosting[];
  contractHistory: ContractVersion[];
  contractDecisions: ContractDecisionView[];
};

export type Person = {
  id: string;
  name: string;
  email: string;
  status: PersonStatus;
  leftOn: string | null;
  createdAt: string;
  updatedAt: string;
};

// Request shapes (AppInput, PersonPatch, …).

export type AppInput = Omit<AppFields, 'kind' | 'criticality'> & {
  kind: string;
  criticality: string | null;
  ownerId: string;
  backupOwnerId: string | null;
  environments: string[];
};
export type DependencyInput = DependencyFields;
/** `endOfSupportOn` left out keeps the date as it is; null hands a date set by hand back to the hosting check. */
export type HostingInput = Omit<HostingFields, 'endOfSupportOn'> & {endOfSupportOn?: string | null};
export type PersonInput = {name: string; email: string};
export type PersonPatch = Partial<PersonInput> & {status?: PersonStatus; leftOn?: string | null};

export type AppListFilter = {kind?: string; sort?: AppSort; noticeDeadlineWithinDays?: number};
export type AlertListFilter = {status?: string; appId?: string};

export type ApiKey = {
  id: string;
  name: string;
  keyPrefix: string;
  scopeLabel: string;
  scopes: ApiKeyScope[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  status: ApiKeyStatus;
  revokedAt: string | null;
  /** Only on create; null on an Idempotency-Key replay. */
  key?: string | null;
  /** [85] The one application a deploy key reports for. */
  appId: string | null;
};

export type ApiKeyInput = {name: string; expiresOn?: string | null; purpose?: ApiKeyPurpose; appId?: string};
/** [85] New this week, as `GET /api/changes` answers it. */
export type Proposal = {
  id: string;
  /** [87] Null for a new SaaS app not accepted yet. */
  app: AppRef | null;
  source: SyncSource;
  sourceLabel: string;
  kind: ProposalKind;
  subjectName: string;
  subjectDetail: string | null;
  evidence: string;
  buildId: string | null;
  status: ProposalStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  proposedAt: string;
};
export type ChangeFact = {
  id: string;
  app: AppRef;
  source: SyncSource;
  sourceLabel: string;
  kind: ChangeKind;
  subject: string;
  fromValue: string | null;
  toValue: string | null;
  buildId: string | null;
  environment: string | null;
  occurredAt: string;
};
export type ResolvedChange = ChangeFact & {notice: {id: string; title: string; severity: NoticeSeverity; externalId: string | null; sourceName: string}};
export type Changes = {since: string; proposals: Proposal[]; facts: ChangeFact[]; factCount: number; resolved: ResolvedChange[]; lastChangeAt: string | null};
/** [128] One fact a deploy recorded: a package added, removed or moved, or a notice it resolved (with that notice). */
export type DeployFact = {id: string; kind: ChangeKind; subject: string; fromValue: string | null; toValue: string | null; notice: ResolvedChange['notice'] | null};
/** [128] A package another environment ran differently from production: null where one of them has none. */
export type DeployDifference = {id: string; name: string; version: string | null; productionVersion: string | null};
/**
 * [128] A deploy report with what it changed: `changes` counts every fact, `facts` lists the first ones. Another
 * environment's report changes nothing: its `changes` are zero, and `differencesFromProduction` says what it ran instead.
 */
export type DeployReport = {
  id: string;
  appId: string;
  buildId: string;
  environment: string;
  component: string;
  commit: string;
  /** [150] The branch the build came from; null when the report named none. */
  branch: string | null;
  packageCount: number;
  receivedAt: string;
  changes: {added: number; removed: number; changed: number; noticesResolved: number};
  facts: DeployFact[];
  differencesFromProduction: {count: number; packages: DeployDifference[]};
};
export type LastDeployed = {environment: string; receivedAt: string};
/** [128] When each environment was last deployed, production first, and how many environments that leaves out. */
export type LastDeployedSummary = {lastDeployed: LastDeployed[]; moreEnvironments: number};
/** [128] One page of an app's deploy reports, newest first. */
export type DeployHistory = {reports: DeployReport[]; nextCursor: string | null};

/** [59] An AI agent's request to connect, as the approval page shows it. */
export type AgentRequest = {userCode: string; agentName: string; status: AgentPickupStatus; expiresAt: string; isAnsweredByYou: boolean; workspaceName: string | null};
/** [59] An AI agent's running session, and whose account it acts for. */
export type AgentSession = {id: string; agentName: string; userId: string; userName: string; startedAt: string; expiresAt: string};

export type MonitoringSource = {
  id: string;
  name: string;
  monitors: string;
  status: MonitoringSourceStatus;
  lastRefreshedAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  appNames: string[];
  url: string;
};

/** [88] A connected source on Settings › Sources and syncing, as `GET /api/settings/connected-sources` answers it. */
export type ConnectedSource = {
  id: string;
  kind: ConnectedSourceKind;
  scope: string | null;
  status: SourceSyncStatus;
  lastSyncAt: string | null;
  lastFailedAt: string | null;
  error: string | null;
  nextRunAt: string | null;
  appsFed: number | null;
  appsNotUpdated: number;
  connectedNow: number | null;
  repositories: number | null;
  repositoriesNotRead: number | null;
  isRevoked: boolean;
  /** [143] A token's code host: active applications whose Code link there no connected token reads, and those with code but no Code link. */
  codeLinksNotRead: AppsNamed | null;
  codeLinksMissing: AppsNamed | null;
};

/** [143] How many active applications, and the first few of their names. */
export type AppsNamed = {total: number; names: string[]};

export type NoticeMatch = {
  id: string;
  app: PersonRef;
  component: string;
  version: string | null;
  region: string | null;
  matchReason: string;
  confidence: MatchConfidence;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  status: MatchStatus;
  statusNote: string | null;
  snoozedUntil: string | null;
  statusChangedAt: string | null;
  assignee: PersonRef | null;
  /** [150] An OSV advisory's: where the affected version runs and what the repository has of it; null for other notices. */
  whereItRuns: WhereItRuns | null;
};

/** [150] The latest production deploy (while deploys say what runs) and the repository's last read, as the API gives them. */
export type WhereItRuns = {
  deploy: {environment: string; branch: string | null; commit: string; deployedAt: string} | null;
  repository: {branch: string | null; readAt: string; versions: string[]; fix: RepositoryFix} | null;
  /** [157] The host the affected version was downloaded from when not the npm registry. */
  sourceHost?: string | null;
};

export type Notice = {
  id: string;
  category: NoticeCategory;
  severity: NoticeSeverity;
  title: string;
  summary: string;
  source: NoticeSource;
  sourceName: string;
  sourceUrl: string | null;
  externalId: string | null;
  origin: NoticeOrigin;
  publishedAt: string | null;
  dueOn: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedUpstreamAt: string | null;
  matches: NoticeMatch[];
  /** [46] Generated, extractive: the first sentences of `summary`, quoted as they are; null when summaries are off or the text is short. */
  generatedSummary: string | null;
};

export type NoticeQuery = {appId?: string; severity?: string; category?: string; state?: string};
/** [36] A licensing or pricing notice a person enters, for one or more apps. */
export type EnteredNoticeInput = {
  category: EnteredNoticeCategory;
  severity: NoticeSeverity;
  title: string;
  summary: string;
  effectiveOn: string | null;
  sourceUrl: string | null;
  appIds: string[];
};
export type StatusChangeInput = {status: string; note?: string | null; snoozedUntil?: string | null};

/** [38] The first-run checklist and whether the workspace holds demo data. */
export type Onboarding = {steps: {step: OnboardingStep; isDone: boolean}[]; isDismissed: boolean; demoLoadedAt: string | null};

/** [42] A code-host token as Settings shows it (never the token), and a linked repository with what was last read of it. */
/** [87] The Microsoft Entra ID connection, as `GET /api/settings/entra` answers it (never the secret). */
export type EntraConnection = {
  id: string;
  tenantId: string;
  clientId: string;
  hint: string;
  isConnected: boolean;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  signInsCountedAt: string | null;
  signInsError: string | null;
  /** Set while no read has worked with the current credentials (always answered; optional for older answers). */
  credentialsChangedAt?: string | null;
  apps: number;
  appsInRegister: number;
  createdAt: string;
  updatedAt: string;
};
export type EntraSync = {isOk: boolean; apps: number | null; proposed: number; facts: number; isCounted: boolean; error: string | null};
/** [86] The workspace's Azure connection and what its reads found; never the secret. */
export type AzureConnection = {
  tenantId: string;
  clientId: string;
  hint: string;
  connectedAt: string;
  updatedAt: string;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  subscriptionCount: number | null;
  skippedCount: number | null;
  resourceCount: number;
  linkedCount: number;
  unlinked: {id: string; name: string; kind: AzureResourceKind; place: string; subscriptionName: string | null}[];
};
export type SourceCredential = {
  id: string;
  provider: SourceProvider;
  label: string;
  hint: string;
  isRevoked: boolean;
  repositories: number;
  /** [84] Where "Find my applications" looks; null: a token for linking only. */
  organization: string | null;
  project: string | null;
  createdAt: string;
  updatedAt: string;
};
/** [84] "Where are your apps?", as `GET /api/discovery` answers it. */
export type DiscoverySourceView = {source: DiscoverySource; connections: {name: string | null; found: number | null; isCapped: boolean; total: number | null}[]};
/** [84] An app an add created from a found repository that is not linked to it. */
export type AddedWithoutRepository = {appId: string; app: string; repository: string};
export type Candidate = {
  id: string;
  name: string;
  kind: AppKind;
  source: SyncSource;
  sourceLabel: string;
  location: string | null;
  description: string | null;
  leftOutReason: CandidateLeftOutReason | null;
  guessedOwner: {id: string; name: string} | null;
  packageCount: number | null;
  detail: string | null;
  readError: string | null;
  resources: {name: string; kind: string; environment: string | null}[];
  /** [84] The application of its name already in the register: "Link to ‹App›" (unless it holds another repository). */
  registerApp: {id: string; name: string} | null;
  foundAt: string;
};
export type Discovery = {sources: DiscoverySourceView[]; candidates: Candidate[]};
export type DiscoveryOutcome = {source: SyncSource; name: string | null; isOk: boolean; found: number; proposed: number; isCapped: boolean; total: number | null; error: string | null};
/** [42] An application's linked repository and what was last read of it (never the token). */
export type Repository = {appId: string; provider: SourceProvider; owner: string; project: string | null; name: string; credentialId: string; defaultBranch: string | null; lastPushAt: string | null; isArchived: boolean | null; manifestFile: string | null; syncedAt: string | null; syncError: string | null};

/** [44] A verified relationship, and both directions for one app. */
export type Relationship = {
  id: string;
  appId: string;
  appName: string;
  /** The app that depends is archived. */
  isAppArchived: boolean;
  targetKind: RelationshipTarget;
  targetAppId: string | null;
  targetName: string;
  isTargetArchived: boolean;
  description: string | null;
  verification: RelationshipVerification;
  verifiedBy: string;
  createdAt: string;
};
export type RelationshipsOfApp = {dependsOn: Relationship[]; usedBy: Relationship[]};
export type RelationshipInput = {targetKind: RelationshipTarget; targetAppId?: string; targetName?: string; description?: string; verification: RelationshipVerification};

/** [79] Someone's access to an application (OpenAPI `Access`): active while `removedAt` is null. */
export type Access = {
  id: string;
  appId: string;
  appName: string;
  isAppArchived: boolean;
  personId: string;
  personName: string;
  personStatus: PersonStatus;
  note: string | null;
  source: AccessSource;
  addedAt: string;
  addedBy: string;
  removedAt: string | null;
  removedBy: string | null;
  removalReason: string | null;
};
/** [79] Someone in People by id, or by email and name (added to People when new). */
export type AccessInput = {personId?: string; email?: string; name?: string; note?: string};
export type AppRef = {id: string; name: string};
/** [79] What a person owns, backs up and has access to, their open notices, and the leaver checklist's progress. */
export type Footprint = {
  person: {id: string; name: string; status: PersonStatus; leftOn: string | null};
  owns: AppRef[];
  backs: AppRef[];
  access: Access[];
  notices: {matchId: string; noticeId: string; title: string; appId: string; appName: string}[];
  /** [97] Open CIMA arrangements they own, on entities the caller may read. */
  arrangements: {id: string; entityId: string; providerId: string; providerName: string; service: string}[];
  /** [99] CIMA risks they own, on entities the caller may read. */
  risks: {id: string; entityId: string; title: string}[];
  /** [98] CIMA contract agreements and open obligations they own, on entities the caller may read. */
  agreements: {id: string; entityId: string; title: string; providerName: string}[];
  obligations: {id: string; entityId: string; agreementId: string; description: string; dueOn: string}[];
  progress: {done: number; total: number};
};
/** [79] Hand over the items named, or everything when `items` is left out. */
export type HandOverInput = {toPersonId: string; items?: {kind: HandOverItem; id: string}[]};
/** [79] Someone who left with something still to hand over or remove (OpenAPI `Leaver`). */
export type Leaver = {id: string; name: string; leftOn: string; owns: number; backs: number; activeAccess: number; openNotices: number; arrangements: number; risks: number; agreements: number; obligations: number};

export type AuditEvent = {
  id: string;
  occurredAt: string;
  actor: string;
  action: AuditAction;
  subjectKind: string;
  subjectId: string;
  appId: string | null;
  appName: string | null;
  noticeId: string | null;
  noticeTitle: string | null;
  noticeSource: string | null;
  fromValue: string | null;
  toValue: string | null;
  snoozedUntil: string | null;
  note: string | null;
  fromName: string | null;
  toName: string | null;
  /** [160] A Not affected mark's reason; null for every other event. */
  reason?: string | null;
};

/** [39] What a CSV import would do (OpenAPI `ImportPlan`). */
export type ImportPlan = {
  /** factChanges: [96] asset import only, the CIMA columns whose recorded fact the row changes. */
  rows: {line: number; name: string; action: ImportRowAction; appId: string | null; errors: string[]; factChanges?: string[]}[];
  counts: Record<ImportRowAction, number>;
  newPeople: string[];
  planHash: string;
  /** [83] How many more active applications the plan has room for; null when it has no limit. */
  appsRoom: number | null;
};
/** [83] The workspace's plan and how much of each limit it uses (OpenAPI `PlanUsage`); a null limit is none. */
export type PlanUsage = {plan: Plan; apps: {used: number; limit: number | null}; sources: {used: number; limit: number | null}};
/** [39] What a committed import did: `added` created, `updated`, `unchanged` skipped rows. */
export type AppImportCounts = {added: number; updated: number; unchanged: number; removed: number};

/** [50] One change in Governance › History (OpenAPI `HistoryEntry`): what kind, and the audit event. */
export type HistoryEntry = {change: HistoryChange; event: AuditEvent};

/** [50] One page of history with the period's summary (OpenAPI `HistoryPage`). */
export type HistoryPage = {
  range: {period: HistoryPeriod; from: string; to: string};
  summary: {handled: number; newCritical: number; medianSecondsToHandle: number | null};
  total: number;
  entries: HistoryEntry[];
  nextCursor: string | null;
};

/** [50] The history filters as the API takes them; empty ones are left out. */
export type HistoryApiQuery = {period?: string; from?: string; to?: string; appId?: string; ownerId?: string; change?: string; before?: string};

/**
 * A non-2xx answer from the API; `message` is the API's `{ error }` text. [82] `code`: a refused Cognito sign-in's;
 * [111] `reference`: for someone it signed in who is in no workspace yet, what the sign-in page lists their invitations
 * with.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string | null = null,
    readonly reference: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** [37] `token` is an API key or a session token, or a function that reads the signed-in user's token per request. */
export type ApiClientConfig = {
  baseUrl: string;
  apiKey: string | (() => Promise<string>);
  fetch?: Fetch;
  /** [37] Called on a 401 before the error is thrown: the UI sends the browser to sign in. */
  onUnauthorized?: () => Promise<void>;
};

/** [37] Who is signed in, and a fresh sign-in's token (kept in an httpOnly cookie by the UI). */
export type SignedInUser = {id: string; name: string; email: string; role: MemberRole};
export type CurrentSession = {user: SignedInUser | null; workspace: {id: string; name: string}};
/** [91] One finding of the free stack check, and a result as the API answers it. */
export type StackFinding = {
  kind: StackCheckFinding;
  subject: string;
  version: string;
  label: string | null;
  severity: AdvisorySeverity | null;
  advisoryId: string | null;
  summary: string | null;
  endOfSupportOn: string | null;
  latestVersion: string | null;
  sourceUrl: string;
};
export type StackCheckPackage = {name: string; version: string; isDev: boolean; isOnNpm: boolean; isVersionChecked: boolean; hasLowAdvisories: boolean};
export type StackCheck = {
  projectName: string | null;
  nodeVersion: string | null;
  checkedAt: string;
  expiresAt: string;
  packages: StackCheckPackage[];
  findings: StackFinding[];
};

export type SessionStart = {token: string; expiresAt: string; user: SignedInUser; workspace: {id: string; name: string}};
/** [82] After a Cognito sign-in: the session, in the person's starting workspace. */
export type CognitoSessionStart = {token: string; expiresAt: string; workspace: {id: string; name: string}};
/** [111] What the callback sends: the code, its verifier and nonce, and what the person chose (join or start). */
export type CognitoSignInRequest = {code: string; codeVerifier: string; nonce: string; invitationId?: string; workspaceName?: string};
export type WorkspaceUser = {id: string; name: string; email: string; role: MemberRole; createdAt: string};
export type NewUserInput = {name: string; email: string; password: string; role: MemberRole};
/** [81] A workspace, one the signed-in person belongs to (with their role there), and an invitation to join one. */
export type Workspace = {id: string; name: string};
export type MyWorkspace = Workspace & {role: MemberRole};
export type Invitation = {id: string; email: string; role: MemberRole; invitedBy: string | null; createdAt: string; expiresAt: string; acceptedAt: string | null; revokedAt: string | null};
export type InviteInput = {email: string; role: MemberRole};
/**
 * [111] One of the person's own open invitations: which workspace, as what, and who invited them: a name and their
 * email's domain, both null when an API key did.
 */
export type MyInvitation = {id: string; workspaceName: string; role: MemberRole; invitedBy: string | null; inviterDomain: string | null};
/** [111] Someone Cognito signed in who is in no workspace yet: their email and every open invitation, for the sign-in page. */
export type WaitingForWorkspace = {email: string; invitations: MyInvitation[]};
/** [93] A CIMA legal entity, as `LegalEntity` in the OpenAPI spec. A null value is a gap nobody has recorded yet. */
export type LegalEntity = {
  id: string;
  legalName: string;
  licenceType: LicenceType;
  regulatedStatus: RegulatedStatus | null;
  timeZone: string;
  riskProfile: EntityRiskProfile | null;
  governingBody: string | null;
  reportingContacts: PersonRef[];
  complianceOwners: PersonRef[];
  myRole: EntityRole | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
/** [93] What a form sends for a legal entity's profile; a new one may also name its compliance owner. */
export type LegalEntityInput = {
  legalName: string;
  licenceType: LicenceType;
  regulatedStatus: RegulatedStatus | null;
  timeZone: string;
  riskProfile: EntityRiskProfile | null;
  governingBody: string | null;
  reportingContactIds: string[];
  complianceOwnerUserId?: string | null;
};
/** [94] One version of a control pack loaded for a legal entity, as `ControlPack` in the OpenAPI spec. */
export type ControlPack = {
  id: string;
  packKey: PackKey;
  version: number;
  title: string;
  isPreview: boolean;
  status: PackStatus;
  controlCount: number;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  publishedByName: string | null;
  publishedAt: string | null;
  supersededAt: string | null;
  changeSummary: string | null;
  /** [105] With its migration: the decision once published (null: still to decide) and whether an approval was cleared. */
  changes: {controlRef: string; change: PackChange; applicability: Applicability | null; isApprovalCleared: boolean}[];
  createdAt: string;
};

/** [94] One control of an entity with its source clause, mapping, applicability and status, as `EntityControl` in the OpenAPI spec. */
export type EntityControl = {
  id: string;
  packId: string;
  packVersion: number;
  isPreview: boolean;
  controlRef: string;
  sourceId: string;
  docTitle: string;
  docVersion: string;
  sourceUrl: string;
  retrievedOn: string | null;
  effectiveDate: string | null;
  clauseRef: string;
  clauseHeading: string;
  clauseText: string;
  classification: SourceClassification;
  obligationType: ObligationType;
  featureId: string;
  cadence: ControlCadence;
  cadenceBasis: string;
  requiredEvidence: string;
  coverage: ControlCoverage;
  applicability: Applicability;
  rationale: string | null;
  isRationaleApproved: boolean;
  decidedByUserId: string | null;
  decidedByName: string | null;
  approvedByName: string | null;
  owner: PersonRef | null;
  evidence: EvidenceState;
  status: ControlStatus;
  /** [95] The evidence linked to this control (its current version) and the open findings about it. */
  linkedEvidence: {id: string; title: string; version: number; expiresOn: string; state: EvidenceState; isReviewed: boolean}[];
  openFindings: {id: string; title: string}[];
};

/** [94] The readiness of an entity's active, in-force controls: percent is null (N/A) with none applicable. */
export type ControlReadiness = {applicable: number; verified: number; pendingApplicability: number; byStatus: Record<ControlStatus, number>; percent: number | null; isFullyReady: boolean};

/** [94] Everything the Controls tab shows. */
export type EntityControls = {
  packs: ControlPack[];
  controls: EntityControl[];
  readiness: ControlReadiness;
  available: {key: PackKey; title: string; version: number; isPreview: boolean; isExcluded: boolean; exclusionNote: string; loadedVersion: number | null}[];
};

/** [94] What a form sends about one control; a field left out keeps its value. */
export type EntityControlInput = {applicability?: Applicability; rationale?: string; ownerUserId?: string | null};

export type EntityRoleGrant = {id: string; user: PersonRef; role: EntityRole; createdAt: string; removedAt: string | null};
/** [97] What a form sends for an outsourcing arrangement; a null value is unknown, a gap. */
export type ArrangementInput = {
  service: string;
  isNonIt: boolean;
  hasCyberExposure: boolean | null;
  materiality: Materiality | null;
  materialityRationale: string | null;
  criticality: ArrangementCriticality | null;
  ownerId: string | null;
  serviceCountries: string[];
  dataLocations: string[];
  subcontractors: string | null;
  startOn: string | null;
  endOn: string | null;
  exitPlan: string | null;
  recoveryCommitments: string | null;
  contractUrl: string | null;
  exitEvidence: string | null;
  dataReturnEvidence: string | null;
  status?: ArrangementStatus;
};
/** [97] An outsourcing arrangement, as `CimaArrangement` in the OpenAPI spec. */
export type Arrangement = Omit<ArrangementInput, 'ownerId' | 'status'> & {
  id: string;
  providerId: string;
  providerName: string;
  owner: PersonRef | null;
  status: ArrangementStatus;
  terminatedOn: string | null;
  /** [99] Written only by the due diligence checklist and its review. */
  dueDiligenceStatus: DueDiligenceStatus | null;
  dueDiligenceOn: string | null;
  nextReviewOn: string | null;
  gaps: ArrangementGap[];
  /** [99] The gaps an exception in force covers; they stay in `gaps`. */
  exceptedGaps: ArrangementGap[];
  dueDiligenceChecks: DueDiligenceCheck[];
  dueDiligenceExceptions: DueDiligenceException[];
  createdAt: string;
  updatedAt: string;
};
/** [99] One due diligence area of an arrangement, as recorded. */
export type DueDiligenceCheck = {area: DueDiligenceArea; result: DueDiligenceResult; notes: string | null; checkedOn: string};
export type DueDiligenceCheckInput = {area: DueDiligenceArea; result: DueDiligenceResult; notes: string | null; checkedOn: string | null};
/** [99] An exception to the due diligence review. */
export type DueDiligenceException = {
  id: string;
  reason: string;
  expiresOn: string;
  status: ExceptionStatus;
  requestedByUserId: string | null;
  requestedByName: string;
  requestedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
  /** The gaps open when it was approved: the only ones it covers. */
  coveredGaps: ArrangementGap[];
};
/** [99] A risk in the register, as `CimaRisk` in the OpenAPI spec; null ratings are unknown, a gap. */
export type RiskInput = {
  title: string;
  inherentLikelihood: number | null;
  inherentImpact: number | null;
  residualLikelihood: number | null;
  residualImpact: number | null;
  rationale: string | null;
  controls: string | null;
  treatment: RiskTreatment | null;
  ownerId: string | null;
  reviewOn: string | null;
};
export type Risk = Omit<RiskInput, 'ownerId'> & {
  id: string;
  inherentScore: number | null;
  residualScore: number | null;
  owner: PersonRef | null;
  assessedByUserId: string | null;
  /** Everyone who changed it since its last approval: none of them may approve it. */
  assessorUserIds: string[];
  isReadyForApproval: boolean;
  approvedByName: string | null;
  approvedAt: string | null;
  isEscalated: boolean | null;
  gaps: RiskGap[];
  createdAt: string;
  updatedAt: string;
};
export type RiskHistoryEvent = {id: string; occurredAt: string; actor: string; action: AuditAction; note: string | null; fromValue: string | null; toValue: string | null};
export type RiskDetail = Risk & {history: RiskHistoryEvent[]};
export type RiskPolicy = {
  tolerance: number | null;
  toleranceApprovedOn: string | null;
  toleranceApproval: string | null;
  reviewMonths: number;
  highRiskReviewMonths: number | null;
  isProductDefault: boolean;
};
export type RiskPolicyInput = Omit<RiskPolicy, 'isProductDefault'>;
export type RiskRegister = {risks: Risk[]; policy: RiskPolicy};
export type ProviderInput = {legalName: string; services: string | null; isAffiliate: boolean; appIds?: string[]};
/** [97] A CIMA provider with its linked apps and arrangements (`CimaProviderSummary`), and with its history (`CimaProvider`). */
export type CimaProvider = {id: string; legalName: string; services: string | null; isAffiliate: boolean; apps: AppRef[]; arrangements: Arrangement[]; createdAt: string; updatedAt: string};
export type ProviderHistoryEvent = {id: string; occurredAt: string; actor: string; action: AuditAction; arrangementId: string | null; note: string | null; fromValue: string | null; toValue: string | null};
export type CimaProviderDetail = CimaProvider & {history: ProviderHistoryEvent[]};
export type ProviderSuggestion = {name: string; sources: ProviderSuggestionSource[]; providerId: string | null; apps: AppRef[]};
export type ProviderRegister = {
  providers: CimaProvider[];
  concentration: {
    byProvider: {provider: PersonRef; arrangements: number; material: number; unknownMateriality: number; apps: PersonRef[]}[];
    byJurisdiction: {countryCode: string | null; providers: PersonRef[]; arrangements: number; material: number}[];
  };
  suggestions: ProviderSuggestion[];
};
/** [98] A contract agreement's terms, as a form sends them; null is unknown, a gap. */
export type AgreementTerms = {
  reference: string | null;
  startsOn: string | null;
  endsOn: string | null;
  renewalType: RenewalType | null;
  noticePeriodDays: number | null;
  currency: string | null;
  annualCostCents: number | null;
};
/** [98] What adding or changing an agreement sends; a field left out keeps its value. */
export type AgreementInput = Partial<AgreementTerms> & {providerId?: string; title?: string; ownerId?: string | null; arrangementIds?: string[]};
/** [98] One clause of a version's checklist, as the OpenAPI `CimaAgreementVersion` lists it. */
export type AgreementClause = {
  id: string;
  clause: ContractClause;
  status: ClauseStatus;
  pageReference: string | null;
  evidence: string | null;
  source: ClauseSource | null;
  recordedBy: string | null;
  recordedByUserId: string | null;
  recordedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  isVerified: boolean;
  reviewer: string | null;
  gap: ClauseGap | null;
};
export type ClauseInput = {status?: ClauseStatus; pageReference?: string | null; evidence?: string | null; source?: ClauseSource};
export type AgreementVersion = AgreementTerms & {id: string; number: number; noticeDeadline: string | null; createdBy: string; createdAt: string; clauses: AgreementClause[]};
export type AgreementObligation = {id: string; description: string; owner: PersonRef | null; dueOn: string; status: ObligationStatus; metOn: string | null; isOverdue: boolean};
export type ObligationInput = {description?: string; ownerId?: string | null; dueOn?: string; status?: ObligationStatus; metOn?: string | null};
/** [98] An agreement with a provider (`CimaAgreementSummary`), and with every version and its history (`CimaAgreement`). */
export type CimaAgreement = {
  id: string;
  providerId: string;
  providerName: string;
  title: string;
  owner: PersonRef | null;
  arrangements: {id: string; service: string; status: ArrangementStatus}[];
  current: AgreementVersion;
  versionCount: number;
  noticeDeadline: string | null;
  isNoticeDeadlinePassed: boolean;
  reminders: {offsetDays: number; dueOn: string}[];
  obligations: AgreementObligation[];
  gaps: AgreementGap[];
  createdAt: string;
  updatedAt: string;
};
export type AgreementHistoryEvent = {id: string; occurredAt: string; actor: string; action: AuditAction; clauseId: string | null; obligationId: string | null; note: string | null; fromValue: string | null; toValue: string | null};
export type CimaAgreementDetail = CimaAgreement & {versions: AgreementVersion[]; history: AgreementHistoryEvent[]};
export type ContractReminders = {offsetDays: number[]; isDefault: boolean};
export type ContractRegister = {agreements: CimaAgreement[]; reminders: ContractReminders};
/** [102] One dated thing an entity owes, read from its register; a null date is a gap. Mirrors the CimaCalendarItem schema. */
export type CimaCalendarItem = {
  kind: CalendarKind;
  source: CalendarSource;
  sourceId: string;
  title: string | null;
  area: SecurityArea | null;
  dueOn: string | null;
  state: CalendarState;
  recurrence: CalendarRecurrence;
  cadenceMonths: number | null;
  clause: CadenceClause | null;
  taskId: string | null;
  escalatedAt: string | null;
};
/** [102] One reminder or escalation of a calendar task to one person, and how its delivery went (names, never addresses). */
export type CimaCalendarDelivery = {
  id: string;
  taskId: string;
  taskKind: CalendarKind;
  dueOn: string;
  kind: CalendarReminderKind;
  offsetDays: number;
  /** The name, only while recipientStanding is named. */
  recipient: string | null;
  recipientStanding: CalendarRecipient;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  sentAt: string | null;
  provider: EmailProvider | null;
  createdAt: string;
};
export type CimaCalendar = {timeZone: string; today: string; items: CimaCalendarItem[]; reminders: ContractReminders; hasNoRecipient: boolean; deliveries: CimaCalendarDelivery[]};
/** [104] Evidence of the entity by its title; null where none is linked: a gap. A recorded exercise or a done exit task keeps an archived link, marked. */
export type EvidenceRef = {id: string; title: string; isArchived: boolean};
/** [104] A critical app a plan covers, with its objectives from the asset (null is a gap) and its latest recorded test. */
export type PlanAsset = {assetId: string; appId: string; name: string; criticality: AppCriticality | null; rtoHours: number | null; rpoHours: number | null; latestResult: ExerciseResult | null; latestPerformedOn: string | null};
export type PlanProvider = {providerId: string; name: string; alternative: string | null; recoveryEvidence: EvidenceRef | null; exitPlanEvidence: EvidenceRef | null};
/** [104] A recovery exercise (`RecoveryExercise`): scheduled, then recorded once and never changed. */
export type RecoveryExercise = {
  id: string;
  planId: string;
  asset: PersonRef;
  title: string;
  scheduledOn: string;
  isOverdue: boolean;
  isRecorded: boolean;
  performedOn: string | null;
  isRecovered: boolean | null;
  recoveryMinutes: number | null;
  dataLossMinutes: number | null;
  targetRtoHours: number | null;
  targetRpoHours: number | null;
  rtoOutcome: ExerciseResult | null;
  rpoOutcome: ExerciseResult | null;
  result: ExerciseResult | null;
  exceptions: string | null;
  followUp: string | null;
  evidence: EvidenceRef | null;
  recordedByName: string | null;
  recordedAt: string | null;
  createdAt: string;
};
/** [104] A continuity plan (`ContinuityPlan`). A null owner is a gap. */
export type ContinuityPlan = {
  id: string;
  entityId: string;
  title: string;
  scope: string | null;
  owner: PersonRef | null;
  planEvidence: EvidenceRef | null;
  backups: string | null;
  backupEvidence: EvidenceRef | null;
  assets: PlanAsset[];
  providers: PlanProvider[];
  exercises: RecoveryExercise[];
  gaps: ContinuityGap[];
  createdAt: string;
  updatedAt: string;
};
/** [104] An exit task of an outsourcing arrangement (`ExitTask`). */
export type ExitTask = {
  id: string;
  entityId: string;
  arrangementId: string;
  provider: PersonRef;
  service: string;
  arrangementStatus: ArrangementStatus;
  kind: ExitTaskKind;
  title: string;
  dueOn: string | null;
  status: ExitTaskStatus;
  isOverdue: boolean;
  disposalMethod: DisposalMethod | null;
  evidence: EvidenceRef | null;
  doneOn: string | null;
  doneByName: string | null;
  gaps: ContinuityGap[];
  createdAt: string;
};
/** [104] An app or provider no plan covers; `isUnknown`: its criticality or materiality was never recorded. */
export type UncoveredRef = PersonRef & {isUnknown: boolean};
export type ContinuityRegister = {plans: ContinuityPlan[]; exitTasks: ExitTask[]; uncoveredApps: UncoveredRef[]; uncoveredProviders: UncoveredRef[]};

/** [106] The nine inspection reports of the current state, with their record and gap counts. */
export type ReportSummaries = {asOf: string; reports: {kind: CimaReportKind; title: string; rowCount: number; gapCount: number}[]};
/** [106] A snapshot of the nine reports: a draft until someone other than its generator approves it. */
export type ReportSnapshot = {
  id: string;
  asOf: string;
  packVersion: number | null;
  status: ReportStatus;
  generatedByUserId: string | null;
  generatedByName: string;
  generatedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
  files: {kind: CimaReportKind; rowCount: number; csvSha256: string; pdfSha256: string | null}[];
};
/** [106] One report as it will download: its cover and sections, as the PDF draws them. */
export type ReportPreview = {kind: CimaReportKind; status: ReportStatus; rowCount: number; report: GovernanceReport};
export type ReportLinkInput = {format: ReportFormat; kind?: CimaReportKind | null; snapshotId?: string | null; isRedacted?: boolean};
/** [104] What adding or changing a plan sends; a field left out keeps its value. The id lists replace the plan's. */
export type ContinuityPlanInput = {title?: string; scope?: string | null; ownerUserId?: string | null; planEvidenceId?: string | null; backups?: string | null; backupEvidenceId?: string | null; assetIds?: string[]; providerIds?: string[]};
export type PlanProviderInput = {alternative?: string | null; recoveryEvidenceId?: string | null; exitPlanEvidenceId?: string | null};
export type ExerciseInput = {title: string; assetId: string; scheduledOn: string};
export type ExerciseResultInput = {performedOn: string; isRecovered: boolean; recoveryMinutes: number | null; dataLossMinutes: number | null; exceptions: string | null; followUp: string | null; evidenceId: string | null};
export type ExitTaskInput = {kind: ExitTaskKind; title: string | null; dueOn: string | null};
export type ExitTaskDoneInput = {doneOn: string; disposalMethod: DisposalMethod | null; evidenceId: string | null};
/** [96] The CIMA facts an entity records about one asset, as `EntityAsset` in the OpenAPI spec; null is a gap. */
export type AssetFactsInput = {
  businessFunction: string | null;
  lifecycle: AssetLifecycle | null;
  dataClassification: DataClassification | null;
  rtoHours: number | null;
  rpoHours: number | null;
  lastReviewedOn: string | null;
  inventorySystem: string | null;
  inventoryRef: string | null;
  inventoryUrl: string | null;
};
export type EntityAsset = AssetFactsInput & {
  id: string;
  app: {id: string; name: string; kind: AppKind; criticality: AppCriticality | null; ownerName: string; isOwnerActive: boolean; archivedAt: string | null};
  evidence: {id: string; url: string; label: string; createdAt: string}[];
  gaps: AssetGap[];
  createdAt: string;
  updatedAt: string;
  removedAt: string | null;
};
export type AssetOrphan = {app: {id: string; name: string; kind: AppKind; archivedAt: string | null}; reasons: OrphanReason[]};
export type EntityAssetRegister = {assets: EntityAsset[]; orphans: AssetOrphan[]};
/** [100] A CIMA incident as the list shows it (`CimaIncidentSummary` in the OpenAPI spec). Times are ISO instants. */
export type CimaIncidentSummary = {
  id: string;
  entityId: string;
  title: string;
  discoveredAt: string;
  correctedDiscoveredAt: string | null;
  clockStartAt: string;
  deadline: string;
  severity: IncidentSeverity;
  materiality: IncidentMateriality;
  needsUrgentReview: boolean;
  clock: NotificationClock;
  owner: PersonRef | null;
  alertedAt: string | null;
  missedAt: string | null;
  closedAt: string | null;
};
/** [100] One incident with everything recorded on it (`CimaIncident`). */
export type CimaIncident = CimaIncidentSummary & {
  impact: string | null;
  response: string | null;
  recovery: string | null;
  findings: string | null;
  checks: Record<IncidentCheck, {status: IncidentCheckStatus; note: string | null}>;
  affected: {id: string; kind: IncidentAffectedKind; appId: string | null; name: string}[];
  chronology: {id: string; occurredAt: string; description: string; recordedBy: string; createdAt: string}[];
  corrections: {id: string; field: string; fromValue: string; toValue: string; reason: string; recordedBy: string; createdAt: string}[];
  notifications: CimaNotification[];
  hasNoOneToAlert: boolean;
  createdAt: string;
  updatedAt: string;
};
export type CimaNotification = {
  id: string;
  kind: NotificationKind;
  status: NotificationStatus;
  body: string;
  draftedBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  sentMethod: NotificationMethod | null;
  sentRecordedBy: string | null;
  sentRecordedAt: string | null;
  createdAt: string;
};
/** [100] What the incident forms send; times are wall-clock `YYYY-MM-DDTHH:mm` in the entity's time zone. */
export type CimaIncidentInput = {
  title?: string;
  discoveredAt?: string;
  severity?: IncidentSeverity;
  materiality?: IncidentMateriality;
  impact?: string | null;
  ownerPersonId?: string | null;
  response?: string | null;
  recovery?: string | null;
  findings?: string | null;
  affected?: ({kind: IncidentAffectedKind; name: string} | {kind: IncidentAffectedKind; appId: string})[];
  checks?: Partial<Record<IncidentCheck, {status: IncidentCheckStatus; note: string | null}>>;
};
/** [95] One version of an evidence record (`EvidenceVersion` in the OpenAPI spec): a stored file or a link. */
export type EvidenceVersion = {
  id: string;
  version: number;
  kind: EvidenceKind;
  collectedOn: string;
  expiresOn: string;
  url: string | null;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  scanStatus: ScanStatus | null;
  scannedAt: string | null;
  addedByUserId: string | null;
  addedByName: string;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  filesDeletedAt: string | null;
  isDownloadable: boolean;
  state: EvidenceState;
  createdAt: string;
};
/** [95] An evidence record with its versions, newest first (`Evidence`). A null owner is a gap: nobody is accountable. */
export type Evidence = {
  id: string;
  entityId: string;
  title: string;
  source: string | null;
  scope: string | null;
  owner: PersonRef | null;
  classification: DataClassification | null;
  isOnLegalHold: boolean;
  legalHoldReason: string | null;
  legalHoldByName: string | null;
  legalHoldAt: string | null;
  archivedAt: string | null;
  current: EvidenceVersion;
  versions: EvidenceVersion[];
  controlRefs: string[];
  assets: {id: string; name: string}[];
  /** AC7: every measure its controls have ever come from (kept when a link is removed), those with no period, and until when. */
  retention: {measures: RetentionMeasure[]; unset: RetentionMeasure[]; keptUntil: string | null};
  gaps: EvidenceGap[];
  createdAt: string;
  updatedAt: string;
};
/** [95] How long an entity keeps evidence for one measure, in months; null until someone sets it (`RetentionPeriod`). */
export type RetentionPeriod = {measure: RetentionMeasure; retentionMonths: number | null; setByName: string | null; updatedAt: string | null};
/** [95] The Evidence & Findings tab's evidence, the retention periods, and whether a malware scanner is set up. */
export type EvidenceVault = {evidence: Evidence[]; retention: RetentionPeriod[]; isScannerSetUp: boolean};
/** [95] What the evidence forms send about the record; a field left out keeps its value. */
export type EvidenceInput = {title?: string; source?: string | null; scope?: string | null; ownerUserId?: string | null; classification?: DataClassification | null; controlIds?: string[]; assetIds?: string[]};
/** [95] A version: its dates and either a link or a file as base64. */
export type EvidenceVersionInput = {collectedOn: string; expiresOn: string; url?: string; file?: {name: string; contentBase64: string}};
/** [95] A finding's retest (`Finding.retests`). */
export type FindingRetest = {id: string; result: RetestResult; testedOn: string; note: string | null; evidenceId: string | null; recordedByUserId: string | null; recordedByName: string; createdAt: string};
/** [95] A finding of a legal entity (`Finding`). A null owner is a gap. */
export type Finding = {
  id: string;
  entityId: string;
  title: string;
  severity: FindingSeverity;
  source: string;
  action: string | null;
  owner: PersonRef | null;
  dueOn: string | null;
  status: FindingStatus;
  controlRefs: string[];
  retests: FindingRetest[];
  closureRationale: string | null;
  rationaleByUserId: string | null;
  rationaleByName: string | null;
  rationaleAt: string | null;
  closedAt: string | null;
  closedByName: string | null;
  closureBasis: FindingClosure | null;
  gaps: FindingGap[];
  createdAt: string;
  updatedAt: string;
};
/** [95] What the finding forms send; a field left out keeps its value. */
export type FindingInput = {title?: string; severity?: FindingSeverity; source?: string; action?: string | null; ownerUserId?: string | null; dueOn?: string | null; controlIds?: string[]; closureRationale?: string | null};
export type RetestInput = {result: RetestResult; testedOn: string; note?: string | null};
/** [101] One control attested in an annual self-assessment (`AssessmentRegister`). */
export type Attestation = {controlRef: string; result: AttestationResult; note: string | null; evidenceState: EvidenceState; isEvidenceReviewed: boolean; needsReattest: boolean; attestedByUserId: string | null; attestedByName: string; attestedAt: string};
/** [101] An applicable or undecided control of an open assessment's pack version, with its attestation if any. */
export type AssessedControl = {
  id: string;
  controlRef: string;
  sourceId: string;
  clauseRef: string;
  clauseHeading: string;
  status: ControlStatus;
  isApplicable: boolean;
  evidence: EvidenceState;
  isReviewed: boolean;
  openFindings: number;
  attestation: Attestation | null;
};
/** [101] An annual cybersecurity self-assessment of a legal entity. A null personnel `user` has left the workspace: a gap. */
export type Assessment = {
  id: string;
  dueOn: string;
  status: AssessmentStatus;
  packId: string;
  packVersion: number;
  requiresIndependence: boolean;
  riskAppetite: string | null;
  startedByUserId: string | null;
  startedByName: string;
  submittedByUserId: string | null;
  submittedByName: string | null;
  submittedAt: string | null;
  returnNote: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  documents: {evidenceId: string; title: string; purpose: AssessmentDocumentPurpose}[];
  personnel: {user: PersonRef | null; responsibility: string}[];
  attestations: Attestation[];
  controls: AssessedControl[];
  participantUserIds: string[];
  ineligibleApproverUserIds: string[];
  gaps: AssessmentGap[];
  createdAt: string;
  updatedAt: string;
};
/** [101] A follow-up action of a board decision: open until verified. A null owner is a gap. */
export type BoardAction = {
  id: string;
  decisionId: string;
  title: string;
  owner: PersonRef | null;
  dueOn: string | null;
  status: BoardActionStatus;
  isOpen: boolean;
  completionNote: string | null;
  completedByUserId: string | null;
  completedByName: string | null;
  completedAt: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  gaps: BoardActionGap[];
};
export type BoardDecision = {id: string; assessmentId: string | null; decidedOn: string; title: string; details: string | null; recordedByName: string; createdAt: string; actions: BoardAction[]};
/** [101] The Assessment & board tab: the schedule and cycle, the assessments newest first and the board's decisions. */
export type AssessmentRegister = {
  entityId: string;
  today: string;
  schedule: {firstDueOn: string; requiresIndependence: boolean; hasMonthlyBoardPack: boolean; approvedByName: string; approvedAt: string} | null;
  cycle: {state: AssessmentCycleState; dueOn: string | null};
  monthlyBoardPackDueOn: string | null;
  monthlyBoardPacksOverdue: number;
  assessments: Assessment[];
  latestApproved: {id: string; dueOn: string; approvedAt: string; approvedByName: string} | null;
  decisions: BoardDecision[];
};
export type AssessmentScheduleInput = {firstDueOn?: string; requiresIndependence?: boolean; hasMonthlyBoardPack?: boolean};
export type AssessmentInput = {riskAppetite?: string | null; documents?: {evidenceId: string; purpose: AssessmentDocumentPurpose}[]; personnel?: {userId: string; responsibility: string}[]};
export type AttestationInput = {controlId: string; result: AttestationResult; note?: string | null};
export type BoardDecisionInput = {decidedOn: string; title: string; details?: string | null; assessmentId?: string | null};
export type BoardActionInput = {title: string; ownerUserId?: string | null; dueOn?: string | null};
/** [103] Vault evidence linked to a technical security task (`SecurityTask.evidence`). */
export type SecurityEvidence = {id: string; title: string; collectedOn: string; expiresOn: string; state: EvidenceState; isReviewed: boolean};
/** [103] One technical security evidence task of a legal entity (`SecurityTask`). A null owner is a gap. */
export type SecurityTask = {
  id: string;
  entityId: string;
  area: SecurityArea;
  controlRef: string;
  coverage: ControlCoverage | null;
  isExternalOnly: boolean;
  cadenceMonths: number;
  cadenceBasis: CadenceBasis;
  /** The cadence staleness is judged by; a policy waiting for approval never changes it. */
  cadenceInForceMonths: number;
  cadenceClause: string | null;
  cadenceSetByUserId: string | null;
  cadenceSetByName: string | null;
  cadenceApprovedByName: string | null;
  cadenceApprovedAt: string | null;
  owner: PersonRef | null;
  evidence: SecurityEvidence[];
  lastEvidencedOn: string | null;
  dueOn: string | null;
  state: SecurityTaskState;
  openFindings: {id: string; title: string; severity: FindingSeverity}[];
  gaps: SecurityTaskGap[];
  createdAt: string;
  updatedAt: string;
};
/** [103] An outside scanner's or tester's result, as imported (`SecurityResult`). */
export type SecurityResultRow = {
  id: string;
  taskId: string;
  area: SecurityArea;
  tool: string;
  reference: string;
  scope: string;
  performedOn: string;
  result: SecurityResultKind;
  severity: FindingSeverity | null;
  remediation: string | null;
  findingId: string | null;
  isRetest: boolean;
  importedByName: string;
  createdAt: string;
};
/** [103] A critical dependency notice on the entity's applications, each with the remediation assigned (`CriticalDependencyNotice`). */
export type CriticalNotice = {
  id: string;
  title: string;
  externalId: string | null;
  sourceUrl: string | null;
  apps: {appId: string; name: string; status: MatchStatus; assignee: PersonRef | null; gap: NoticeRemediationGap | null}[];
};
/** [103] `noticeSource`: OSV.dev for the entity's applications only, so no notice reads as nothing only while it is current. */
export type SecurityOverview = {tasks: SecurityTask[]; results: SecurityResultRow[]; notices: CriticalNotice[]; noticeSource: MonitoringSource};
/** [103] What the task form sends; a field left out keeps its value. */
export type SecurityTaskInput = {ownerUserId?: string | null; cadenceMonths?: number; evidenceIds?: string[]};
/** [103] What a results import would do with each row (`SecurityImportPlan`). */
export type SecurityImportPlan = {
  rows: {line: number; area: string; reference: string; result: string; action: SecurityRowAction; errors: string[]}[];
  counts: Record<SecurityRowAction, number>;
  planHash: string;
};
/** [90] A read-only share link; `token` and `url` only in the answer that made it. */
export type ShareLink = {id: string; createdBy: string; createdAt: string; expiresAt: string; revokedAt: string | null; token?: string | null; url?: string | null};
export type {SharedSummary};
export type FirstAdminInput = {setupPassword: string; name: string; email: string; password: string};

/** Ids are UUIDs. Anything else (a slash, `..`) could step into another API path, so it is a 404 here. */
const ID_SEGMENT = /^[A-Za-z0-9-]+$/;
/** [95] `/api/cima/entities/:id/:sub`, for the evidence vault and findings. */
function cimaEntityPath(entityId: string, ...parts: string[]): string {
  return [`${API_ROUTES.cimaEntities}/${segment(entityId)}`, ...parts].join('/');
}
/** [100] `/api/cima/entities/:id/incidents`. */
function cimaIncidentsPath(entityId: string): string {
  return `${API_ROUTES.cimaEntities}/${segment(entityId)}/${CIMA_INCIDENT_SUB_ROUTE.incidents}`;
}

function segment(id: string): string {
  if (!ID_SEGMENT.test(id)) {
    throw new ApiError(HTTP_STATUS.notFound, 'Not found');
  }
  return id;
}
const appPath = (id: string) => `${API_ROUTES.apps}/${segment(id)}`;
/** [90] The visitor's address, passed on to the API for a rate limit only; none when it could not be read. */
const visitorHeaders = (visitor: string | null): Record<string, string> => (visitor ? {[API_HEADER.forwardedFor]: visitor} : {});
/** [91] A share token is base64url: letters, digits, `-` and `_`, and nothing that could step into another path. */
const TOKEN_SEGMENT = /^[A-Za-z0-9_-]+$/;
const stackCheckPath = (token: string) => {
  if (!TOKEN_SEGMENT.test(token)) {
    throw new ApiError(HTTP_STATUS.notFound, 'Not found');
  }
  return `${API_ROUTES.stackChecks}/${token}`;
};

export function createApiClient({baseUrl, apiKey, fetch: send = fetch, onUnauthorized}: ApiClientConfig) {
  /** `body` is sent as JSON; `text` is sent as it is (a file that already is JSON). */
  async function request<T>(
    method: string,
    path: string,
    options: {body?: unknown; text?: string; idempotencyKey?: string; isTextAnswer?: boolean; isFileAnswer?: boolean; isRawAnswer?: boolean; headers?: Record<string, string>} = {},
  ): Promise<T> {
    const content = options.text ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    const token = typeof apiKey === 'string' ? apiKey : await apiKey();
    const headers: Record<string, string> = {...options.headers, ...(token ? {[API_HEADER.authorization]: BEARER_PREFIX + token} : {})};
    if (options.idempotencyKey !== undefined) {
      headers[API_HEADER.idempotencyKey] = options.idempotencyKey;
    }
    if (content !== undefined) {
      headers[API_HEADER.contentType] = JSON_CONTENT_TYPE;
    }
    const response = await send(new URL(path, baseUrl).toString(), {
      method,
      headers,
      body: content,
      cache: 'no-store',
    });
    if (response.status === HTTP_STATUS.noContent) {
      return undefined as T;
    }
    // [39] A CSV export answers text, not JSON.
    // [41] The workspace export answers a ZIP file.
    // [80] An icon is passed on as it was answered, headers included.
    if (options.isRawAnswer && response.ok) {
      return response as T;
    }
    if (options.isFileAnswer && response.ok) {
      return (await response.arrayBuffer()) as T;
    }
    if (options.isTextAnswer && response.ok) {
      return (await response.text()) as T;
    }
    const json = await response.json().catch(() => ({}));
    if (response.status === HTTP_STATUS.unauthorized && onUnauthorized) {
      await onUnauthorized();
    }
    if (!response.ok) {
      const text = (value: unknown) => (typeof value === 'string' ? value : null);
      throw new ApiError(response.status, text(json.error) ?? response.statusText, text(json.code), text(json.reference));
    }
    return json as T;
  }

  const get = <T>(path: string) => request<T>(HTTP_METHOD.get, path);
  const post = <T>(path: string, idempotencyKey: string, body?: unknown) =>
    request<T>(HTTP_METHOD.post, path, {idempotencyKey, body});
  const patch = <T>(path: string, idempotencyKey: string, body: unknown) =>
    request<T>(HTTP_METHOD.patch, path, {idempotencyKey, body});
  const remove = (path: string) => request<void>(HTTP_METHOD.delete, path);

  const currentSessionPath = `${API_ROUTES.sessions}/${CURRENT_SESSION}`;

  return {
    async signIn(email: string, password: string): Promise<SessionStart> {
      return request<SessionStart>(HTTP_METHOD.post, API_ROUTES.sessions, {body: {email, password}});
    },
    /**
     * [82] Finishes signing in with Cognito: the API exchanges the code and verifies the ID token. [111] `workspaceName`
     * starts the person's own workspace if they are in none; the visitor's address goes along for its rate limit only.
     */
    async signInWithCognito(input: CognitoSignInRequest, visitor: string | null = null): Promise<CognitoSessionStart> {
      return request<CognitoSessionStart>(HTTP_METHOD.post, API_ROUTES.cognitoSessions, {body: input, headers: visitorHeaders(visitor)});
    },
    /** [111] The email and every open invitation of someone in no workspace yet, by the reference their sign-in gave (no token). */
    async waitingForWorkspace(reference: string): Promise<WaitingForWorkspace> {
      return request<WaitingForWorkspace>(HTTP_METHOD.post, API_ROUTES.cognitoSignInInvitations, {body: {reference}});
    },
    /** [91] The free stack check (no token): the visitor's address goes along for the rate limit only. */
    async runStackCheck(input: string, visitorAddress: string): Promise<{token: string; check: StackCheck}> {
      return request(HTTP_METHOD.post, API_ROUTES.stackChecks, {text: input, headers: {[API_HEADER.forwardedFor]: visitorAddress}});
    },
    async getStackCheck(token: string): Promise<StackCheck> {
      return (await get<{check: StackCheck}>(stackCheckPath(token))).check;
    },
    /** [91] Keep watching a checked stack: it becomes an application of the signed-in person's workspace. */
    async keepStackCheck(idempotencyKey: string, token: string): Promise<AppDetail> {
      return (await post<{app: AppDetail}>(`${stackCheckPath(token)}/${API_SUB_ROUTE.application}`, idempotencyKey)).app;
    },
    async isSetupNeeded(): Promise<boolean> {
      return (await get<{isNeeded: boolean}>(API_ROUTES.setup)).isNeeded;
    },
    async setUp(input: FirstAdminInput): Promise<SessionStart> {
      return request<SessionStart>(HTTP_METHOD.post, API_ROUTES.setup, {body: input});
    },
    async currentSession(): Promise<CurrentSession> {
      return get<CurrentSession>(currentSessionPath);
    },
    async signOut(): Promise<void> {
      return remove(currentSessionPath);
    },
    async changePassword(currentPassword: string, newPassword: string): Promise<void> {
      return request<void>(HTTP_METHOD.post, `${currentSessionPath}/${API_SUB_ROUTE.password}`, {body: {currentPassword, newPassword}});
    },
    async listUsers(): Promise<WorkspaceUser[]> {
      return (await get<{users: WorkspaceUser[]}>(API_ROUTES.users)).users;
    },
    async addUser(idempotencyKey: string, input: NewUserInput): Promise<WorkspaceUser> {
      return (await post<{user: WorkspaceUser}>(API_ROUTES.users, idempotencyKey, input)).user;
    },
    async changeRole(idempotencyKey: string, userId: string, role: MemberRole): Promise<WorkspaceUser> {
      return (await patch<{user: WorkspaceUser}>(`${API_ROUTES.users}/${segment(userId)}`, idempotencyKey, {role})).user;
    },
    async removeUser(userId: string): Promise<void> {
      return remove(`${API_ROUTES.users}/${segment(userId)}`);
    },
    async listApps(filter: AppListFilter = {}): Promise<App[]> {
      const query = new URLSearchParams();
      if (filter.kind) query.set(API_QUERY.kind, filter.kind);
      if (filter.sort) query.set(API_QUERY.sort, filter.sort);
      if (filter.noticeDeadlineWithinDays !== undefined) {
        query.set(API_QUERY.noticeDeadlineWithinDays, String(filter.noticeDeadlineWithinDays));
      }
      return (await get<{apps: App[]}>(`${API_ROUTES.apps}?${query}`)).apps;
    },
    async getApp(id: string): Promise<AppDetail> {
      return (await get<{app: AppDetail}>(appPath(id))).app;
    },
    async createApp(idempotencyKey: string, input: AppInput): Promise<AppDetail> {
      return (await post<{app: AppDetail}>(API_ROUTES.apps, idempotencyKey, input)).app;
    },
    async updateApp(idempotencyKey: string, id: string, input: Partial<AppInput>): Promise<AppDetail> {
      return (await patch<{app: AppDetail}>(appPath(id), idempotencyKey, input)).app;
    },
    async archiveApp(idempotencyKey: string, id: string): Promise<AppDetail> {
      return (await post<{app: AppDetail}>(`${appPath(id)}/${API_SUB_ROUTE.archive}`, idempotencyKey)).app;
    },
    async unarchiveApp(idempotencyKey: string, id: string): Promise<AppDetail> {
      return (await post<{app: AppDetail}>(`${appPath(id)}/${API_SUB_ROUTE.unarchive}`, idempotencyKey)).app;
    },
    async saveContract(idempotencyKey: string, id: string, input: ContractInput): Promise<AppDetail> {
      return (await post<{app: AppDetail}>(`${appPath(id)}/${API_SUB_ROUTE.contract}`, idempotencyKey, input)).app;
    },
    async recordDecision(idempotencyKey: string, id: string, input: {decision: ContractDecision; note: string}): Promise<AppDetail> {
      return (await post<{app: AppDetail}>(`${appPath(id)}/${API_SUB_ROUTE.contract}/${API_SUB_ROUTE.decision}`, idempotencyKey, input)).app;
    },
    async listArchivedApps(): Promise<App[]> {
      return (await get<{apps: App[]}>(`${API_ROUTES.apps}?${new URLSearchParams({[API_QUERY.state]: APP_STATE.archived})}`)).apps;
    },
    async addDependency(idempotencyKey: string, appId: string, input: DependencyInput): Promise<Dependency> {
      return (await post<{dependency: Dependency}>(`${appPath(appId)}/${API_SUB_ROUTE.dependencies}`, idempotencyKey, input)).dependency;
    },
    async updateDependency(idempotencyKey: string, appId: string, id: string, input: DependencyInput): Promise<Dependency> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.dependencies}/${segment(id)}`;
      return (await patch<{dependency: Dependency}>(path, idempotencyKey, input)).dependency;
    },
    /** `fileText` is a package.json or package-lock.json, as it is on disk. */
    async importDependencies(idempotencyKey: string, appId: string, fileText: string): Promise<DependencyImport> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.dependencies}/${API_SUB_ROUTE.import}`;
      return (await request<{import: DependencyImport}>(HTTP_METHOD.post, path, {idempotencyKey, text: fileText})).import;
    },
    /** [131] Check now: reads the linked repository, then checks the packages. Safe to repeat, so it sends no Idempotency-Key. */
    async checkDependencies(appId: string): Promise<DependencyCheck> {
      return request<DependencyCheck>(HTTP_METHOD.post, `${appPath(appId)}/${API_SUB_ROUTE.dependencies}/${API_SUB_ROUTE.refresh}`);
    },
    async refreshAllDependencies(): Promise<DependencyRefresh & {apps: number}> {
      return (await request<{refresh: DependencyRefresh & {apps: number}}>(HTTP_METHOD.post, API_MONITORING_DEPENDENCIES_REFRESH)).refresh;
    },
    /** [129] Marks an advisory Not affected on the package's version in use, with the person's reason. */
    async markNotAffected(idempotencyKey: string, appId: string, dependencyId: string, input: {advisoryId: string; reason: string}): Promise<Dependency> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.dependencies}/${segment(dependencyId)}/${API_SUB_ROUTE.notAffected}`;
      return (await post<{dependency: Dependency}>(path, idempotencyKey, input)).dependency;
    },
    /** [129] Withdraws the Not affected record that applies to the advisory. */
    async withdrawNotAffected(idempotencyKey: string, appId: string, dependencyId: string, advisoryId: string): Promise<Dependency> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.dependencies}/${segment(dependencyId)}/${API_SUB_ROUTE.notAffected}/${API_SUB_ROUTE.withdraw}`;
      return (await post<{dependency: Dependency}>(path, idempotencyKey, {advisoryId})).dependency;
    },
    removeDependency(appId: string, id: string): Promise<void> {
      return remove(`${appPath(appId)}/${API_SUB_ROUTE.dependencies}/${segment(id)}`);
    },
    /** [130] AC8: marks an advisory Not affected on an indirect package's installed version, with the person's reason. */
    async markIndirectNotAffected(idempotencyKey: string, appId: string, packageId: string, input: {advisoryId: string; reason: string}): Promise<AppDetail> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.indirectPackages}/${segment(packageId)}/${API_SUB_ROUTE.notAffected}`;
      return (await post<{app: AppDetail}>(path, idempotencyKey, input)).app;
    },
    /** [130] AC8: withdraws the Not affected record that applies to an indirect package's advisory. */
    async withdrawIndirectNotAffected(idempotencyKey: string, appId: string, packageId: string, advisoryId: string): Promise<AppDetail> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.indirectPackages}/${segment(packageId)}/${API_SUB_ROUTE.notAffected}/${API_SUB_ROUTE.withdraw}`;
      return (await post<{app: AppDetail}>(path, idempotencyKey, {advisoryId})).app;
    },
    /** [130] Every indirect package of the app, at risk first. */
    async listIndirectPackages(appId: string): Promise<IndirectPackage[]> {
      return (await get<{indirectPackages: IndirectPackage[]}>(`${appPath(appId)}/${API_SUB_ROUTE.indirectPackages}`)).indirectPackages;
    },
    async addHosting(idempotencyKey: string, appId: string, input: HostingInput): Promise<Hosting> {
      return (await post<{hosting: Hosting}>(`${appPath(appId)}/${API_SUB_ROUTE.hosting}`, idempotencyKey, input)).hosting;
    },
    async updateHosting(idempotencyKey: string, appId: string, id: string, input: HostingInput): Promise<Hosting> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.hosting}/${segment(id)}`;
      return (await patch<{hosting: Hosting}>(path, idempotencyKey, input)).hosting;
    },
    removeHosting(appId: string, id: string): Promise<void> {
      return remove(`${appPath(appId)}/${API_SUB_ROUTE.hosting}/${segment(id)}`);
    },
    /** Safe to repeat, so it sends no Idempotency-Key. */
    async refreshHosting(appId: string): Promise<Hosting[]> {
      const path = `${appPath(appId)}/${API_SUB_ROUTE.hosting}/${API_SUB_ROUTE.refresh}`;
      return (await request<{hosting: Hosting[]}>(HTTP_METHOD.post, path)).hosting;
    },
    async getHostingCatalog(): Promise<HostingCatalog> {
      return (await get<{catalog: HostingCatalog}>(API_HOSTING_CATALOG)).catalog;
    },
    async listPeople(): Promise<Person[]> {
      return (await get<{people: Person[]}>(API_ROUTES.people)).people;
    },
    async createPerson(idempotencyKey: string, input: PersonInput): Promise<Person> {
      return (await post<{person: Person}>(API_ROUTES.people, idempotencyKey, input)).person;
    },
    async updatePerson(idempotencyKey: string, id: string, input: PersonPatch): Promise<Person> {
      return (await patch<{person: Person}>(`${API_ROUTES.people}/${segment(id)}`, idempotencyKey, input)).person;
    },
    async listAlerts(filter: AlertListFilter = {}): Promise<NoticeAlert[]> {
      const query = new URLSearchParams();
      if (filter.status) query.set(API_QUERY.status, filter.status);
      if (filter.appId) query.set(API_QUERY.appId, filter.appId);
      return (await get<{alerts: NoticeAlert[]}>(`${API_ROUTES.noticeAlerts}?${query}`)).alerts;
    },
    async acknowledgeAlert(idempotencyKey: string, id: string): Promise<NoticeAlert> {
      return (await post<{alert: NoticeAlert}>(`${API_ROUTES.noticeAlerts}/${segment(id)}/${API_SUB_ROUTE.acknowledge}`, idempotencyKey)).alert;
    },
    async listApiKeys(): Promise<ApiKey[]> {
      return (await get<{apiKeys: ApiKey[]}>(API_ROUTES.apiKeys)).apiKeys;
    },
    async createApiKey(idempotencyKey: string, input: ApiKeyInput): Promise<ApiKey> {
      return (await post<{apiKey: ApiKey}>(API_ROUTES.apiKeys, idempotencyKey, input)).apiKey;
    },
    /** [85] New this week: open proposals, the facts recorded and the notices a deploy resolved. */
    async listChanges(): Promise<Changes> {
      return (await get<{changes: Changes}>(API_ROUTES.changes)).changes;
    },
    /** [87] `ownerId`: who owns a new SaaS app being accepted. */
    async decideProposal(idempotencyKey: string, id: string, decision: ProposalDecision, ownerId?: string): Promise<Proposal> {
      return (await post<{proposal: Proposal}>(`${API_ROUTES.proposals}/${segment(id)}/${API_SUB_ROUTE.decision}`, idempotencyKey, {decision, ...(ownerId ? {ownerId} : {})})).proposal;
    },
    async revokeApiKey(idempotencyKey: string, id: string): Promise<ApiKey> {
      return (await post<{apiKey: ApiKey}>(`${API_ROUTES.apiKeys}/${segment(id)}/${API_SUB_ROUTE.revoke}`, idempotencyKey)).apiKey;
    },
    /** [59] An AI agent's request, by the code it showed its user. */
    async getAgentRequest(code: string): Promise<AgentRequest> {
      return (await get<{request: AgentRequest}>(`${API_ROUTES.agentConnections}/${API_SUB_ROUTE.requests}/${segment(code)}`)).request;
    },
    /** [59] Approve or deny it, [81] for the workspace chosen; the same answer again changes nothing, so no Idempotency-Key. */
    async decideAgentRequest(code: string, decision: AgentDecision, workspaceId: string): Promise<AgentRequest> {
      const path = `${API_ROUTES.agentConnections}/${API_SUB_ROUTE.requests}/${segment(code)}/${API_SUB_ROUTE.decision}`;
      return (await request<{request: AgentRequest}>(HTTP_METHOD.post, path, {body: {decision, workspaceId}})).request;
    },
    /** [81] The signed-in person's workspaces, for the switcher. */
    async listMyWorkspaces(): Promise<MyWorkspace[]> {
      return (await get<{workspaces: MyWorkspace[]}>(API_ROUTES.workspaces)).workspaces;
    },
    /** [111] The visitor's address goes along for the rate limit only. */
    async createWorkspace(idempotencyKey: string, name: string, visitor: string | null = null): Promise<Workspace> {
      return (await request<{workspace: Workspace}>(HTTP_METHOD.post, API_ROUTES.workspaces, {idempotencyKey, body: {name}, headers: visitorHeaders(visitor)})).workspace;
    },
    /** [111] The signed-in person's own open invitations, to join. */
    async listMyInvitations(): Promise<MyInvitation[]> {
      return (await get<{invitations: MyInvitation[]}>(API_ROUTES.invitations)).invitations;
    },
    /** [111] Joins the workspace of one of the person's own open invitations; a repeat is a 404, so no Idempotency-Key. */
    async acceptInvitation(id: string): Promise<Workspace> {
      return (await request<{workspace: Workspace}>(HTTP_METHOD.post, `${API_ROUTES.invitations}/${segment(id)}/${API_SUB_ROUTE.accept}`)).workspace;
    },
    /** [81] Moves this session to another of the person's workspaces; safe to repeat, so no Idempotency-Key. */
    async switchWorkspace(id: string): Promise<Workspace> {
      return (await request<{workspace: Workspace}>(HTTP_METHOD.post, `${API_ROUTES.workspaces}/${segment(id)}/${API_SUB_ROUTE.switch}`)).workspace;
    },
    async renameWorkspace(idempotencyKey: string, name: string): Promise<Workspace> {
      return (await patch<{workspace: Workspace}>(API_ROUTES.workspace, idempotencyKey, {name})).workspace;
    },
    /** [81] The workspace this session works in. */
    async getWorkspace(): Promise<Workspace> {
      return (await get<{workspace: Workspace}>(API_ROUTES.workspace)).workspace;
    },
    /** [83] The workspace's plan and its limits, for the upgrade card. */
    async getPlan(): Promise<PlanUsage> {
      return (await get<{plan: PlanUsage}>(API_ROUTES.workspacePlan)).plan;
    },
    /** [100] A legal entity's CIMA incidents, most urgent first, and one incident with what was recorded on it. */
    async listCimaIncidents(entityId: string): Promise<CimaIncidentSummary[]> {
      return (await get<{incidents: CimaIncidentSummary[]}>(cimaIncidentsPath(entityId))).incidents;
    },
    async getCimaIncident(entityId: string, incidentId: string): Promise<CimaIncident> {
      return (await get<{incident: CimaIncident}>(`${cimaIncidentsPath(entityId)}/${segment(incidentId)}`)).incident;
    },
    async recordCimaIncident(idempotencyKey: string, entityId: string, input: CimaIncidentInput): Promise<CimaIncident> {
      return (await post<{incident: CimaIncident}>(cimaIncidentsPath(entityId), idempotencyKey, input)).incident;
    },
    async updateCimaIncident(idempotencyKey: string, entityId: string, incidentId: string, input: CimaIncidentInput): Promise<CimaIncident> {
      return (await patch<{incident: CimaIncident}>(`${cimaIncidentsPath(entityId)}/${segment(incidentId)}`, idempotencyKey, input)).incident;
    },
    /** [100] A step on one incident: `chronology`, `corrections`, `close` or `notifications`, with its body. */
    async cimaIncidentStep(idempotencyKey: string, entityId: string, incidentId: string, step: string, body?: unknown): Promise<CimaIncident> {
      return (await post<{incident: CimaIncident}>(`${cimaIncidentsPath(entityId)}/${segment(incidentId)}/${step}`, idempotencyKey, body)).incident;
    },
    /** [100] A step on one notification: `approve` or `sent`. */
    async cimaNotificationStep(idempotencyKey: string, entityId: string, incidentId: string, notificationId: string, step: string, body?: unknown): Promise<CimaIncident> {
      const path = `${cimaIncidentsPath(entityId)}/${segment(incidentId)}/${CIMA_INCIDENT_SUB_ROUTE.notifications}/${segment(notificationId)}/${step}`;
      return (await post<{incident: CimaIncident}>(path, idempotencyKey, body)).incident;
    },
    async exportCimaNotification(entityId: string, incidentId: string, notificationId: string): Promise<string> {
      const path = `${cimaIncidentsPath(entityId)}/${segment(incidentId)}/${CIMA_INCIDENT_SUB_ROUTE.notifications}/${segment(notificationId)}/${CIMA_INCIDENT_SUB_ROUTE.export}`;
      return request<string>(HTTP_METHOD.get, path, {isTextAnswer: true});
    },
    /** [95] A legal entity's evidence vault: the evidence, its retention periods, and whether a scanner is set up. */
    async listEvidence(entityId: string): Promise<EvidenceVault> {
      return get<EvidenceVault>(cimaEntityPath(entityId, API_SUB_ROUTE.evidence));
    },
    async addEvidence(idempotencyKey: string, entityId: string, input: EvidenceInput & EvidenceVersionInput): Promise<Evidence> {
      return (await post<{evidence: Evidence}>(cimaEntityPath(entityId, API_SUB_ROUTE.evidence), idempotencyKey, input)).evidence;
    },
    async updateEvidence(idempotencyKey: string, entityId: string, evidenceId: string, input: EvidenceInput): Promise<Evidence> {
      return (await patch<{evidence: Evidence}>(cimaEntityPath(entityId, API_SUB_ROUTE.evidence, segment(evidenceId)), idempotencyKey, input)).evidence;
    },
    /** [95] A step on one evidence record: `versions`, `review`, `archive`, `legal-hold` or `delete-files`, with its body. */
    async evidenceStep(idempotencyKey: string, entityId: string, evidenceId: string, step: string, body?: unknown): Promise<Evidence> {
      return (await post<{evidence: Evidence}>(cimaEntityPath(entityId, API_SUB_ROUTE.evidence, segment(evidenceId), step), idempotencyKey, body)).evidence;
    },
    /** [95] A single-use link, for the signed-in person, to download one version's file (the current one without `version`). */
    async createEvidenceDownloadLink(entityId: string, evidenceId: string, version?: number): Promise<{url: string; expiresAt: string; version: number}> {
      const path = cimaEntityPath(entityId, API_SUB_ROUTE.evidence, segment(evidenceId), API_SUB_ROUTE.downloadLinks);
      return (await post<{link: {url: string; expiresAt: string; version: number}}>(path, crypto.randomUUID(), {version})).link;
    },
    /** [95] The file behind a download link, passed on as it was answered, headers included. */
    async downloadEvidence(url: string): Promise<Response> {
      if (!url.startsWith(`${API_ROUTES.cimaEntities}/`)) {
        throw new ApiError(HTTP_STATUS.notFound, 'Not found');
      }
      return request<Response>(HTTP_METHOD.get, url, {isRawAnswer: true});
    },
    /** [95] Scans the entity's files still waiting for their malware scan, when a scanner is set up. */
    async scanEvidence(entityId: string): Promise<{isScannerSetUp: boolean; scanned: number; clean: number; infected: number; failed: number; waiting: number}> {
      return (await post<{scan: {isScannerSetUp: boolean; scanned: number; clean: number; infected: number; failed: number; waiting: number}}>(cimaEntityPath(entityId, API_SUB_ROUTE.evidenceScans), crypto.randomUUID())).scan;
    },
    async setEvidenceRetention(idempotencyKey: string, entityId: string, input: {measure: RetentionMeasure; retentionMonths: number}): Promise<RetentionPeriod[]> {
      return (await post<{retention: RetentionPeriod[]}>(cimaEntityPath(entityId, API_SUB_ROUTE.evidenceRetention), idempotencyKey, input)).retention;
    },
    async listFindings(entityId: string): Promise<Finding[]> {
      return (await get<{findings: Finding[]}>(cimaEntityPath(entityId, API_SUB_ROUTE.findings))).findings;
    },
    async openFinding(idempotencyKey: string, entityId: string, input: FindingInput): Promise<Finding> {
      return (await post<{finding: Finding}>(cimaEntityPath(entityId, API_SUB_ROUTE.findings), idempotencyKey, input)).finding;
    },
    async updateFinding(idempotencyKey: string, entityId: string, findingId: string, input: FindingInput): Promise<Finding> {
      return (await patch<{finding: Finding}>(cimaEntityPath(entityId, API_SUB_ROUTE.findings, segment(findingId)), idempotencyKey, input)).finding;
    },
    /** [95] A step on one finding: `retests` (with the retest) or `close`. */
    async findingStep(idempotencyKey: string, entityId: string, findingId: string, step: string, body?: unknown): Promise<Finding> {
      return (await post<{finding: Finding}>(cimaEntityPath(entityId, API_SUB_ROUTE.findings, segment(findingId), step), idempotencyKey, body)).finding;
    },
    /** [101] The entity's assessment schedule, its annual self-assessments and its board's decisions and actions. */
    async getAssessmentRegister(entityId: string): Promise<AssessmentRegister> {
      return (await get<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.assessments))).register;
    },
    async setAssessmentSchedule(idempotencyKey: string, entityId: string, input: AssessmentScheduleInput): Promise<AssessmentRegister> {
      return (await post<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.assessmentSchedule), idempotencyKey, input)).register;
    },
    async startAssessment(idempotencyKey: string, entityId: string): Promise<AssessmentRegister> {
      return (await post<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.assessments), idempotencyKey)).register;
    },
    async updateAssessment(idempotencyKey: string, entityId: string, assessmentId: string, input: AssessmentInput): Promise<AssessmentRegister> {
      return (await patch<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.assessments, segment(assessmentId)), idempotencyKey, input)).register;
    },
    async attestControl(idempotencyKey: string, entityId: string, assessmentId: string, input: AttestationInput): Promise<AssessmentRegister> {
      return (await post<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.assessments, segment(assessmentId), API_SUB_ROUTE.attestations), idempotencyKey, input)).register;
    },
    /** `step`: submit, return (with a note) or approve. */
    async assessmentStep(idempotencyKey: string, entityId: string, assessmentId: string, step: string, body?: unknown): Promise<AssessmentRegister> {
      return (await post<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.assessments, segment(assessmentId), step), idempotencyKey, body)).register;
    },
    async recordBoardDecision(idempotencyKey: string, entityId: string, input: BoardDecisionInput): Promise<AssessmentRegister> {
      return (await post<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.boardDecisions), idempotencyKey, input)).register;
    },
    async addBoardAction(idempotencyKey: string, entityId: string, decisionId: string, input: BoardActionInput): Promise<AssessmentRegister> {
      return (await post<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.boardDecisions, segment(decisionId), API_SUB_ROUTE.actions), idempotencyKey, input)).register;
    },
    /** `step`: complete (with an optional note) or verify. */
    async boardActionStep(idempotencyKey: string, entityId: string, actionId: string, step: string, body?: unknown): Promise<AssessmentRegister> {
      return (await post<{register: AssessmentRegister}>(cimaEntityPath(entityId, API_SUB_ROUTE.boardActions, segment(actionId), step), idempotencyKey, body)).register;
    },
    /** [103] The entity's technical security evidence: its tasks, imported outside results and critical dependency notices. */
    async getSecurityOverview(entityId: string): Promise<SecurityOverview> {
      return get<SecurityOverview>(cimaEntityPath(entityId, API_SUB_ROUTE.security));
    },
    async setUpSecurityTasks(idempotencyKey: string, entityId: string): Promise<SecurityTask[]> {
      return (await post<{tasks: SecurityTask[]}>(cimaEntityPath(entityId, API_SUB_ROUTE.security, API_SUB_ROUTE.tasks), idempotencyKey)).tasks;
    },
    async updateSecurityTask(idempotencyKey: string, entityId: string, taskId: string, input: SecurityTaskInput): Promise<SecurityTask> {
      return (await patch<{task: SecurityTask}>(cimaEntityPath(entityId, API_SUB_ROUTE.security, API_SUB_ROUTE.tasks, segment(taskId)), idempotencyKey, input)).task;
    },
    async approveSecurityCadence(idempotencyKey: string, entityId: string, taskId: string): Promise<SecurityTask> {
      return (await post<{task: SecurityTask}>(cimaEntityPath(entityId, API_SUB_ROUTE.security, API_SUB_ROUTE.tasks, segment(taskId), API_SUB_ROUTE.approve), idempotencyKey)).task;
    },
    /** [103] What a results CSV import would do with each row; writes nothing. */
    async dryRunSecurityImport(entityId: string, csv: string): Promise<SecurityImportPlan> {
      const path = cimaEntityPath(entityId, API_SUB_ROUTE.security, API_SUB_ROUTE.results, API_SUB_ROUTE.import, API_SUB_ROUTE.dryRun);
      return (await request<{plan: SecurityImportPlan}>(HTTP_METHOD.post, path, {text: csv})).plan;
    },
    /** [103] Applies the dry run's plan; refused (400) if the file or the register changed since, or a row has an error. */
    async importSecurityResults(idempotencyKey: string, entityId: string, csv: string, planHash: string): Promise<AppImportCounts> {
      const path = `${cimaEntityPath(entityId, API_SUB_ROUTE.security, API_SUB_ROUTE.results, API_SUB_ROUTE.import)}?${new URLSearchParams({[API_QUERY.planHash]: planHash})}`;
      return (await request<{import: AppImportCounts}>(HTTP_METHOD.post, path, {idempotencyKey, text: csv})).import;
    },
    /** [93] The CIMA legal entities the signed-in person can see (every one for an Admin). */
    async listLegalEntities(): Promise<LegalEntity[]> {
      return (await get<{entities: LegalEntity[]}>(API_ROUTES.cimaEntities)).entities;
    },
    async getLegalEntity(id: string): Promise<LegalEntity> {
      return (await get<{entity: LegalEntity}>(`${API_ROUTES.cimaEntities}/${segment(id)}`)).entity;
    },
    async createLegalEntity(idempotencyKey: string, input: LegalEntityInput): Promise<LegalEntity> {
      return (await post<{entity: LegalEntity}>(API_ROUTES.cimaEntities, idempotencyKey, input)).entity;
    },
    async updateLegalEntity(idempotencyKey: string, id: string, input: Omit<LegalEntityInput, 'complianceOwnerUserId'>): Promise<LegalEntity> {
      return (await patch<{entity: LegalEntity}>(`${API_ROUTES.cimaEntities}/${segment(id)}`, idempotencyKey, input)).entity;
    },
    async archiveLegalEntity(idempotencyKey: string, id: string): Promise<LegalEntity> {
      return (await post<{entity: LegalEntity}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.archive}`, idempotencyKey)).entity;
    },
    async listEntityRoles(id: string): Promise<EntityRoleGrant[]> {
      return (await get<{roles: EntityRoleGrant[]}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.roles}`)).roles;
    },
    async grantEntityRole(idempotencyKey: string, id: string, input: {userId: string; role: EntityRole}): Promise<EntityRoleGrant> {
      return (await post<{role: EntityRoleGrant}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.roles}`, idempotencyKey, input)).role;
    },
    async removeEntityRole(idempotencyKey: string, id: string, roleId: string): Promise<EntityRoleGrant> {
      return (await post<{role: EntityRoleGrant}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.roles}/${segment(roleId)}/${API_SUB_ROUTE.remove}`, idempotencyKey)).role;
    },
    /** [99] A legal entity's risk register and risk policy. */
    async getRiskRegister(id: string): Promise<RiskRegister> {
      return get<RiskRegister>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.risks}`);
    },
    async createRisk(idempotencyKey: string, id: string, input: RiskInput): Promise<RiskDetail> {
      return (await post<{risk: RiskDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.risks}`, idempotencyKey, input)).risk;
    },
    async updateRisk(idempotencyKey: string, id: string, riskId: string, input: Partial<RiskInput>): Promise<RiskDetail> {
      return (await patch<{risk: RiskDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.risks}/${segment(riskId)}`, idempotencyKey, input)).risk;
    },
    async approveRisk(idempotencyKey: string, id: string, riskId: string): Promise<RiskDetail> {
      return (await post<{risk: RiskDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.risks}/${segment(riskId)}/${API_SUB_ROUTE.approve}`, idempotencyKey)).risk;
    },
    async updateRiskPolicy(idempotencyKey: string, id: string, input: Partial<RiskPolicyInput>): Promise<RiskPolicy> {
      return (await patch<{policy: RiskPolicy}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.riskPolicy}`, idempotencyKey, input)).policy;
    },
    /** [99] Due diligence on an arrangement: one area recorded, the review, and exceptions to it. */
    async recordDueDiligenceCheck(idempotencyKey: string, id: string, arrangementId: string, input: DueDiligenceCheckInput): Promise<Arrangement> {
      return (await patch<{arrangement: Arrangement}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.arrangements}/${segment(arrangementId)}/${API_SUB_ROUTE.dueDiligence}`, idempotencyKey, input)).arrangement;
    },
    async reviewDueDiligence(idempotencyKey: string, id: string, arrangementId: string): Promise<Arrangement> {
      return (await post<{arrangement: Arrangement}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.arrangements}/${segment(arrangementId)}/${API_SUB_ROUTE.dueDiligence}/${API_SUB_ROUTE.review}`, idempotencyKey)).arrangement;
    },
    async requestDueDiligenceException(idempotencyKey: string, id: string, arrangementId: string, input: {reason: string; expiresOn: string | null}): Promise<Arrangement> {
      return (await post<{arrangement: Arrangement}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.arrangements}/${segment(arrangementId)}/${API_SUB_ROUTE.exceptions}`, idempotencyKey, input)).arrangement;
    },
    async approveDueDiligenceException(idempotencyKey: string, id: string, arrangementId: string, exceptionId: string): Promise<Arrangement> {
      return (await post<{arrangement: Arrangement}>(
        `${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.arrangements}/${segment(arrangementId)}/${API_SUB_ROUTE.exceptions}/${segment(exceptionId)}/${API_SUB_ROUTE.approve}`,
        idempotencyKey,
      )).arrangement;
    },
    /** [97] A legal entity's providers, the concentration view and the register's suggestions. */
    async getProviderRegister(id: string): Promise<ProviderRegister> {
      return get<ProviderRegister>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.providers}`);
    },
    async getProvider(id: string, providerId: string): Promise<CimaProviderDetail> {
      return (await get<{provider: CimaProviderDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.providers}/${segment(providerId)}`)).provider;
    },
    async createProvider(idempotencyKey: string, id: string, input: ProviderInput): Promise<CimaProviderDetail> {
      return (await post<{provider: CimaProviderDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.providers}`, idempotencyKey, input)).provider;
    },
    async updateProvider(idempotencyKey: string, id: string, providerId: string, input: ProviderInput): Promise<CimaProviderDetail> {
      return (await patch<{provider: CimaProviderDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.providers}/${segment(providerId)}`, idempotencyKey, input)).provider;
    },
    async linkProviderApps(idempotencyKey: string, id: string, providerId: string, appIds: string[]): Promise<CimaProviderDetail> {
      return (await post<{provider: CimaProviderDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.providers}/${segment(providerId)}/${API_SUB_ROUTE.providerApps}`, idempotencyKey, {appIds})).provider;
    },
    async createArrangement(idempotencyKey: string, id: string, providerId: string, input: ArrangementInput): Promise<Arrangement> {
      return (await post<{arrangement: Arrangement}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.providers}/${segment(providerId)}/${API_SUB_ROUTE.arrangements}`, idempotencyKey, input)).arrangement;
    },
    async updateArrangement(idempotencyKey: string, id: string, arrangementId: string, input: Partial<ArrangementInput>): Promise<Arrangement> {
      return (await patch<{arrangement: Arrangement}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.arrangements}/${segment(arrangementId)}`, idempotencyKey, input)).arrangement;
    },
    async terminateArrangement(idempotencyKey: string, id: string, arrangementId: string, input: {terminatedOn: string | null; exitEvidence: string | null; dataReturnEvidence: string | null}): Promise<Arrangement> {
      return (await post<{arrangement: Arrangement}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.arrangements}/${segment(arrangementId)}/${API_SUB_ROUTE.terminate}`, idempotencyKey, input)).arrangement;
    },
    /** [97] The outsourcing register as CSV text. */
    /** [98] A legal entity's contract agreements, soonest notice deadline first, and its reminder offsets. */
    async getContractRegister(id: string): Promise<ContractRegister> {
      return get<ContractRegister>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.agreements}`);
    },
    async getAgreement(id: string, agreementId: string): Promise<CimaAgreementDetail> {
      return (await get<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.agreements}/${segment(agreementId)}`)).agreement;
    },
    async createAgreement(idempotencyKey: string, id: string, input: AgreementInput): Promise<CimaAgreementDetail> {
      return (await post<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.agreements}`, idempotencyKey, input)).agreement;
    },
    async updateAgreement(idempotencyKey: string, id: string, agreementId: string, input: AgreementInput): Promise<CimaAgreementDetail> {
      return (await patch<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.agreements}/${segment(agreementId)}`, idempotencyKey, input)).agreement;
    },
    /** [98] A new version of the terms, with a fresh clause checklist; what is left out is kept from the current one. */
    async addAgreementVersion(idempotencyKey: string, id: string, agreementId: string, input: Partial<AgreementTerms>): Promise<CimaAgreementDetail> {
      return (await post<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.agreements}/${segment(agreementId)}/${API_SUB_ROUTE.versions}`, idempotencyKey, input)).agreement;
    },
    async addObligation(idempotencyKey: string, id: string, agreementId: string, input: ObligationInput): Promise<CimaAgreementDetail> {
      return (await post<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.agreements}/${segment(agreementId)}/${API_SUB_ROUTE.obligations}`, idempotencyKey, input)).agreement;
    },
    async updateObligation(idempotencyKey: string, id: string, obligationId: string, input: ObligationInput): Promise<CimaAgreementDetail> {
      return (await patch<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.obligations}/${segment(obligationId)}`, idempotencyKey, input)).agreement;
    },
    async recordClause(idempotencyKey: string, id: string, clauseId: string, input: ClauseInput): Promise<CimaAgreementDetail> {
      return (await patch<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.clauses}/${segment(clauseId)}`, idempotencyKey, input)).agreement;
    },
    /** [98] A signed-in person, not the one who recorded it, approves a clause's reading. */
    async approveClause(idempotencyKey: string, id: string, clauseId: string): Promise<CimaAgreementDetail> {
      return (await post<{agreement: CimaAgreementDetail}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.clauses}/${segment(clauseId)}/${API_SUB_ROUTE.approve}`, idempotencyKey, {})).agreement;
    },
    /** [102] The entity's CIMA calendar, its reminder offsets and latest deliveries. */
    async getCalendar(entityId: string): Promise<CimaCalendar> {
      return (await get<{calendar: CimaCalendar}>(cimaEntityPath(entityId, API_SUB_ROUTE.calendar))).calendar;
    },
    async setCalendarReminders(idempotencyKey: string, entityId: string, offsetDays: number[]): Promise<ContractReminders> {
      return (await patch<{reminders: ContractReminders}>(cimaEntityPath(entityId, API_SUB_ROUTE.calendar, API_SUB_ROUTE.reminders), idempotencyKey, {offsetDays})).reminders;
    },
    async retryCalendarDelivery(idempotencyKey: string, entityId: string, deliveryId: string): Promise<CimaCalendarDelivery> {
      return (await post<{delivery: CimaCalendarDelivery}>(cimaEntityPath(entityId, API_SUB_ROUTE.calendar, API_SUB_ROUTE.deliveries, segment(deliveryId), API_SUB_ROUTE.retry), idempotencyKey)).delivery;
    },
    async setContractReminders(idempotencyKey: string, id: string, offsetDays: number[]): Promise<ContractReminders> {
      return (await patch<{reminders: ContractReminders}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.contractReminders}`, idempotencyKey, {offsetDays})).reminders;
    },
    /** [104] A legal entity's continuity plans, the exit tasks of its arrangements, and the critical apps and providers no plan covers. */
    /** [106] The nine inspection reports of the entity's current state. */
    async getReportSummaries(id: string): Promise<ReportSummaries> {
      return get<ReportSummaries>(cimaEntityPath(id, API_SUB_ROUTE.reports));
    },
    /** [106] One report as it will download: of the current state, or of a snapshot. */
    async previewReport(id: string, kind: CimaReportKind, snapshotId: string | null): Promise<ReportPreview> {
      const query = snapshotId ? `?${new URLSearchParams({[REPORT_DOWNLOAD_PARAM.snapshot]: snapshotId})}` : '';
      return get<ReportPreview>(`${cimaEntityPath(id, API_SUB_ROUTE.reports, segment(kind))}${query}`);
    },
    async listReportSnapshots(id: string): Promise<ReportSnapshot[]> {
      return (await get<{snapshots: ReportSnapshot[]}>(cimaEntityPath(id, API_SUB_ROUTE.reportSnapshots))).snapshots;
    },
    async generateReportSnapshot(idempotencyKey: string, id: string): Promise<ReportSnapshot> {
      return (await post<{snapshot: ReportSnapshot}>(cimaEntityPath(id, API_SUB_ROUTE.reportSnapshots), idempotencyKey)).snapshot;
    },
    async approveReportSnapshot(idempotencyKey: string, id: string, snapshotId: string): Promise<ReportSnapshot> {
      return (await post<{snapshot: ReportSnapshot}>(cimaEntityPath(id, API_SUB_ROUTE.reportSnapshots, segment(snapshotId), API_SUB_ROUTE.approve), idempotencyKey)).snapshot;
    },
    /** [106] A single-use link to one report or the bundle, for the signed-in person only. */
    async createReportLink(id: string, input: ReportLinkInput): Promise<{url: string; expiresAt: string; fileName: string}> {
      return (await post<{link: {url: string; expiresAt: string; fileName: string}}>(cimaEntityPath(id, API_SUB_ROUTE.reportLinks), crypto.randomUUID(), input)).link;
    },
    /** [106] The file behind a report download link, passed on as it was answered, headers included. */
    async downloadReport(url: string): Promise<Response> {
      if (!url.startsWith(`${API_ROUTES.cimaEntities}/`)) {
        throw new ApiError(HTTP_STATUS.notFound, 'Not found');
      }
      return request<Response>(HTTP_METHOD.get, url, {isRawAnswer: true});
    },
    async getContinuityRegister(id: string): Promise<ContinuityRegister> {
      return get<ContinuityRegister>(cimaEntityPath(id, API_SUB_ROUTE.continuityPlans));
    },
    async createContinuityPlan(idempotencyKey: string, id: string, input: ContinuityPlanInput): Promise<ContinuityPlan> {
      return (await post<{plan: ContinuityPlan}>(cimaEntityPath(id, API_SUB_ROUTE.continuityPlans), idempotencyKey, input)).plan;
    },
    async updateContinuityPlan(idempotencyKey: string, id: string, planId: string, input: ContinuityPlanInput): Promise<ContinuityPlan> {
      return (await patch<{plan: ContinuityPlan}>(cimaEntityPath(id, API_SUB_ROUTE.continuityPlans, segment(planId)), idempotencyKey, input)).plan;
    },
    async updatePlanProvider(idempotencyKey: string, id: string, planId: string, providerId: string, input: PlanProviderInput): Promise<ContinuityPlan> {
      return (await patch<{plan: ContinuityPlan}>(cimaEntityPath(id, API_SUB_ROUTE.continuityPlans, segment(planId), API_SUB_ROUTE.providers, segment(providerId)), idempotencyKey, input)).plan;
    },
    async scheduleExercise(idempotencyKey: string, id: string, planId: string, input: ExerciseInput): Promise<RecoveryExercise> {
      return (await post<{exercise: RecoveryExercise}>(cimaEntityPath(id, API_SUB_ROUTE.continuityPlans, segment(planId), API_SUB_ROUTE.exercises), idempotencyKey, input)).exercise;
    },
    /** [104] A signed-in person records how an exercise went, once. */
    async recordExerciseResult(idempotencyKey: string, id: string, exerciseId: string, input: ExerciseResultInput): Promise<RecoveryExercise> {
      return (await post<{exercise: RecoveryExercise}>(cimaEntityPath(id, API_SUB_ROUTE.exercises, segment(exerciseId), API_SUB_ROUTE.result), idempotencyKey, input)).exercise;
    },
    async addExitTask(idempotencyKey: string, id: string, arrangementId: string, input: ExitTaskInput): Promise<ExitTask> {
      return (await post<{exitTask: ExitTask}>(cimaEntityPath(id, API_SUB_ROUTE.arrangements, segment(arrangementId), API_SUB_ROUTE.exitTasks), idempotencyKey, input)).exitTask;
    },
    async completeExitTask(idempotencyKey: string, id: string, taskId: string, input: ExitTaskDoneInput): Promise<ExitTask> {
      return (await post<{exitTask: ExitTask}>(cimaEntityPath(id, API_SUB_ROUTE.exitTasks, segment(taskId), API_SUB_ROUTE.complete), idempotencyKey, input)).exitTask;
    },
    async exportProviders(id: string): Promise<string> {
      return request<string>(HTTP_METHOD.get, `${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.providers}/${API_SUB_ROUTE.export}`, {isTextAnswer: true});
    },
    /** [94] The entity's control packs, controls with their source and status, and readiness. */
    async listEntityControls(id: string): Promise<EntityControls> {
      return get<EntityControls>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.controls}`);
    },
    async loadControlPack(idempotencyKey: string, id: string, packKey: PackKey): Promise<ControlPack> {
      return (await post<{pack: ControlPack}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.packs}`, idempotencyKey, {packKey})).pack;
    },
    async reviewControlPack(idempotencyKey: string, id: string, packId: string, note: string): Promise<ControlPack> {
      return (await post<{pack: ControlPack}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.packs}/${segment(packId)}/${API_SUB_ROUTE.review}`, idempotencyKey, {note})).pack;
    },
    async publishControlPack(idempotencyKey: string, id: string, packId: string, markObligationsApplicable: boolean): Promise<ControlPack> {
      return (await post<{pack: ControlPack}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.packs}/${segment(packId)}/${API_SUB_ROUTE.publish}`, idempotencyKey, {markObligationsApplicable})).pack;
    },
    async updateEntityControl(idempotencyKey: string, id: string, controlId: string, input: EntityControlInput): Promise<EntityControl> {
      return (await patch<{control: EntityControl}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.controls}/${segment(controlId)}`, idempotencyKey, input)).control;
    },
    async approveEntityControl(idempotencyKey: string, id: string, controlId: string): Promise<EntityControl> {
      return (await post<{control: EntityControl}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.controls}/${segment(controlId)}/${API_SUB_ROUTE.approve}`, idempotencyKey)).control;
    },
    /** [96] The entity's asset register and its orphans. */
    async listEntityAssets(id: string): Promise<EntityAssetRegister> {
      return get<EntityAssetRegister>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.assets}`);
    },
    async linkEntityAsset(idempotencyKey: string, id: string, input: Partial<AssetFactsInput> & {appId: string}): Promise<EntityAsset> {
      return (await post<{asset: EntityAsset}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.assets}`, idempotencyKey, input)).asset;
    },
    async updateEntityAsset(idempotencyKey: string, id: string, assetId: string, input: Partial<AssetFactsInput>): Promise<EntityAsset> {
      return (await patch<{asset: EntityAsset}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.assets}/${segment(assetId)}`, idempotencyKey, input)).asset;
    },
    async removeEntityAsset(idempotencyKey: string, id: string, assetId: string): Promise<EntityAsset> {
      return (await post<{asset: EntityAsset}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.assets}/${segment(assetId)}/${API_SUB_ROUTE.remove}`, idempotencyKey)).asset;
    },
    async addAssetEvidence(idempotencyKey: string, id: string, assetId: string, input: {url: string; label: string}): Promise<EntityAsset> {
      return (await post<{asset: EntityAsset}>(`${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.assets}/${segment(assetId)}/${API_SUB_ROUTE.evidence}`, idempotencyKey, input)).asset;
    },
    /** [96] What an asset CSV import would do with each row; writes nothing. */
    async dryRunAssetImport(id: string, csv: string, onDuplicate: OnDuplicate): Promise<ImportPlan> {
      const query = new URLSearchParams({[API_QUERY.onDuplicate]: onDuplicate});
      const path = `${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.assets}/${API_SUB_ROUTE.import}/${API_SUB_ROUTE.dryRun}`;
      return (await request<{plan: ImportPlan}>(HTTP_METHOD.post, `${path}?${query}`, {text: csv})).plan;
    },
    /** [96] Saves the accepted rows without an error; refused (400) if the file or the register changed since the dry run. */
    async importAssets(idempotencyKey: string, id: string, csv: string, options: {onDuplicate: OnDuplicate; planHash: string; acceptedLines: number[]}): Promise<AppImportCounts> {
      const query = new URLSearchParams({[API_QUERY.onDuplicate]: options.onDuplicate, [API_QUERY.planHash]: options.planHash, [API_QUERY.accept]: options.acceptedLines.join(ASSET_IMPORT_ACCEPT_SEPARATOR)});
      const path = `${API_ROUTES.cimaEntities}/${segment(id)}/${API_SUB_ROUTE.assets}/${API_SUB_ROUTE.import}`;
      return (await request<{import: AppImportCounts}>(HTTP_METHOD.post, `${path}?${query}`, {idempotencyKey, text: csv})).import;
    },
    /** [90] The read-only share links that still work (Admin only). */
    async listShareLinks(): Promise<ShareLink[]> {
      return (await get<{shareLinks: ShareLink[]}>(API_ROUTES.shareLinks)).shareLinks;
    },
    async createShareLink(idempotencyKey: string, expiresInDays: number): Promise<ShareLink> {
      return (await post<{shareLink: ShareLink}>(API_ROUTES.shareLinks, idempotencyKey, {expiresInDays})).shareLink;
    },
    async revokeShareLink(idempotencyKey: string, id: string): Promise<ShareLink> {
      return (await post<{shareLink: ShareLink}>(`${API_ROUTES.shareLinks}/${segment(id)}/${API_SUB_ROUTE.revoke}`, idempotencyKey)).shareLink;
    },
    /** [90] The summary a share link opens, with no token; the visitor's address is passed on for the rate limit. */
    async sharedSummary(token: string, visitor: string | null): Promise<SharedSummary> {
      return (await request<{summary: SharedSummary}>(HTTP_METHOD.get, `${API_ROUTES.shared}/${encodeURIComponent(token)}`, {headers: visitorHeaders(visitor)})).summary;
    },
    async listInvitations(): Promise<Invitation[]> {
      return (await get<{invitations: Invitation[]}>(API_ROUTES.workspaceInvitations)).invitations;
    },
    /** [81] Leaves an invitation for the email; it becomes a membership when a verified account with that email signs in. */
    async inviteMember(idempotencyKey: string, input: InviteInput): Promise<Invitation> {
      return (await post<{invitation: Invitation}>(API_ROUTES.workspaceInvitations, idempotencyKey, input)).invitation;
    },
    async revokeInvitation(idempotencyKey: string, id: string): Promise<Invitation> {
      return (await post<{invitation: Invitation}>(`${API_ROUTES.workspaceInvitations}/${segment(id)}/${API_SUB_ROUTE.revoke}`, idempotencyKey)).invitation;
    },
    /** [59] Running agent sessions: an Admin sees everyone's, a Member their own. */
    async listAgentSessions(): Promise<AgentSession[]> {
      return (await get<{sessions: AgentSession[]}>(API_ROUTES.agentConnections)).sessions;
    },
    async revokeAgentSession(id: string): Promise<void> {
      return remove(`${API_ROUTES.agentConnections}/${segment(id)}`);
    },
    async listMonitoringSources(): Promise<MonitoringSource[]> {
      return (await get<{sources: MonitoringSource[]}>(API_ROUTES.monitoringSources)).sources;
    },
    /** [88] Every connected source, failing ones first (Admin only). */
    async listConnectedSources(): Promise<ConnectedSource[]> {
      return (await get<{sources: ConnectedSource[]}>(API_ROUTES.connectedSources)).sources;
    },
    /** [41] People who left and still have their name and email. */
    async listPeopleWhoLeft(): Promise<Person[]> {
      return (await get<{people: Person[]}>(`${API_ROUTES.people}?${new URLSearchParams({[API_QUERY.status]: PERSON_STATUS.left})}`)).people;
    },
    /** [140] Before a removal is confirmed: how many approved CIMA inspection report snapshots name the person and keep the name. */
    async removalPreview(id: string): Promise<{approvedReportSnapshots: number}> {
      return get<{approvedReportSnapshots: number}>(`${API_ROUTES.people}/${segment(id)}/${API_SUB_ROUTE.removePersonalData}`);
    },
    /** [41] Replaces a person's name and email; a repeat changes nothing, so no Idempotency-Key. */
    async removePersonalData(id: string): Promise<Person> {
      return (await request<{person: Person}>(HTTP_METHOD.post, `${API_ROUTES.people}/${segment(id)}/${API_SUB_ROUTE.removePersonalData}`)).person;
    },
    /** [41]/[55] Every record of the workspace as a ZIP stream; the caller passes the body through (no ArrayBuffer). */
    async exportWorkspace(): Promise<Response> {
      return request<Response>(HTTP_METHOD.get, API_ROUTES.workspaceExport, {isRawAnswer: true});
    },
    /** [86] The Azure connection (null when not connected), and whether a secret can be stored at all. */
    async getAzure(): Promise<{azure: AzureConnection | null; isKeySet: boolean}> {
      return get(API_ROUTES.azureSettings);
    },
    async connectAzure(idempotencyKey: string, input: {tenantId: string; clientId: string; clientSecret: string}): Promise<AzureConnection> {
      return (await post<{azure: AzureConnection}>(API_ROUTES.azureSettings, idempotencyKey, input)).azure;
    },
    async disconnectAzure(): Promise<void> {
      await remove(API_ROUTES.azureSettings);
    },
    async linkAzureResource(resourceId: string, appId: string): Promise<void> {
      await request(HTTP_METHOD.post, `${API_ROUTES.azureResources}/${encodeURIComponent(resourceId)}/link`, {body: {appId}});
    },
    async syncAzure(): Promise<{isOk: boolean; error: string | null}> {
      return (await request<{azure: {isOk: boolean; error: string | null}}>(HTTP_METHOD.post, API_ROUTES.azureSync)).azure;
    },
    async listSourceCredentials(): Promise<{credentials: SourceCredential[]; isKeySet: boolean}> {
      return get(API_ROUTES.sourceCredentials);
    },
    /** [42][53] Needs an Idempotency-Key: a repeat answers with the first credential (never the secret). */
    async addSourceCredential(idempotencyKey: string, input: {provider: SourceProvider; label: string; token: string; organization?: string; project?: string}): Promise<SourceCredential> {
      return (await post<{credential: SourceCredential}>(API_ROUTES.sourceCredentials, idempotencyKey, input)).credential;
    },
    async rotateSourceCredential(idempotencyKey: string, id: string, token: string): Promise<SourceCredential> {
      return (await post<{credential: SourceCredential}>(`${API_ROUTES.sourceCredentials}/${segment(id)}/${API_SUB_ROUTE.rotate}`, idempotencyKey, {token})).credential;
    },
    async revokeSourceCredential(idempotencyKey: string, id: string): Promise<SourceCredential> {
      return (await post<{credential: SourceCredential}>(`${API_ROUTES.sourceCredentials}/${segment(id)}/${API_SUB_ROUTE.revoke}`, idempotencyKey)).credential;
    },
    async getEntraConnection(): Promise<{connection: EntraConnection | null; isKeySet: boolean}> {
      return get(API_ROUTES.entraConnection);
    },
    /** [87] Needs an Idempotency-Key; the secret is never answered. */
    async connectEntra(idempotencyKey: string, input: {tenantId: string; clientId: string; clientSecret: string}): Promise<EntraConnection> {
      return (await post<{connection: EntraConnection}>(API_ROUTES.entraConnection, idempotencyKey, input)).connection;
    },
    async disconnectEntra(idempotencyKey: string): Promise<EntraConnection> {
      return (await post<{connection: EntraConnection}>(`${API_ROUTES.entraConnection}/${API_SUB_ROUTE.disconnect}`, idempotencyKey)).connection;
    },
    /** [84] The sources "Where are your apps?" offers, and the applications they found that wait to be added. */
    async getDiscovery(): Promise<Discovery> {
      return get<Discovery>(API_ROUTES.discovery);
    },
    /** [84] Reads every connected source; safe to repeat, so no Idempotency-Key. */
    async findApplications(): Promise<DiscoveryOutcome[]> {
      return (await request<{outcomes: DiscoveryOutcome[]}>(HTTP_METHOD.post, API_ROUTES.discoveryFind)).outcomes;
    },
    /** [84] Adds the ticked candidates in one go: all or nothing. */
    async addCandidates(idempotencyKey: string, items: {id: string; ownerId?: string}[]): Promise<{import: AppImportCounts; withoutRepository: AddedWithoutRepository[]}> {
      return post<{import: AppImportCounts; withoutRepository: AddedWithoutRepository[]}>(API_ROUTES.discoveryAdd, idempotencyKey, {items});
    },
    /** [84] Safe to repeat, so no Idempotency-Key. */
    async linkCandidate(candidateId: string, appId: string): Promise<void> {
      await request(HTTP_METHOD.post, `${API_ROUTES.discoveryCandidates}/${encodeURIComponent(candidateId)}/link`, {body: {appId}});
    },
    /** [87] Safe to repeat, so no Idempotency-Key. */
    async syncEntra(): Promise<EntraSync | null> {
      return (await request<{entra: EntraSync | null}>(HTTP_METHOD.post, API_ROUTES.entraSync)).entra;
    },
    async listRelationships(appId: string): Promise<RelationshipsOfApp> {
      return (await get<{relationships: RelationshipsOfApp}>(`${appPath(appId)}/${API_SUB_ROUTE.relationships}`)).relationships;
    },
    async addRelationship(idempotencyKey: string, appId: string, input: RelationshipInput): Promise<Relationship> {
      return (await post<{relationship: Relationship}>(`${appPath(appId)}/${API_SUB_ROUTE.relationships}`, idempotencyKey, input)).relationship;
    },
    async removeRelationship(appId: string, relationshipId: string): Promise<void> {
      await remove(`${appPath(appId)}/${API_SUB_ROUTE.relationships}/${segment(relationshipId)}`);
    },
    /** [79] Active access first, then the access marked removed. */
    async listAccess(appId: string): Promise<Access[]> {
      return (await get<{access: Access[]}>(`${appPath(appId)}/${API_SUB_ROUTE.access}`)).access;
    },
    async addAccess(idempotencyKey: string, appId: string, input: AccessInput): Promise<Access> {
      return (await post<{access: Access}>(`${appPath(appId)}/${API_SUB_ROUTE.access}`, idempotencyKey, input)).access;
    },
    async markAccessRemoved(idempotencyKey: string, appId: string, accessId: string, reason: string): Promise<Access> {
      return (await post<{access: Access}>(`${appPath(appId)}/${API_SUB_ROUTE.access}/${segment(accessId)}/${API_SUB_ROUTE.remove}`, idempotencyKey, {reason})).access;
    },
    async getFootprint(personId: string): Promise<Footprint> {
      return (await get<{footprint: Footprint}>(`${API_ROUTES.people}/${segment(personId)}/${API_SUB_ROUTE.footprint}`)).footprint;
    },
    async handOver(idempotencyKey: string, personId: string, input: HandOverInput): Promise<Footprint> {
      return (await post<{footprint: Footprint}>(`${API_ROUTES.people}/${segment(personId)}/${API_SUB_ROUTE.handOver}`, idempotencyKey, input)).footprint;
    },
    async listLeavers(): Promise<Leaver[]> {
      return (await get<{leavers: Leaver[]}>(API_ROUTES.leavers)).leavers;
    },
    /** [128] One page of the app's deploy reports, newest first; `before` is the page before's `nextCursor`. */
    async listDeployReports(appId: string, before?: string): Promise<DeployHistory> {
      const search = before ? `?${new URLSearchParams({[API_QUERY.before]: before})}` : '';
      return get<DeployHistory>(`${appPath(appId)}/${API_SUB_ROUTE.deployReports}${search}`);
    },
    /** [128] "Last deployed" for the application page's header. */
    async getLastDeployed(appId: string): Promise<LastDeployedSummary> {
      return get<LastDeployedSummary>(`${appPath(appId)}/${API_SUB_ROUTE.lastDeployed}`);
    },
    /** [45] Oldest first, as the API answers. */
    async getScoreHistory(appId: string): Promise<ScoreSnapshot[]> {
      return (await get<{snapshots: ScoreSnapshot[]}>(`${appPath(appId)}/${API_SUB_ROUTE.scoreHistory}`)).snapshots;
    },
    async exportPortfolio(): Promise<string> {
      return request<string>(HTTP_METHOD.get, API_ROUTES.portfolioReport, {isTextAnswer: true});
    },
    async getRepository(appId: string): Promise<Repository | null> {
      return (await get<{repository: Repository | null}>(`${appPath(appId)}/${API_SUB_ROUTE.repository}`)).repository;
    },
    /** [80] Fetch the icon from the website again; the outcome is on the app. */
    async refreshIcon(appId: string): Promise<AppDetail> {
      return (await request<{app: AppDetail}>(HTTP_METHOD.post, `${appPath(appId)}/${API_SUB_ROUTE.icon}/${API_SUB_ROUTE.refresh}`)).app;
    },
    async chooseInitials(appId: string): Promise<AppDetail> {
      return (await request<{app: AppDetail}>(HTTP_METHOD.post, `${appPath(appId)}/${API_SUB_ROUTE.icon}/${API_SUB_ROUTE.initials}`)).app;
    },
    /** [80] The stored icon as the API serves it (its bytes and headers), for the UI's own icon route. */
    async getAppIcon(appId: string): Promise<Response> {
      return request<Response>(HTTP_METHOD.get, `${appPath(appId)}/${API_SUB_ROUTE.icon}`, {isRawAnswer: true});
    },
    async getDigest(): Promise<DigestView> {
      return get<DigestView>(API_ROUTES.digestSettings);
    },
    /** [40] Sets values, and the dry run writes nothing, so neither sends an Idempotency-Key. */
    async updateDigest(input: Partial<DigestSettings>): Promise<DigestView> {
      return request<DigestView>(HTTP_METHOD.patch, API_ROUTES.digestSettings, {body: input});
    },
    async dryRunDigest(): Promise<DigestDryRun> {
      return (await request<{digest: DigestDryRun}>(HTTP_METHOD.post, `${API_ROUTES.digests}/${API_SUB_ROUTE.dryRun}`)).digest;
    },
    async getNotifications(): Promise<NotificationsView> {
      return get<NotificationsView>(API_ROUTES.notificationSettings);
    },
    async updateNotifications(idempotencyKey: string, input: Partial<Omit<NotificationSettings, 'dryRunAt'>>): Promise<NotificationsView> {
      return patch<NotificationsView>(API_ROUTES.notificationSettings, idempotencyKey, input);
    },
    async dryRunAlerts(idempotencyKey: string): Promise<PlannedEmail[]> {
      return (await post<{plan: PlannedEmail[]}>(`${API_ROUTES.noticeAlerts}/${API_SUB_ROUTE.dryRun}`, idempotencyKey)).plan;
    },
    async retryDelivery(idempotencyKey: string, id: string): Promise<AlertDelivery[]> {
      return (await post<{deliveries: AlertDelivery[]}>(`${API_ROUTES.noticeAlerts}/${API_SUB_ROUTE.deliveries}/${encodeURIComponent(id)}/${API_SUB_ROUTE.retry}`, idempotencyKey)).deliveries;
    },
    async getScoringSettings(): Promise<ScoringSettings> {
      return get<ScoringSettings>(API_ROUTES.scoringSettings);
    },
    async setScoringVersion(idempotencyKey: string, version: ScoringVersion, note: string): Promise<ScoringSettings> {
      return patch<ScoringSettings>(API_ROUTES.scoringSettings, idempotencyKey, {version, note});
    },
    async getNoticeSummaries(): Promise<boolean> {
      return (await get<{isEnabled: boolean}>(API_ROUTES.noticeSummarySettings)).isEnabled;
    },
    /** [46] Safe to repeat: the key is sent but not needed. */
    async setNoticeSummaries(idempotencyKey: string, isEnabled: boolean): Promise<boolean> {
      return (await patch<{isEnabled: boolean}>(API_ROUTES.noticeSummarySettings, idempotencyKey, {isEnabled})).isEnabled;
    },
    async listNotices(query: NoticeQuery = {}): Promise<Notice[]> {
      const search = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1])));
      const suffix = search.size ? `?${search}` : '';
      return (await get<{notices: Notice[]}>(`${API_ROUTES.notices}${suffix}`)).notices;
    },
    async enterNotice(idempotencyKey: string, input: EnteredNoticeInput): Promise<Notice> {
      return (await post<{notice: Notice}>(API_ROUTES.notices, idempotencyKey, input)).notice;
    },
    async linkNotice(idempotencyKey: string, noticeId: string, appIds: string[]): Promise<Notice> {
      return (await post<{notice: Notice}>(`${API_ROUTES.notices}/${segment(noticeId)}/${API_SUB_ROUTE.links}`, idempotencyKey, {appIds})).notice;
    },
    async changeMatchStatus(idempotencyKey: string, matchId: string, input: StatusChangeInput): Promise<NoticeMatch> {
      return (await post<{match: NoticeMatch}>(`${API_ROUTES.noticeMatches}/${segment(matchId)}/${API_SUB_ROUTE.status}`, idempotencyKey, input)).match;
    },
    async assignMatch(idempotencyKey: string, matchId: string, assigneeId: string | null): Promise<NoticeMatch> {
      return (await post<{match: NoticeMatch}>(`${API_ROUTES.noticeMatches}/${segment(matchId)}/${API_SUB_ROUTE.assign}`, idempotencyKey, {assigneeId})).match;
    },
    async undoMatch(idempotencyKey: string, matchId: string, target?: UndoTarget): Promise<NoticeMatch> {
      return (await post<{match: NoticeMatch}>(`${API_ROUTES.noticeMatches}/${segment(matchId)}/${API_SUB_ROUTE.undo}`, idempotencyKey, target)).match;
    },
    /** [39] What a CSV import would do with each row; writes nothing, so it sends no Idempotency-Key. */
    async dryRunAppImport(csv: string, onDuplicate: OnDuplicate): Promise<ImportPlan> {
      const query = new URLSearchParams({[API_QUERY.onDuplicate]: onDuplicate});
      return (await request<{plan: ImportPlan}>(HTTP_METHOD.post, `${API_ROUTES.appsImportDryRun}?${query}`, {text: csv})).plan;
    },
    /** [39] Applies the dry run's plan; refused (400) if the file or the register changed since. */
    async importApps(idempotencyKey: string, csv: string, onDuplicate: OnDuplicate, planHash: string): Promise<AppImportCounts> {
      const query = new URLSearchParams({[API_QUERY.onDuplicate]: onDuplicate, [API_QUERY.planHash]: planHash});
      return (await request<{import: AppImportCounts}>(HTTP_METHOD.post, `${API_ROUTES.appsImport}?${query}`, {idempotencyKey, text: csv})).import;
    },
    /** [39] The active applications as CSV text. */
    async exportApps(): Promise<string> {
      return request<string>(HTTP_METHOD.get, API_ROUTES.appsExport, {isTextAnswer: true});
    },
    async getOnboarding(): Promise<Onboarding> {
      return (await get<{onboarding: Onboarding}>(API_ROUTES.onboarding)).onboarding;
    },
    /** [38] Safe to repeat, so these send no Idempotency-Key. */
    async dismissChecklist(): Promise<Onboarding> {
      return (await request<{onboarding: Onboarding}>(HTTP_METHOD.post, API_ROUTES.onboardingDismiss)).onboarding;
    },
    async loadDemoData(): Promise<Onboarding> {
      return (await request<{onboarding: Onboarding}>(HTTP_METHOD.post, API_ROUTES.demoData)).onboarding;
    },
    async removeDemoData(): Promise<{onboarding: Onboarding; removed: {apps: number; people: number; notices: number; legalEntities: number}}> {
      return request(HTTP_METHOD.delete, API_ROUTES.demoData);
    },
    async governanceHistory(query: HistoryApiQuery): Promise<HistoryPage> {
      const search = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1])));
      return (await get<{history: HistoryPage}>(`${API_ROUTES.governanceHistory}${search.size ? `?${search}` : ''}`)).history;
    },
    async listAuditEvents(query: {appId?: string; matchId?: string; limit?: number}): Promise<AuditEvent[]> {
      const search = new URLSearchParams(
        Object.entries(query).filter((entry) => entry[1] !== undefined).map(([name, value]) => [name, String(value)]),
      );
      return (await get<{events: AuditEvent[]}>(`${API_ROUTES.auditEvents}?${search}`)).events;
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/**
 * The client the UI server uses: it acts as the signed-in user ([37]), sending the session token
 * from their httpOnly cookie on each request. No cookie means no token: the API answers 401.
 */
export function apiClient(): ApiClient {
  const baseUrl = process.env[ENV.appUrl];
  if (!baseUrl) {
    throw new Error(`${ENV.appUrl} must be set for the UI to reach the API`);
  }
  return createApiClient({baseUrl, apiKey: sessionToken, onUnauthorized: toSignIn});
}

/** An ended or missing session, on any page or form: sign in again. */
async function toSignIn(): Promise<void> {
  redirect(ROUTES.signIn);
}

/**
 * [82] For signing out: the session token from the cookie, and no redirect when the session has already ended, so the
 * caller still goes on (with Cognito, to its sign-out).
 */
export function signOutApiClient(): ApiClient {
  const baseUrl = process.env[ENV.appUrl];
  if (!baseUrl) {
    throw new Error(`${ENV.appUrl} must be set for the UI to reach the API`);
  }
  return createApiClient({baseUrl, apiKey: sessionToken});
}

/** [37] For signing in and first-run setup, before there is a session: no token at all. */
export function publicApiClient(): ApiClient {
  const baseUrl = process.env[ENV.appUrl];
  if (!baseUrl) {
    throw new Error(`${ENV.appUrl} must be set for the UI to reach the API`);
  }
  return createApiClient({baseUrl, apiKey: ''});
}

/** The signed-in user's session token, from the request's cookie (server side only). */
async function sessionToken(): Promise<string> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? '';
}
