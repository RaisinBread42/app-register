import Ajv2020 from 'ajv/dist/2020';
import {expect} from 'vitest';
import * as apiKeyRevoke from '@/app/api/api-keys/[id]/revoke/route';
import * as apiKeys from '@/app/api/api-keys/route';
import * as appArchive from '@/app/api/apps/[id]/archive/route';
import * as appUnarchive from '@/app/api/apps/[id]/unarchive/route';
import * as appContract from '@/app/api/apps/[id]/contract/route';
import * as appScoreHistory from '@/app/api/apps/[id]/score-history/route';
import * as appContractDecision from '@/app/api/apps/[id]/contract/decision/route';
import * as appDependency from '@/app/api/apps/[id]/dependencies/[dependencyId]/route';
import * as appDependencyImport from '@/app/api/apps/[id]/dependencies/import/route';
import * as appDependencyNotAffected from '@/app/api/apps/[id]/dependencies/[dependencyId]/not-affected/route';
import * as appDependencyNotAffectedWithdraw from '@/app/api/apps/[id]/dependencies/[dependencyId]/not-affected/withdraw/route';
import * as appDependencyRefresh from '@/app/api/apps/[id]/dependencies/refresh/route';
import * as appDependencies from '@/app/api/apps/[id]/dependencies/route';
import * as appIndirectPackages from '@/app/api/apps/[id]/indirect-packages/route';
import * as appIndirectNotAffected from '@/app/api/apps/[id]/indirect-packages/[packageId]/not-affected/route';
import * as appIndirectNotAffectedWithdraw from '@/app/api/apps/[id]/indirect-packages/[packageId]/not-affected/withdraw/route';
import * as appHostingEntry from '@/app/api/apps/[id]/hosting/[hostingId]/route';
import * as appHostingRefresh from '@/app/api/apps/[id]/hosting/refresh/route';
import * as appHosting from '@/app/api/apps/[id]/hosting/route';
import * as appById from '@/app/api/apps/[id]/route';
import * as appIcon from '@/app/api/apps/[id]/icon/route';
import * as appIconRefresh from '@/app/api/apps/[id]/icon/refresh/route';
import * as appIconInitials from '@/app/api/apps/[id]/icon/initials/route';
import * as apps from '@/app/api/apps/route';
import * as appsImport from '@/app/api/apps/import/route';
import * as appsImportDryRun from '@/app/api/apps/import/dry-run/route';
import * as appsExport from '@/app/api/apps/export/route';
import * as hostingCatalog from '@/app/api/hosting/catalog/route';
import * as monitoringDependencyRefresh from '@/app/api/monitoring/dependencies/refresh/route';
import * as monitoringHostingRefresh from '@/app/api/monitoring/hosting/refresh/route';
import * as monitoringRefresh from '@/app/api/monitoring/refresh/route';
import * as acknowledge from '@/app/api/notice-alerts/[id]/acknowledge/route';
import * as alerts from '@/app/api/notice-alerts/route';
import * as noticeAlertsSend from '@/app/api/notice-alerts/send/route';
import * as noticeAlertsDryRun from '@/app/api/notice-alerts/dry-run/route';
import * as deliveryRetry from '@/app/api/notice-alerts/deliveries/[id]/retry/route';
import * as notificationSettings from '@/app/api/settings/notifications/route';
import * as openapi from '@/app/api/openapi.json/route';
import * as healthScanner from '@/app/api/health/scanner/route';
import * as healthVersion from '@/app/api/health/version/route';
import * as personById from '@/app/api/people/[id]/route';
import * as people from '@/app/api/people/route';
import * as monitoringSources from '@/app/api/settings/monitoring-sources/route';
import * as connectedSources from '@/app/api/settings/connected-sources/route';
import * as scoringSettings from '@/app/api/settings/scoring/route';
import * as noticeById from '@/app/api/notices/[id]/route';
import * as noticeLinks from '@/app/api/notices/[id]/links/route';
import * as noticesRoute from '@/app/api/notices/route';
import * as sessionsRoute from '@/app/api/sessions/route';
import * as currentSession from '@/app/api/sessions/current/route';
import * as currentPassword from '@/app/api/sessions/current/password/route';
import * as cognitoSessions from '@/app/api/sessions/cognito/route';
import * as cognitoSignInInvitations from '@/app/api/sessions/cognito/invitations/route';
import * as setupRoute from '@/app/api/setup/route';
import * as stackChecksRoute from '@/app/api/stack-checks/route';
import * as stackCheckRoute from '@/app/api/stack-checks/[token]/route';
import * as stackCheckApplicationRoute from '@/app/api/stack-checks/[token]/application/route';
import * as usersRoute from '@/app/api/users/route';
import * as userById from '@/app/api/users/[id]/route';
import * as matchStatus from '@/app/api/notice-matches/[id]/status/route';
import * as matchAssign from '@/app/api/notice-matches/[id]/assign/route';
import * as matchUndo from '@/app/api/notice-matches/[id]/undo/route';
import * as auditEventsRoute from '@/app/api/audit-events/route';
import * as governanceHistoryRoute from '@/app/api/governance/history/route';
import * as onboardingRoute from '@/app/api/onboarding/route';
import * as onboardingDismissRoute from '@/app/api/onboarding/dismiss/route';
import * as demoDataRoute from '@/app/api/demo-data/route';
import * as digestSettingsRoute from '@/app/api/settings/digest/route';
import * as digestsDryRunRoute from '@/app/api/digests/dry-run/route';
import * as digestsSendRoute from '@/app/api/digests/send/route';
import * as workspaceExportRoute from '@/app/api/workspace/export/route';
import * as retentionRoute from '@/app/api/retention/apply/route';
import * as removePersonalDataRoute from '@/app/api/people/[id]/remove-personal-data/route';
import * as sourceCredentialsRoute from '@/app/api/settings/source-credentials/route';
import * as sourceCredentialRotateRoute from '@/app/api/settings/source-credentials/[id]/rotate/route';
import * as sourceCredentialRevokeRoute from '@/app/api/settings/source-credentials/[id]/revoke/route';
import * as sourceCredentialRepositoriesRoute from '@/app/api/settings/source-credentials/[id]/repositories/route';
import * as appRepositoryRoute from '@/app/api/apps/[id]/repository/route';
import * as appRepositorySyncRoute from '@/app/api/apps/[id]/repository/sync/route';
import * as sourcesSyncRoute from '@/app/api/sources/sync/route';
import * as entraSyncRoute from '@/app/api/sources/entra/sync/route';
import * as entraConnectionRoute from '@/app/api/settings/entra/route';
import * as entraDisconnectRoute from '@/app/api/settings/entra/disconnect/route';
import * as azureSettingsRoute from '@/app/api/settings/azure/route';
import * as azureSyncRoute from '@/app/api/sources/azure/sync/route';
import * as azureResourceLinkRoute from '@/app/api/settings/azure/resources/[id]/link/route';
import * as appRelationshipsRoute from '@/app/api/apps/[id]/relationships/route';
import * as appRelationshipRoute from '@/app/api/apps/[id]/relationships/[relationshipId]/route';
import * as appDeployReportsRoute from '@/app/api/apps/[id]/deploy-reports/route';
import * as appLastDeployedRoute from '@/app/api/apps/[id]/last-deployed/route';
import * as changesRoute from '@/app/api/changes/route';
import * as proposalDecisionRoute from '@/app/api/proposals/[id]/decision/route';
import * as discoveryRoute from '@/app/api/discovery/route';
import * as discoveryFindRoute from '@/app/api/discovery/find/route';
import * as discoveryAddRoute from '@/app/api/discovery/add/route';
import * as discoveryCandidateLinkRoute from '@/app/api/discovery/candidates/[id]/link/route';
import * as appAccessRoute from '@/app/api/apps/[id]/access/route';
import * as appAccessRemoveRoute from '@/app/api/apps/[id]/access/[accessId]/remove/route';
import * as accessImportRoute from '@/app/api/access/import/route';
import * as accessImportDryRunRoute from '@/app/api/access/import/dry-run/route';
import * as personFootprintRoute from '@/app/api/people/[id]/footprint/route';
import * as personHandOverRoute from '@/app/api/people/[id]/hand-over/route';
import * as leaversRoute from '@/app/api/leavers/route';
import * as portfolioReport from '@/app/api/reports/portfolio/route';
import * as noticeSummarySettings from '@/app/api/settings/notice-summaries/route';
import * as agentConnections from '@/app/api/agent-connections/route';
import * as agentConnectionToken from '@/app/api/agent-connections/token/route';
import * as agentConnection from '@/app/api/agent-connections/[id]/route';
import * as agentRequest from '@/app/api/agent-connections/requests/[code]/route';
import * as agentRequestDecision from '@/app/api/agent-connections/requests/[code]/decision/route';
import * as workspacesRoute from '@/app/api/workspaces/route';
import * as workspaceSwitchRoute from '@/app/api/workspaces/[id]/switch/route';
import * as invitationsRoute from '@/app/api/invitations/route';
import * as invitationAcceptRoute from '@/app/api/invitations/[id]/accept/route';
import * as workspaceRoute from '@/app/api/workspace/route';
import * as mcpRoute from '@/app/api/mcp/route';
import * as workspacePlanRoute from '@/app/api/workspace/plan/route';
import * as workspaceInvitationsRoute from '@/app/api/workspace/invitations/route';
import * as workspaceInvitationRevokeRoute from '@/app/api/workspace/invitations/[id]/revoke/route';
import * as shareLinksRoute from '@/app/api/share-links/route';
import * as shareLinkRevokeRoute from '@/app/api/share-links/[id]/revoke/route';
import * as sharedRoute from '@/app/api/shared/[token]/route';
import * as cimaEntitiesRoute from '@/app/api/cima/entities/route';
import * as cimaEntityRoute from '@/app/api/cima/entities/[id]/route';
import * as cimaEntityArchiveRoute from '@/app/api/cima/entities/[id]/archive/route';
import * as cimaEntityRolesRoute from '@/app/api/cima/entities/[id]/roles/route';
import * as cimaEntityRoleRemoveRoute from '@/app/api/cima/entities/[id]/roles/[roleId]/remove/route';
import * as cimaProvidersRoute from '@/app/api/cima/entities/[id]/providers/route';
import * as cimaProvidersExportRoute from '@/app/api/cima/entities/[id]/providers/export/route';
import * as cimaProviderRoute from '@/app/api/cima/entities/[id]/providers/[providerId]/route';
import * as cimaProviderAppsRoute from '@/app/api/cima/entities/[id]/providers/[providerId]/apps/route';
import * as cimaProviderArrangementsRoute from '@/app/api/cima/entities/[id]/providers/[providerId]/arrangements/route';
import * as cimaArrangementRoute from '@/app/api/cima/entities/[id]/arrangements/[arrangementId]/route';
import * as cimaArrangementTerminateRoute from '@/app/api/cima/entities/[id]/arrangements/[arrangementId]/terminate/route';
import * as cimaDueDiligenceRoute from '@/app/api/cima/entities/[id]/arrangements/[arrangementId]/due-diligence/route';
import * as cimaDueDiligenceReviewRoute from '@/app/api/cima/entities/[id]/arrangements/[arrangementId]/due-diligence/review/route';
import * as cimaExceptionsRoute from '@/app/api/cima/entities/[id]/arrangements/[arrangementId]/exceptions/route';
import * as cimaExceptionApproveRoute from '@/app/api/cima/entities/[id]/arrangements/[arrangementId]/exceptions/[exceptionId]/approve/route';
import * as cimaRisksRoute from '@/app/api/cima/entities/[id]/risks/route';
import * as cimaRiskRoute from '@/app/api/cima/entities/[id]/risks/[riskId]/route';
import * as cimaRiskApproveRoute from '@/app/api/cima/entities/[id]/risks/[riskId]/approve/route';
import * as cimaRiskPolicyRoute from '@/app/api/cima/entities/[id]/risk-policy/route';
import * as cimaAgreementsRoute from '@/app/api/cima/entities/[id]/agreements/route';
import * as cimaAgreementRoute from '@/app/api/cima/entities/[id]/agreements/[agreementId]/route';
import * as cimaAgreementVersionsRoute from '@/app/api/cima/entities/[id]/agreements/[agreementId]/versions/route';
import * as cimaAgreementObligationsRoute from '@/app/api/cima/entities/[id]/agreements/[agreementId]/obligations/route';
import * as cimaClauseRoute from '@/app/api/cima/entities/[id]/clauses/[clauseId]/route';
import * as cimaClauseApproveRoute from '@/app/api/cima/entities/[id]/clauses/[clauseId]/approve/route';
import * as cimaObligationRoute from '@/app/api/cima/entities/[id]/obligations/[obligationId]/route';
import * as cimaContractRemindersRoute from '@/app/api/cima/entities/[id]/contract-reminders/route';
import * as cimaCalendarRoute from '@/app/api/cima/entities/[id]/calendar/route';
import * as cimaCalendarRemindersRoute from '@/app/api/cima/entities/[id]/calendar/reminders/route';
import * as cimaCalendarRetryRoute from '@/app/api/cima/entities/[id]/calendar/deliveries/[deliveryId]/retry/route';
import * as cimaControlsRoute from '@/app/api/cima/entities/[id]/controls/route';
import * as cimaControlRoute from '@/app/api/cima/entities/[id]/controls/[controlId]/route';
import * as cimaControlApproveRoute from '@/app/api/cima/entities/[id]/controls/[controlId]/approve/route';
import * as cimaPacksRoute from '@/app/api/cima/entities/[id]/packs/route';
import * as cimaPackReviewRoute from '@/app/api/cima/entities/[id]/packs/[packId]/review/route';
import * as cimaPackPublishRoute from '@/app/api/cima/entities/[id]/packs/[packId]/publish/route';
import * as cimaAssetsRoute from '@/app/api/cima/entities/[id]/assets/route';
import * as cimaAssetRoute from '@/app/api/cima/entities/[id]/assets/[assetId]/route';
import * as cimaAssetRemoveRoute from '@/app/api/cima/entities/[id]/assets/[assetId]/remove/route';
import * as cimaAssetEvidenceRoute from '@/app/api/cima/entities/[id]/assets/[assetId]/evidence/route';
import * as cimaAssetImportRoute from '@/app/api/cima/entities/[id]/assets/import/route';
import * as cimaAssetImportDryRunRoute from '@/app/api/cima/entities/[id]/assets/import/dry-run/route';
import * as cimaIncidentsRoute from '@/app/api/cima/entities/[id]/incidents/route';
import * as cimaIncidentRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/route';
import * as cimaIncidentChronologyRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/chronology/route';
import * as cimaIncidentCorrectionsRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/corrections/route';
import * as cimaIncidentCloseRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/close/route';
import * as cimaIncidentNotificationsRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/notifications/route';
import * as cimaNotificationApproveRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/notifications/[notificationId]/approve/route';
import * as cimaNotificationSentRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/notifications/[notificationId]/sent/route';
import * as cimaNotificationExportRoute from '@/app/api/cima/entities/[id]/incidents/[incidentId]/notifications/[notificationId]/export/route';
import * as cimaEvidenceListRoute from '@/app/api/cima/entities/[id]/evidence/route';
import * as cimaEvidenceRoute from '@/app/api/cima/entities/[id]/evidence/[evidenceId]/route';
import * as cimaEvidenceVersionsRoute from '@/app/api/cima/entities/[id]/evidence/[evidenceId]/versions/route';
import * as cimaEvidenceReviewRoute from '@/app/api/cima/entities/[id]/evidence/[evidenceId]/review/route';
import * as cimaEvidenceArchiveRoute from '@/app/api/cima/entities/[id]/evidence/[evidenceId]/archive/route';
import * as cimaEvidenceLegalHoldRoute from '@/app/api/cima/entities/[id]/evidence/[evidenceId]/legal-hold/route';
import * as cimaEvidenceDeleteFilesRoute from '@/app/api/cima/entities/[id]/evidence/[evidenceId]/delete-files/route';
import * as cimaEvidenceDownloadLinksRoute from '@/app/api/cima/entities/[id]/evidence/[evidenceId]/download-links/route';
import * as cimaEvidenceDownloadRoute from '@/app/api/cima/entities/[id]/evidence-downloads/[token]/route';
import * as cimaEvidenceScansRoute from '@/app/api/cima/entities/[id]/evidence-scans/route';
import * as cimaEvidenceRetentionRoute from '@/app/api/cima/entities/[id]/evidence-retention/route';
import * as cimaFindingsRoute from '@/app/api/cima/entities/[id]/findings/route';
import * as cimaFindingRoute from '@/app/api/cima/entities/[id]/findings/[findingId]/route';
import * as cimaFindingRetestsRoute from '@/app/api/cima/entities/[id]/findings/[findingId]/retests/route';
import * as cimaFindingCloseRoute from '@/app/api/cima/entities/[id]/findings/[findingId]/close/route';
import * as cimaAssessmentsRoute from '@/app/api/cima/entities/[id]/assessments/route';
import * as cimaAssessmentRoute from '@/app/api/cima/entities/[id]/assessments/[assessmentId]/route';
import * as cimaAssessmentAttestationsRoute from '@/app/api/cima/entities/[id]/assessments/[assessmentId]/attestations/route';
import * as cimaAssessmentSubmitRoute from '@/app/api/cima/entities/[id]/assessments/[assessmentId]/submit/route';
import * as cimaAssessmentReturnRoute from '@/app/api/cima/entities/[id]/assessments/[assessmentId]/return/route';
import * as cimaAssessmentApproveRoute from '@/app/api/cima/entities/[id]/assessments/[assessmentId]/approve/route';
import * as cimaAssessmentScheduleRoute from '@/app/api/cima/entities/[id]/assessment-schedule/route';
import * as cimaBoardDecisionsRoute from '@/app/api/cima/entities/[id]/board-decisions/route';
import * as cimaBoardDecisionActionsRoute from '@/app/api/cima/entities/[id]/board-decisions/[decisionId]/actions/route';
import * as cimaBoardActionCompleteRoute from '@/app/api/cima/entities/[id]/board-actions/[actionId]/complete/route';
import * as cimaBoardActionVerifyRoute from '@/app/api/cima/entities/[id]/board-actions/[actionId]/verify/route';
import * as cimaSecurityRoute from '@/app/api/cima/entities/[id]/security/route';
import * as cimaSecurityTasksRoute from '@/app/api/cima/entities/[id]/security/tasks/route';
import * as cimaSecurityTaskRoute from '@/app/api/cima/entities/[id]/security/tasks/[taskId]/route';
import * as cimaSecurityTaskApproveRoute from '@/app/api/cima/entities/[id]/security/tasks/[taskId]/approve/route';
import * as cimaSecurityImportRoute from '@/app/api/cima/entities/[id]/security/results/import/route';
import * as cimaSecurityImportDryRunRoute from '@/app/api/cima/entities/[id]/security/results/import/dry-run/route';
import * as cimaReportsRoute from '@/app/api/cima/entities/[id]/reports/route';
import * as cimaReportRoute from '@/app/api/cima/entities/[id]/reports/[kind]/route';
import * as cimaReportSnapshotsRoute from '@/app/api/cima/entities/[id]/report-snapshots/route';
import * as cimaReportSnapshotApproveRoute from '@/app/api/cima/entities/[id]/report-snapshots/[snapshotId]/approve/route';
import * as cimaReportLinksRoute from '@/app/api/cima/entities/[id]/report-links/route';
import * as cimaReportDownloadRoute from '@/app/api/cima/entities/[id]/report-downloads/[token]/route';
import * as cimaContinuityPlansRoute from '@/app/api/cima/entities/[id]/continuity-plans/route';
import * as cimaContinuityPlanRoute from '@/app/api/cima/entities/[id]/continuity-plans/[planId]/route';
import * as cimaContinuityPlanProviderRoute from '@/app/api/cima/entities/[id]/continuity-plans/[planId]/providers/[providerId]/route';
import * as cimaContinuityPlanExercisesRoute from '@/app/api/cima/entities/[id]/continuity-plans/[planId]/exercises/route';
import * as cimaExerciseResultRoute from '@/app/api/cima/entities/[id]/exercises/[exerciseId]/result/route';
import * as cimaArrangementExitTasksRoute from '@/app/api/cima/entities/[id]/arrangements/[arrangementId]/exit-tasks/route';
import * as cimaExitTaskCompleteRoute from '@/app/api/cima/entities/[id]/exit-tasks/[taskId]/complete/route';
import {API_HEADER, BEARER_PREFIX, IDEMPOTENT_METHODS, JSON_CONTENT_TYPE, OCTET_STREAM, PDF_CONTENT_TYPE, ZIP_CONTENT_TYPE} from '@/lib/constants';
import {openApiSpec} from '../openapi';

