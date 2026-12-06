import {
  ADVISORY_SEVERITY,
  APP_CRITICALITIES,
  APP_CRITICALITY,
  APP_ENVIRONMENT,
  APP_ENVIRONMENTS,
  APP_HEALTH_FILTER,
  APP_KINDS,
  APP_LIST_SORT,
  AUDIT_ACTION,
  CONTRACT_DECISION,
  MATCH_CONFIDENCE,
  MATCH_STATUS,
  NOTICE_CATEGORY,
  NOTICE_URGENCY,
  NOTICE_SEVERITY,
  CENTS_PER_UNIT,
  DEPENDENCY_CHECK_ERROR,
  FILTER_ALL,
  HEALTH_ATTENTION_BELOW,
  HEALTH_DIMENSION,
  HEALTH_STATUS,
  ICON_FAILURE,
  type IconFailure,
  type AdvisorySeverity,
  type AppCriticality,
  type AppEnvironment,
  type AppKind,
  type AppListSort,
  type AuditAction,
  type ContractDecision,
  type MatchConfidence,
  type MatchStatus,
  type NoticeCategory,
  type NoticeUrgency,
  type NoticeSeverity,
  type DependencyCheckError,
  type HealthDimension,
  type HealthStatus,
} from "@/lib/constants";

/** User-facing labels for the values the API uses. */

export const KIND_LABEL: Record<AppKind, string> = {
  saas: "SaaS (bought)",
  in_house: "In-house",
  citizen_built: "Citizen-built",
  vendor_service: "Vendor service",
  infrastructure: "Infrastructure",
  physical: "Physical asset",
  interface: "Interface",
};

export const KIND_OPTIONS = APP_KINDS.map((kind) => ({
  value: kind,
  label: KIND_LABEL[kind],
}));

export const CRITICALITY_LABEL: Record<AppCriticality, string> = {
  [APP_CRITICALITY.low]: "Low",
  [APP_CRITICALITY.medium]: "Medium",
  [APP_CRITICALITY.high]: "High",
  [APP_CRITICALITY.critical]: "Critical",
};

export const CRITICALITY_OPTIONS = APP_CRITICALITIES.map((criticality) => ({
  value: criticality,
  label: CRITICALITY_LABEL[criticality],
}));

export const ENVIRONMENT_LABEL: Record<AppEnvironment, string> = {
  [APP_ENVIRONMENT.production]: "Production",
  [APP_ENVIRONMENT.staging]: "Staging",
  [APP_ENVIRONMENT.development]: "Development",
  [APP_ENVIRONMENT.other]: "Other",
};

export const ENVIRONMENT_OPTIONS = APP_ENVIRONMENTS.map((environment) => ({
  value: environment,
  label: ENVIRONMENT_LABEL[environment],
}));

export const NOTICE_SEVERITY_LABEL: Record<NoticeSeverity, string> = {
  [NOTICE_SEVERITY.critical]: "Critical",
  [NOTICE_SEVERITY.high]: "High",
  [NOTICE_SEVERITY.medium]: "Medium",
  [NOTICE_SEVERITY.low]: "Low",
  [NOTICE_SEVERITY.unknown]: "Unrated",
};

/** Badge colour per severity; the label always carries the meaning too (spec §6). */
/** [77] As the approved mockups: Critical is the one solid red pill; High is the tinted red. */
export const NOTICE_SEVERITY_VARIANT: Record<NoticeSeverity, "error" | "red" | "yellow" | "gray" | "blue"> = {
  [NOTICE_SEVERITY.critical]: "error",
  [NOTICE_SEVERITY.high]: "red",
  [NOTICE_SEVERITY.medium]: "yellow",
  [NOTICE_SEVERITY.low]: "blue",
  [NOTICE_SEVERITY.unknown]: "gray",
};

export const MATCH_STATUS_LABEL: Record<MatchStatus, string> = {
  [MATCH_STATUS.new]: "New",
  [MATCH_STATUS.reviewing]: "Reviewing",
  [MATCH_STATUS.snoozed]: "Snoozed",
  [MATCH_STATUS.handled]: "Handled",
};

export const NOTICE_CATEGORY_LABEL: Record<NoticeCategory, string> = {
  [NOTICE_CATEGORY.security]: "Security advisory",
  [NOTICE_CATEGORY.lifecycle]: "End of support",
  [NOTICE_CATEGORY.outage]: "Provider incident",
  [NOTICE_CATEGORY.licensing]: "Licensing",
  [NOTICE_CATEGORY.pricing]: "Pricing",
  [NOTICE_CATEGORY.deadline]: "Deadline",
};

/** [90] What a share link's public page says for a notice a person entered or recorded, in place of their own words. */
export const SHARED_NOTICE_WORDS: Record<NoticeCategory, string> = {
  [NOTICE_CATEGORY.security]: "Security advisory recorded by hand",
  [NOTICE_CATEGORY.lifecycle]: "End of support recorded by hand",
  [NOTICE_CATEGORY.outage]: "Provider incident recorded by hand",
  [NOTICE_CATEGORY.licensing]: "Licensing change entered by hand",
  [NOTICE_CATEGORY.pricing]: "Pricing change entered by hand",
  [NOTICE_CATEGORY.deadline]: "Licence renewal due: decide whether to renew",
};

/** [77] What kind of thing needs someone, as counted words ("2 security advisories · 1 renewal decision"): one and many. */
export const NOTICE_KIND_PHRASE: Record<NoticeCategory, [string, string]> = {
  [NOTICE_CATEGORY.security]: ["security advisory", "security advisories"],
  [NOTICE_CATEGORY.lifecycle]: ["end of support", "ends of support"],
  [NOTICE_CATEGORY.outage]: ["provider incident", "provider incidents"],
  [NOTICE_CATEGORY.licensing]: ["licensing notice", "licensing notices"],
  [NOTICE_CATEGORY.pricing]: ["pricing change", "pricing changes"],
  [NOTICE_CATEGORY.deadline]: ["renewal decision", "renewal decisions"],
};

export const MATCH_CONFIDENCE_LABEL: Record<MatchConfidence, string> = {
  [MATCH_CONFIDENCE.high]: "High confidence",
  [MATCH_CONFIDENCE.medium]: "Medium confidence",
  [MATCH_CONFIDENCE.low]: "Low confidence: may not affect this app",
};