/** Test-only: sends requests straight to the route handlers, as Next.js would. */

type Handler = (request: Request, context: {params: Promise<Record<string, string>>}) => Promise<Response> | Response;

/** Spec path template → route module. Kept in the same order as the spec. */
export const ROUTES: Record<string, Record<string, unknown>> = {
  '/api/apps': apps,
  '/api/apps/import/dry-run': appsImportDryRun,
  '/api/apps/import': appsImport,
  '/api/apps/export': appsExport,
  '/api/apps/{id}': appById,
  '/api/apps/{id}/icon': appIcon,
  '/api/apps/{id}/icon/refresh': appIconRefresh,
  '/api/apps/{id}/icon/initials': appIconInitials,
  '/api/apps/{id}/archive': appArchive,
  '/api/apps/{id}/unarchive': appUnarchive,
  '/api/apps/{id}/contract': appContract,
  '/api/apps/{id}/score-history': appScoreHistory,
  '/api/apps/{id}/contract/decision': appContractDecision,
  '/api/apps/{id}/dependencies': appDependencies,
  '/api/apps/{id}/dependencies/import': appDependencyImport,
  '/api/apps/{id}/dependencies/refresh': appDependencyRefresh,
  '/api/apps/{id}/dependencies/{dependencyId}': appDependency,
  '/api/apps/{id}/indirect-packages': appIndirectPackages,
  '/api/apps/{id}/indirect-packages/{packageId}/not-affected': appIndirectNotAffected,
  '/api/apps/{id}/indirect-packages/{packageId}/not-affected/withdraw': appIndirectNotAffectedWithdraw,
  '/api/apps/{id}/dependencies/{dependencyId}/not-affected': appDependencyNotAffected,
  '/api/apps/{id}/dependencies/{dependencyId}/not-affected/withdraw': appDependencyNotAffectedWithdraw,
  '/api/apps/{id}/hosting': appHosting,
  // Before `{hostingId}`: a fixed segment wins over a parameter, as in Next.js.
  '/api/apps/{id}/hosting/refresh': appHostingRefresh,
  '/api/apps/{id}/hosting/{hostingId}': appHostingEntry,
  '/api/hosting/catalog': hostingCatalog,
  '/api/monitoring/dependencies/refresh': monitoringDependencyRefresh,
  '/api/monitoring/hosting/refresh': monitoringHostingRefresh,
  '/api/monitoring/refresh': monitoringRefresh,
  '/api/people': people,
  '/api/people/{id}': personById,
  '/api/notice-alerts': alerts,
  // Before `{id}`: a fixed segment wins over a parameter, as in Next.js.
  '/api/notice-alerts/send': noticeAlertsSend,
  '/api/notice-alerts/dry-run': noticeAlertsDryRun,
  '/api/notice-alerts/deliveries/{id}/retry': deliveryRetry,
  '/api/settings/notifications': notificationSettings,
  '/api/notice-alerts/{id}/acknowledge': acknowledge,
  '/api/api-keys': apiKeys,
  '/api/api-keys/{id}/revoke': apiKeyRevoke,
  '/api/settings/monitoring-sources': monitoringSources,
  '/api/settings/connected-sources': connectedSources,
  '/api/settings/scoring': scoringSettings,
  '/api/notices': noticesRoute,
  '/api/notices/{id}': noticeById,
  '/api/notices/{id}/links': noticeLinks,
  '/api/notice-matches/{id}/status': matchStatus,
  '/api/notice-matches/{id}/assign': matchAssign,
  '/api/notice-matches/{id}/undo': matchUndo,
  '/api/audit-events': auditEventsRoute,
  '/api/governance/history': governanceHistoryRoute,
  '/api/onboarding': onboardingRoute,
  '/api/onboarding/dismiss': onboardingDismissRoute,
  '/api/demo-data': demoDataRoute,
  '/api/settings/digest': digestSettingsRoute,
  '/api/digests/dry-run': digestsDryRunRoute,
  '/api/digests/send': digestsSendRoute,
  '/api/workspace/export': workspaceExportRoute,
  '/api/mcp': mcpRoute,
  '/api/workspace': workspaceRoute,
  '/api/workspace/plan': workspacePlanRoute,
  '/api/workspace/invitations': workspaceInvitationsRoute,
  '/api/workspace/invitations/{id}/revoke': workspaceInvitationRevokeRoute,
  '/api/share-links': shareLinksRoute,
  '/api/share-links/{id}/revoke': shareLinkRevokeRoute,
  '/api/shared/{token}': sharedRoute,
  '/api/cima/entities': cimaEntitiesRoute,
  '/api/cima/entities/{id}': cimaEntityRoute,
  '/api/cima/entities/{id}/archive': cimaEntityArchiveRoute,
  '/api/cima/entities/{id}/roles': cimaEntityRolesRoute,
  '/api/cima/entities/{id}/roles/{roleId}/remove': cimaEntityRoleRemoveRoute,
  // [97] The export before `{providerId}`: the first template that matches a path answers it.
  '/api/cima/entities/{id}/providers': cimaProvidersRoute,
  '/api/cima/entities/{id}/providers/export': cimaProvidersExportRoute,
  '/api/cima/entities/{id}/providers/{providerId}': cimaProviderRoute,
  '/api/cima/entities/{id}/providers/{providerId}/apps': cimaProviderAppsRoute,
  '/api/cima/entities/{id}/providers/{providerId}/arrangements': cimaProviderArrangementsRoute,
  '/api/cima/entities/{id}/arrangements/{arrangementId}': cimaArrangementRoute,
  '/api/cima/entities/{id}/arrangements/{arrangementId}/terminate': cimaArrangementTerminateRoute,
  // [99] Due diligence and its exceptions, the risk register and the risk policy.
  '/api/cima/entities/{id}/arrangements/{arrangementId}/due-diligence': cimaDueDiligenceRoute,
  '/api/cima/entities/{id}/arrangements/{arrangementId}/due-diligence/review': cimaDueDiligenceReviewRoute,
  '/api/cima/entities/{id}/arrangements/{arrangementId}/exceptions': cimaExceptionsRoute,
  '/api/cima/entities/{id}/arrangements/{arrangementId}/exceptions/{exceptionId}/approve': cimaExceptionApproveRoute,
  '/api/cima/entities/{id}/risks': cimaRisksRoute,
  '/api/cima/entities/{id}/risks/{riskId}': cimaRiskRoute,
  '/api/cima/entities/{id}/risks/{riskId}/approve': cimaRiskApproveRoute,
  '/api/cima/entities/{id}/risk-policy': cimaRiskPolicyRoute,
  // [98] Contract agreements, their versions, clauses and obligations, and the entity's contract reminders.
  '/api/cima/entities/{id}/agreements': cimaAgreementsRoute,
  '/api/cima/entities/{id}/agreements/{agreementId}': cimaAgreementRoute,
  '/api/cima/entities/{id}/agreements/{agreementId}/versions': cimaAgreementVersionsRoute,
  '/api/cima/entities/{id}/agreements/{agreementId}/obligations': cimaAgreementObligationsRoute,
  '/api/cima/entities/{id}/clauses/{clauseId}': cimaClauseRoute,
  '/api/cima/entities/{id}/clauses/{clauseId}/approve': cimaClauseApproveRoute,
  '/api/cima/entities/{id}/obligations/{obligationId}': cimaObligationRoute,
  '/api/cima/entities/{id}/contract-reminders': cimaContractRemindersRoute,
  '/api/cima/entities/{id}/calendar': cimaCalendarRoute,
  '/api/cima/entities/{id}/calendar/reminders': cimaCalendarRemindersRoute,
  '/api/cima/entities/{id}/calendar/deliveries/{deliveryId}/retry': cimaCalendarRetryRoute,
  '/api/cima/entities/{id}/controls': cimaControlsRoute,
  '/api/cima/entities/{id}/controls/{controlId}': cimaControlRoute,
  '/api/cima/entities/{id}/controls/{controlId}/approve': cimaControlApproveRoute,
  '/api/cima/entities/{id}/packs': cimaPacksRoute,
  '/api/cima/entities/{id}/packs/{packId}/review': cimaPackReviewRoute,
  '/api/cima/entities/{id}/packs/{packId}/publish': cimaPackPublishRoute,
  // [96] The static import paths come before /{assetId}, as Next.js matches them.
  '/api/cima/entities/{id}/assets': cimaAssetsRoute,
  '/api/cima/entities/{id}/assets/import': cimaAssetImportRoute,
  '/api/cima/entities/{id}/assets/import/dry-run': cimaAssetImportDryRunRoute,
  '/api/cima/entities/{id}/assets/{assetId}': cimaAssetRoute,
  '/api/cima/entities/{id}/assets/{assetId}/remove': cimaAssetRemoveRoute,
  '/api/cima/entities/{id}/assets/{assetId}/evidence': cimaAssetEvidenceRoute,
  '/api/cima/entities/{id}/incidents': cimaIncidentsRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}': cimaIncidentRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}/chronology': cimaIncidentChronologyRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}/corrections': cimaIncidentCorrectionsRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}/close': cimaIncidentCloseRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}/notifications': cimaIncidentNotificationsRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/approve': cimaNotificationApproveRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/sent': cimaNotificationSentRoute,
  '/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/export': cimaNotificationExportRoute,
  // [95] The static evidence paths are distinct names, so their order against /evidence/{evidenceId} does not matter.
  '/api/cima/entities/{id}/evidence': cimaEvidenceListRoute,
  '/api/cima/entities/{id}/evidence/{evidenceId}': cimaEvidenceRoute,
  '/api/cima/entities/{id}/evidence/{evidenceId}/versions': cimaEvidenceVersionsRoute,
  '/api/cima/entities/{id}/evidence/{evidenceId}/review': cimaEvidenceReviewRoute,
  '/api/cima/entities/{id}/evidence/{evidenceId}/archive': cimaEvidenceArchiveRoute,
  '/api/cima/entities/{id}/evidence/{evidenceId}/legal-hold': cimaEvidenceLegalHoldRoute,
  '/api/cima/entities/{id}/evidence/{evidenceId}/delete-files': cimaEvidenceDeleteFilesRoute,
  '/api/cima/entities/{id}/evidence/{evidenceId}/download-links': cimaEvidenceDownloadLinksRoute,
  '/api/cima/entities/{id}/evidence-downloads/{token}': cimaEvidenceDownloadRoute,
  '/api/cima/entities/{id}/evidence-scans': cimaEvidenceScansRoute,
  '/api/cima/entities/{id}/evidence-retention': cimaEvidenceRetentionRoute,
  '/api/cima/entities/{id}/findings': cimaFindingsRoute,
  '/api/cima/entities/{id}/findings/{findingId}': cimaFindingRoute,
  '/api/cima/entities/{id}/findings/{findingId}/retests': cimaFindingRetestsRoute,
  '/api/cima/entities/{id}/findings/{findingId}/close': cimaFindingCloseRoute,
  // [101]
  '/api/cima/entities/{id}/assessments': cimaAssessmentsRoute,
  '/api/cima/entities/{id}/assessments/{assessmentId}': cimaAssessmentRoute,
  '/api/cima/entities/{id}/assessments/{assessmentId}/attestations': cimaAssessmentAttestationsRoute,
  '/api/cima/entities/{id}/assessments/{assessmentId}/submit': cimaAssessmentSubmitRoute,
  '/api/cima/entities/{id}/assessments/{assessmentId}/return': cimaAssessmentReturnRoute,
  '/api/cima/entities/{id}/assessments/{assessmentId}/approve': cimaAssessmentApproveRoute,
  '/api/cima/entities/{id}/assessment-schedule': cimaAssessmentScheduleRoute,
  '/api/cima/entities/{id}/board-decisions': cimaBoardDecisionsRoute,
  '/api/cima/entities/{id}/board-decisions/{decisionId}/actions': cimaBoardDecisionActionsRoute,
  '/api/cima/entities/{id}/board-actions/{actionId}/complete': cimaBoardActionCompleteRoute,
  '/api/cima/entities/{id}/board-actions/{actionId}/verify': cimaBoardActionVerifyRoute,
  '/api/cima/entities/{id}/security': cimaSecurityRoute,
  '/api/cima/entities/{id}/security/tasks': cimaSecurityTasksRoute,
  '/api/cima/entities/{id}/security/tasks/{taskId}': cimaSecurityTaskRoute,
  '/api/cima/entities/{id}/security/tasks/{taskId}/approve': cimaSecurityTaskApproveRoute,
  '/api/cima/entities/{id}/security/results/import': cimaSecurityImportRoute,
  '/api/cima/entities/{id}/security/results/import/dry-run': cimaSecurityImportDryRunRoute,
  // [104] Continuity plans, recovery exercises and exit tasks.
  '/api/cima/entities/{id}/reports': cimaReportsRoute,
  '/api/cima/entities/{id}/reports/{kind}': cimaReportRoute,
  '/api/cima/entities/{id}/report-snapshots': cimaReportSnapshotsRoute,
  '/api/cima/entities/{id}/report-snapshots/{snapshotId}/approve': cimaReportSnapshotApproveRoute,
  '/api/cima/entities/{id}/report-links': cimaReportLinksRoute,
  '/api/cima/entities/{id}/report-downloads/{token}': cimaReportDownloadRoute,
  '/api/cima/entities/{id}/continuity-plans': cimaContinuityPlansRoute,
  '/api/cima/entities/{id}/continuity-plans/{planId}': cimaContinuityPlanRoute,
  '/api/cima/entities/{id}/continuity-plans/{planId}/providers/{providerId}': cimaContinuityPlanProviderRoute,
  '/api/cima/entities/{id}/continuity-plans/{planId}/exercises': cimaContinuityPlanExercisesRoute,
  '/api/cima/entities/{id}/exercises/{exerciseId}/result': cimaExerciseResultRoute,
  '/api/cima/entities/{id}/arrangements/{arrangementId}/exit-tasks': cimaArrangementExitTasksRoute,
  '/api/cima/entities/{id}/exit-tasks/{taskId}/complete': cimaExitTaskCompleteRoute,
  '/api/workspaces': workspacesRoute,
  '/api/workspaces/{id}/switch': workspaceSwitchRoute,
  '/api/invitations': invitationsRoute,
  '/api/invitations/{id}/accept': invitationAcceptRoute,
  '/api/retention/apply': retentionRoute,
  '/api/people/{id}/remove-personal-data': removePersonalDataRoute,
  '/api/settings/source-credentials': sourceCredentialsRoute,
  '/api/settings/source-credentials/{id}/rotate': sourceCredentialRotateRoute,
  '/api/settings/source-credentials/{id}/revoke': sourceCredentialRevokeRoute,
  '/api/settings/source-credentials/{id}/repositories': sourceCredentialRepositoriesRoute,
  '/api/apps/{id}/repository': appRepositoryRoute,
  '/api/apps/{id}/repository/sync': appRepositorySyncRoute,
  '/api/sources/sync': sourcesSyncRoute,
  '/api/sources/entra/sync': entraSyncRoute,
  '/api/settings/entra': entraConnectionRoute,
  '/api/settings/entra/disconnect': entraDisconnectRoute,
  '/api/settings/azure': azureSettingsRoute,
  '/api/sources/azure/sync': azureSyncRoute,
  '/api/settings/azure/resources/{id}/link': azureResourceLinkRoute,
  '/api/apps/{id}/relationships': appRelationshipsRoute,
  '/api/apps/{id}/relationships/{relationshipId}': appRelationshipRoute,
  '/api/apps/{id}/deploy-reports': appDeployReportsRoute,
  '/api/apps/{id}/last-deployed': appLastDeployedRoute,
  '/api/changes': changesRoute,
  '/api/proposals/{id}/decision': proposalDecisionRoute,
  '/api/discovery': discoveryRoute,
  '/api/discovery/find': discoveryFindRoute,
  '/api/discovery/add': discoveryAddRoute,
  '/api/discovery/candidates/{id}/link': discoveryCandidateLinkRoute,
  '/api/apps/{id}/access': appAccessRoute,
  '/api/apps/{id}/access/{accessId}/remove': appAccessRemoveRoute,
  '/api/access/import/dry-run': accessImportDryRunRoute,
  '/api/access/import': accessImportRoute,
  '/api/people/{id}/footprint': personFootprintRoute,
  '/api/people/{id}/hand-over': personHandOverRoute,
  '/api/leavers': leaversRoute,
  '/api/reports/portfolio': portfolioReport,
  '/api/settings/notice-summaries': noticeSummarySettings,
  '/api/agent-connections': agentConnections,
  '/api/agent-connections/token': agentConnectionToken,
  '/api/agent-connections/{id}': agentConnection,
  '/api/agent-connections/requests/{code}': agentRequest,
  '/api/agent-connections/requests/{code}/decision': agentRequestDecision,
  '/api/sessions': sessionsRoute,
  '/api/sessions/current': currentSession,
  '/api/sessions/current/password': currentPassword,
  '/api/sessions/cognito': cognitoSessions,
  '/api/sessions/cognito/invitations': cognitoSignInInvitations,
  '/api/setup': setupRoute,
  '/api/stack-checks': stackChecksRoute,
  '/api/stack-checks/{token}': stackCheckRoute,
  '/api/stack-checks/{token}/application': stackCheckApplicationRoute,
  '/api/users': usersRoute,
  '/api/users/{id}': userById,
  '/api/openapi.json': openapi,
  '/api/health/scanner': healthScanner,
  '/api/health/version': healthVersion,
};

const ajv = new Ajv2020({strict: false, validateFormats: false, allErrors: true});
ajv.addSchema(openApiSpec as object, 'openapi');

export type ApiCall = {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- JSON from the API
  headers: Headers;
};

export type RequestOptions = {
  body?: unknown;
  key?: string | null;
  idempotencyKey?: string | null;
  headers?: Record<string, string>;
};

/**
 * Calls `METHOD /path?query` and asserts the response matches the OpenAPI schema
 * documented for that path, method and status. A status the spec does not list fails.
 */
export async function callApi(
  apiKey: string,
  method: string,
  url: string,
  options: RequestOptions = {},
): Promise<ApiCall> {
  const [pathname] = url.split('?');
  const {template, params} = matchRoute(pathname);
  const handler = ROUTES[template][method] as Handler | undefined;
  if (!handler) {
    throw new Error(`No ${method} handler for ${template}`);
  }

  const headers = new Headers({'content-type': 'application/json', ...options.headers});
  const key = options.key === undefined ? apiKey : options.key;
  if (key !== null) {
    headers.set(API_HEADER.authorization, BEARER_PREFIX + key);
  }
  const idempotencyKey =
    options.idempotencyKey === undefined ? crypto.randomUUID() : options.idempotencyKey;
  if (idempotencyKey !== null && (IDEMPOTENT_METHODS as readonly string[]).includes(method)) {
    headers.set(API_HEADER.idempotencyKey, idempotencyKey);
  }
  const body =
    options.body === undefined
      ? undefined
      : typeof options.body === 'string' || options.body instanceof Uint8Array
        ? (options.body as BodyInit)
        : JSON.stringify(options.body);

  const response = await handler(new Request(`http://localhost${url}`, {method, headers, body}), {
    params: Promise.resolve(params),
  });
  // [41] A ZIP answer is bytes, as is [95] a downloaded evidence file and [106] a report's PDF; [39] a CSV export answers text; everything else answers JSON.
  const contentType = response.headers.get(API_HEADER.contentType) ?? '';
  if (contentType === ZIP_CONTENT_TYPE || contentType === OCTET_STREAM || contentType === PDF_CONTENT_TYPE || contentType.startsWith('image/')) {
    const call = {status: response.status, body: Buffer.from(await response.arrayBuffer()), headers: response.headers};
    expectMatchesSpec(template, method, call);
    return call;
  }
  const text = await response.text();
  const isJson = contentType.includes(JSON_CONTENT_TYPE);
  const call = {status: response.status, body: text ? (isJson ? JSON.parse(text) : text) : null, headers: response.headers};
  expectMatchesSpec(template, method, call);
  return call;
}