/** How an audit event reads between "<who> " and what it was done to (a notice or an application), in activity lists. */
export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  [AUDIT_ACTION.noticeStatusChanged]: "changed the status of",
  [AUDIT_ACTION.noticeAssigned]: "changed the owner of",
  [AUDIT_ACTION.noticeStatusUndone]: "undid a status change on",
  [AUDIT_ACTION.noticeAssignmentUndone]: "undid an owner change on",
  [AUDIT_ACTION.noticeSnoozeEnded]: "ended the snooze on",
  [AUDIT_ACTION.noticeReopened]: "reopened",
  [AUDIT_ACTION.appArchived]: "archived",
  [AUDIT_ACTION.appUnarchived]: "unarchived",
  [AUDIT_ACTION.appAddedFromSource]: "added from what a source found:",
  [AUDIT_ACTION.scoringChanged]: "switched the health scoring of",
  [AUDIT_ACTION.noticeSummariesChanged]: "turned generated notice summaries",
  [AUDIT_ACTION.contractDecided]: "recorded a decision on the contract of",
  [AUDIT_ACTION.scoreChanged]: "recorded a score change on",
  [AUDIT_ACTION.notificationsChanged]: "changed the deadline reminders of",
  [AUDIT_ACTION.noticeEntered]: "entered",
  [AUDIT_ACTION.noticeLinked]: "linked",
  [AUDIT_ACTION.userAdded]: "gave a user access to",
  [AUDIT_ACTION.userRoleChanged]: "changed a user's role in",
  [AUDIT_ACTION.agentApproved]: "connected an AI agent:",
  [AUDIT_ACTION.agentRevoked]: "disconnected an AI agent:",
  [AUDIT_ACTION.agentChanged]: "saved a change through an AI agent:",
  [AUDIT_ACTION.userRemoved]: "removed a user from",
  [AUDIT_ACTION.userSignInLinked]: "linked their AWS Cognito sign-in in",
  [AUDIT_ACTION.userSignedUp]: "signed up with AWS Cognito and joined",
  [AUDIT_ACTION.userEmailChangeRefused]: "kept their old email (the new one belongs to another account) in",
  [AUDIT_ACTION.personDataRemoved]: "removed a person's name and email from",
  [AUDIT_ACTION.workspaceExported]: "exported every record of",
  [AUDIT_ACTION.sourceCredentialChanged]: "changed a source token of",
  [AUDIT_ACTION.azureConnectionChanged]: 'changed the Azure connection of',
  [AUDIT_ACTION.relationshipAdded]: "recorded a relationship of",
  [AUDIT_ACTION.relationshipRemoved]: "removed a relationship of",
  [AUDIT_ACTION.repositoryLinked]: "linked the repository in the Code link of",
  [AUDIT_ACTION.accessAdded]: "recorded access to",
  [AUDIT_ACTION.accessRemoved]: "marked access removed on",
  [AUDIT_ACTION.notAffectedMarked]: 'marked',
  [AUDIT_ACTION.notAffectedWithdrawn]: 'withdrew the Not affected mark on',
  [AUDIT_ACTION.alertAcknowledged]: "acknowledged a deadline reminder for",
  [AUDIT_ACTION.alertRetried]: "retried a deadline reminder for",
  [AUDIT_ACTION.alertsDryRun]: "ran the deadline reminder dry run for",
  [AUDIT_ACTION.appOwnerChanged]: "changed the owner of",
  [AUDIT_ACTION.appBackupOwnerChanged]: "changed the backup owner of",
  [AUDIT_ACTION.noticeOpened]: "reported",
  [AUDIT_ACTION.noticeResolved]: "stopped reporting",
  [AUDIT_ACTION.workspaceCreated]: "created",
  [AUDIT_ACTION.workspaceRenamed]: "renamed",
  [AUDIT_ACTION.workspacePlanChanged]: "changed the plan of",
  [AUDIT_ACTION.invitationCreated]: "invited someone to",
  [AUDIT_ACTION.invitationRevoked]: "revoked an invitation to",
  [AUDIT_ACTION.invitationAccepted]: "accepted an invitation to",
  [AUDIT_ACTION.shareLinkCreated]: "made a read-only share link to",
  [AUDIT_ACTION.shareLinkRevoked]: "revoked a share link to",
  [AUDIT_ACTION.entityCreated]: "added the legal entity",
  [AUDIT_ACTION.entityChanged]: "changed the profile of",
  [AUDIT_ACTION.entityArchived]: "archived the legal entity",
  [AUDIT_ACTION.entityRoleGranted]: "gave someone a role on",
  [AUDIT_ACTION.entityRoleRemoved]: "removed someone's role on",
  [AUDIT_ACTION.providerAdded]: 'added the provider',
  [AUDIT_ACTION.providerChanged]: 'changed the provider',
  [AUDIT_ACTION.providerAppLinked]: 'linked an application to the provider',
  [AUDIT_ACTION.arrangementAdded]: 'added an arrangement with',
  [AUDIT_ACTION.arrangementChanged]: 'changed an arrangement with',
  [AUDIT_ACTION.arrangementTerminated]: 'terminated an arrangement with',
  [AUDIT_ACTION.riskAdded]: 'added a risk to',
  [AUDIT_ACTION.riskChanged]: 'changed a risk of',
  [AUDIT_ACTION.riskApproved]: 'approved a risk assessment of',
  [AUDIT_ACTION.riskPolicyChanged]: 'changed the risk policy of',
  [AUDIT_ACTION.dueDiligenceRecorded]: 'recorded due diligence on an arrangement with',
  [AUDIT_ACTION.dueDiligenceReviewed]: 'reviewed the due diligence on an arrangement with',
  [AUDIT_ACTION.dueDiligenceExceptionRequested]: 'asked for a due diligence exception on an arrangement with',
  [AUDIT_ACTION.dueDiligenceExceptionApproved]: 'approved a due diligence exception on an arrangement with',
  [AUDIT_ACTION.agreementAdded]: 'added the agreement',
  [AUDIT_ACTION.agreementChanged]: 'changed the agreement',
  [AUDIT_ACTION.agreementVersionAdded]: 'added a version of the agreement',
  [AUDIT_ACTION.clauseRecorded]: 'recorded a clause of the agreement',
  [AUDIT_ACTION.clauseApproved]: 'approved a clause of the agreement',
  [AUDIT_ACTION.obligationAdded]: 'added an obligation to the agreement',
  [AUDIT_ACTION.obligationChanged]: 'changed an obligation of the agreement',
  [AUDIT_ACTION.obligationMet]: 'recorded an obligation met for the agreement',
  [AUDIT_ACTION.contractRemindersChanged]: 'changed the contract reminders of',
  [AUDIT_ACTION.packLoaded]: 'loaded a control pack for',
  [AUDIT_ACTION.packReviewed]: 'reviewed the source mapping of a control pack for',
  [AUDIT_ACTION.packPublished]: 'published a control pack for',
  [AUDIT_ACTION.controlChanged]: 'changed a control of',
  [AUDIT_ACTION.controlApproved]: 'approved a control rationale for',
  [AUDIT_ACTION.entityAssetLinked]: "linked an asset to",
  [AUDIT_ACTION.entityAssetChanged]: "changed an asset of",
  [AUDIT_ACTION.entityAssetRemoved]: "removed an asset from",
  [AUDIT_ACTION.entityAssetEvidenceAdded]: "added evidence to an asset of",
  [AUDIT_ACTION.entityAssetsImported]: "imported assets into",
  [AUDIT_ACTION.incidentRecorded]: "recorded an incident on",
  [AUDIT_ACTION.incidentChanged]: "changed an incident on",
  [AUDIT_ACTION.incidentClassified]: "classified an incident on",
  [AUDIT_ACTION.incidentClosed]: "closed an incident on",
  [AUDIT_ACTION.incidentAlerted]: "raised the notification alert for an incident on",
  [AUDIT_ACTION.incidentCorrected]: "corrected an incident on",
  [AUDIT_ACTION.incidentChronologyAdded]: "added to an incident's chronology on",
  [AUDIT_ACTION.notificationDrafted]: "drafted a CIMA notification for",
  [AUDIT_ACTION.notificationExported]: "exported a CIMA notification for",
  [AUDIT_ACTION.notificationApproved]: "approved a CIMA notification for",
  [AUDIT_ACTION.notificationSent]: "recorded a CIMA notification as sent for",
  [AUDIT_ACTION.evidenceAdded]: "added evidence",
  [AUDIT_ACTION.evidenceChanged]: "changed evidence",
  [AUDIT_ACTION.evidenceReplaced]: "added a new version of evidence",
  [AUDIT_ACTION.evidenceReviewed]: "reviewed evidence",
  [AUDIT_ACTION.evidenceArchived]: "archived evidence",
  [AUDIT_ACTION.evidenceHoldChanged]: "changed the legal hold on evidence",
  [AUDIT_ACTION.evidenceFilesDeleted]: "deleted the stored files of evidence",
  [AUDIT_ACTION.evidenceScanned]: "recorded the malware scan of evidence",
  [AUDIT_ACTION.evidenceDownloaded]: "downloaded evidence",
  [AUDIT_ACTION.evidenceRetentionChanged]: "changed how long evidence is kept for",
  [AUDIT_ACTION.findingOpened]: "opened a finding",
  [AUDIT_ACTION.findingChanged]: "changed a finding",
  [AUDIT_ACTION.findingRetested]: "recorded a retest of a finding",
  [AUDIT_ACTION.findingClosed]: "closed a finding",
  [AUDIT_ACTION.assessmentScheduleSet]: "set the assessment schedule",
  [AUDIT_ACTION.assessmentStarted]: "started an annual assessment",
  [AUDIT_ACTION.assessmentChanged]: "changed an annual assessment",
  [AUDIT_ACTION.controlAttested]: "attested a control",
  [AUDIT_ACTION.assessmentSubmitted]: "submitted an annual assessment",
  [AUDIT_ACTION.assessmentReturned]: "returned an annual assessment to draft",
  [AUDIT_ACTION.assessmentApproved]: "approved an annual assessment",
  [AUDIT_ACTION.boardDecisionRecorded]: "recorded a board decision",
  [AUDIT_ACTION.boardActionAdded]: "added a board action",
  [AUDIT_ACTION.boardActionCompleted]: "completed a board action",
  [AUDIT_ACTION.boardActionVerified]: "verified a board action",
  [AUDIT_ACTION.continuityPlanAdded]: "added a continuity plan",
  [AUDIT_ACTION.continuityPlanChanged]: "changed a continuity plan",
  [AUDIT_ACTION.continuityProviderChanged]: "changed what a continuity plan records about a provider",
  [AUDIT_ACTION.exerciseScheduled]: "scheduled a recovery exercise",
  [AUDIT_ACTION.exerciseRecorded]: "recorded the result of a recovery exercise",
  [AUDIT_ACTION.exitTaskAdded]: "added an exit task",
  [AUDIT_ACTION.exitTaskCompleted]: "completed an exit task",
  [AUDIT_ACTION.calendarRemindersChanged]: 'changed the calendar reminders of',
  [AUDIT_ACTION.calendarReminderRetried]: 'retried a calendar reminder of',
  [AUDIT_ACTION.securityTasksSetUp]: "set up the technical security evidence tasks of",
  [AUDIT_ACTION.securityTaskChanged]: "changed a technical security evidence task",
  [AUDIT_ACTION.securityCadenceApproved]: "approved the policy cadence of a technical security evidence task",
  [AUDIT_ACTION.securityResultsImported]: "imported outside security results for",
  [AUDIT_ACTION.reportSnapshotGenerated]: "generated a report snapshot for",
  [AUDIT_ACTION.reportSnapshotApproved]: "approved a report snapshot for",
  [AUDIT_ACTION.reportExported]: "exported a report of",
};

/** [34] What was decided at a cancellation deadline. */
export const CONTRACT_DECISION_LABEL: Record<ContractDecision, string> = {
  [CONTRACT_DECISION.renew]: "Renew",
  [CONTRACT_DECISION.cancel]: "Cancel",
  [CONTRACT_DECISION.renegotiate]: "Renegotiate",
};

export const NO_BACKUP_OWNER = "No backup owner";
export const CRITICALITY_NOT_SET = "Not set";

export const APP_LIST_SORT_LABEL: Record<AppListSort, string> = {
  [APP_LIST_SORT.attention]: "Highest priority first",
  [APP_LIST_SORT.name]: "Name (A–Z)",
  [APP_LIST_SORT.health]: "Health (lowest)",
  [APP_LIST_SORT.deadline]: "Next date (soonest)",
};

const HEALTHY = "Healthy";
const NEEDS_ATTENTION = "Needs attention";
/** Nothing can be checked yet: a hosting row with no status (and no failed check), or an app with no health score. */
export const NOT_MONITORED = "Not monitored";

/** An app with no score because its checks failed before any answered (never "Not monitored"). */
export const CHECK_FAILED = "Check failed";

/** [80] Why the last fetch of an application's icon stored none, in words; the initials stay. */
export const ICON_FAILURE_WORDS: Record<IconFailure, string> = {
  [ICON_FAILURE.blockedAddress]: 'Could not get an icon from this site: its address is not a public web address.',
  [ICON_FAILURE.unreachable]: 'Could not get an icon from this site: it could not be reached in time.',
  [ICON_FAILURE.notFound]: 'Could not get an icon from this site: it names no icon that could be read.',
  [ICON_FAILURE.notAnImage]: 'Could not get an icon from this site: its icon is not a supported image, or is too large.',
  [ICON_FAILURE.tooManyRedirects]: 'Could not get an icon from this site: it redirected too many times.',
  [ICON_FAILURE.blockedPort]: 'Could not get an icon from this site: only the usual web ports (80 and 443) are used.',
};