function expectMatchesSpec(template: string, method: string, call: ApiCall): void {
  const operation = (openApiSpec.paths as Record<string, Record<string, {responses: Record<string, unknown>}>>)[
    template
  ][method.toLowerCase()];
  const documented = operation.responses[call.status] as
    | {content?: Record<string, unknown>}
    | undefined;
  expect(documented, `${method} ${template} answered ${call.status}, which the spec does not list`).toBeDefined();
  if (!documented?.content || !(JSON_CONTENT_TYPE in documented.content) || template === '/api/openapi.json') {
    return;
  }
  const pointer = ['paths', template, method.toLowerCase(), 'responses', String(call.status), 'content', 'application/json', 'schema']
    .map((segment) => encodeURIComponent(segment.replace(/~/g, '~0').replace(/\//g, '~1')))
    .join('/');
  const validate = ajv.getSchema(`openapi#/${pointer}`);
  if (!validate) {
    throw new Error(`No schema at ${pointer}`);
  }
  const valid = validate(call.body);
  expect(valid, `${method} ${template} ${call.status}: ${ajv.errorsText(validate.errors)}`).toBe(true);
}

function matchRoute(pathname: string): {template: string; params: Record<string, string>} {
  for (const template of Object.keys(ROUTES)) {
    const names: string[] = [];
    const pattern = template.replace(/\{(\w+)\}/g, (_, name: string) => {
      names.push(name);
      return '([^/]+)';
    });
    const match = new RegExp(`^${pattern.replace(/\./g, '\\.')}$`).exec(pathname);
    if (match) {
      return {
        template,
        params: Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(match[i + 1])])),
      };
    }
  }
  throw new Error(`No route for ${pathname}`);
}

/**
 * A `fetch` that answers from the route handlers instead of the network, and
 * checks each response against the spec: lets the UI's API client run for real.
 */
export async function fetchFromRoutes(input: string, init: RequestInit = {}): Promise<Response> {
  const request = new Request(input, init);
  const {pathname} = new URL(request.url);
  const {template, params} = matchRoute(pathname);
  const handler = ROUTES[template][request.method] as Handler | undefined;
  if (!handler) {
    throw new Error(`No ${request.method} handler for ${template}`);
  }
  const response = await handler(request, {params: Promise.resolve(params)});
  const text = await response.clone().text();
  expectMatchesSpec(template, request.method, {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    headers: response.headers,
  });
  return response;
}