/** [70] The Notices inbox's group headings. */
export const NOTICE_URGENCY_LABEL: Record<NoticeUrgency, string> = {
  [NOTICE_URGENCY.actNow]: "High priority",
  [NOTICE_URGENCY.dueSoon]: "Due soon",
  [NOTICE_URGENCY.toLookAt]: "To look at",
  [NOTICE_URGENCY.notOpen]: "Snoozed or handled",
};

export const HEALTH_FILTER_OPTIONS = [
  { value: FILTER_ALL, label: "All health" },
  // [69] Not "Needs attention": the list's view of that name also counts open notices, passed deadlines and failed checks.
  { value: APP_HEALTH_FILTER.attention, label: "Low or stale score" },
  { value: APP_HEALTH_FILTER.critical, label: "Critical" },
  { value: APP_HEALTH_FILTER.stale, label: "Data out of date" },
  { value: APP_HEALTH_FILTER.healthy, label: HEALTHY },
  { value: APP_HEALTH_FILTER.notMonitored, label: NOT_MONITORED },
];

/** What a health score is made of, shown where scores are explained. */
export const LIVE_DATA_NOTE =
  "Health scores come from dependency and hosting checks, plus contract deadlines and the licensing and pricing notices people enter.";
/** [36] Shown wherever licence or pricing health is: their coverage is manual (spec §10 item 32). */
export const MANUAL_COVERAGE =
  "Licensing and pricing are not monitored: no public source reports these changes. Only the notices people enter, and contract deadlines, count here.";

export const NO_SCORE_TITLE = "Insufficient data";
export const NO_SCORE_HINT =
  "Import a package.json or package-lock.json on an application's Dependencies tab, or add where it runs on its Hosting tab, to score it. A score appears once they have been checked.";
export const NOTHING_TO_CHECK = "Nothing recorded or checked yet";

/** Badge colours of the prototype's score and check pills. */
export type StatusVariant = "green" | "yellow" | "red" | "neutral";
export const HEALTH_STATUS_VARIANT: Record<HealthStatus, StatusVariant> = {
  [HEALTH_STATUS.ok]: "green",
  [HEALTH_STATUS.attention]: "yellow",
  [HEALTH_STATUS.critical]: "red",
  [HEALTH_STATUS.na]: "neutral",
  [HEALTH_STATUS.stale]: "neutral",
};

/** The prototype's check pills: "✓ OK", "! Attention", "! Critical". */
export const HEALTH_STATUS_LABEL: Record<HealthStatus, string> = {
  [HEALTH_STATUS.ok]: "✓ OK",
  [HEALTH_STATUS.attention]: "! Attention",
  [HEALTH_STATUS.critical]: "! Critical",
  [HEALTH_STATUS.na]: "—",
  [HEALTH_STATUS.stale]: "! Stale",
};

/** The badge under the big score on an application's page. */
export const healthVerdict = (score: number) =>
  score >= HEALTH_ATTENTION_BELOW ? HEALTHY : NEEDS_ATTENTION;


/** An advisory's severity in words, so a badge never says it by colour alone (spec §11). */
export const ADVISORY_SEVERITY_LABEL: Record<AdvisorySeverity, string> = {
  [ADVISORY_SEVERITY.critical]: "Critical",
  [ADVISORY_SEVERITY.high]: "High",
  [ADVISORY_SEVERITY.medium]: "Medium",
  [ADVISORY_SEVERITY.low]: "Low",
  [ADVISORY_SEVERITY.unknown]: "Unrated",
};

export const SEVERITY_VARIANT: Record<AdvisorySeverity, StatusVariant> = {
  critical: "red",
  high: "red",
  medium: "yellow",
  low: "neutral",
  unknown: "yellow",
};

export const CHECK_ERROR_LABEL: Record<DependencyCheckError, string> = {
  [DEPENDENCY_CHECK_ERROR.notFound]: "Not found in registry",
  [DEPENDENCY_CHECK_ERROR.unavailable]: "Check failed; will retry",
  [DEPENDENCY_CHECK_ERROR.invalidVersion]:
    "Version is a range; import package-lock.json for exact versions",
};
/** [132][133] Beside a dependency on a local folder, a workspace or a patched package: no registry or advisory source knows it. */
export const LOCAL_PACKAGE_NOTE = 'Local, workspace or patched package (link:, file:, portal:, workspace: or patch:): not checkable';
/** Why a dependency has no status when no check has failed: none has finished yet. */
/** Beside a looked-up end-of-support date whose version matched several releases. */
export const VERSION_NOT_EXACT = 'Version is not exact; using the earliest matching release';
export const NOT_CHECKED_YET = "Not checked yet";

/** A health dimension in a sentence ("Based on dependencies and hosting"). */
export const DIMENSION_NAME: Record<HealthDimension, string> = {
  [HEALTH_DIMENSION.dependencies]: "dependencies",
  [HEALTH_DIMENSION.hosting]: "hosting",
  [HEALTH_DIMENSION.licence]: "licence",
  [HEALTH_DIMENSION.pricing]: "pricing",
};

export const NOT_SET = "—";

/** Shows an optional value, or a dash. */
export const orDash = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === ""
    ? NOT_SET
    : String(value);

export function formatCost(
  costCents: number | null,
  billingCycle: string | null,
): string {
  if (costCents === null) {
    return NOT_SET;
  }
  const amount = (costCents / CENTS_PER_UNIT).toLocaleString("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return billingCycle ? `${amount} · ${billingCycle}` : amount;
}

/** [77] Applications: the word beside a critical score in a list row ("48 Critical"). */
export const CRITICAL_SCORE = "Critical";

/** [130] The change log's one line for a lockfile's indirect packages: "12 indirect packages changed". */
export function indirectChangeWords(count: string | null): string {
  return `${count} indirect ${Number(count) === 1 ? "package" : "packages"} changed`;
}

/** [134] Why a bun.lockb is not read, and how to make the bun.lock the register reads instead. */
export const BUN_BINARY_ADVICE = 'bun.lockb is binary: run `bun install --save-text-lockfile` to create bun.lock';
