'use server';

import {revalidatePath} from 'next/cache';
import {cookies, headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {API_HEADER, PERSON_STATUS, ROUTES, SESSION_COOKIE, type ProposalDecision, type AgentDecision, type SourceProvider, type ContractDecision, type EntityRole, type PackKey, type MemberRole, type OnDuplicate, type ScoringVersion} from '@/lib/constants';
import {cognitoSettingsOrLog, isCognitoSignIn} from '@/lib/auth-provider';
import {visitorAddress} from '@/lib/rate-limit';
import {ACTION_MESSAGE, runAction, type ActionResult} from '@/lib/ui/action-result';
import {cognitoSignOutUrl} from '@/lib/ui/cognito-flow';
import {REMOVAL_CHECK_FAILED} from '@/lib/ui/personal-data';
import {forgetSignInReference} from '@/lib/ui/session-cookie';
import {
  apiClient,
  signOutApiClient,
  type ApiKey,
  type AddedWithoutRepository,
  type AppImportCounts,
  type DiscoveryOutcome,
  type ImportPlan,
  type ApiKeyInput,
  type ShareLink,
  type ContractInput,
  type EnteredNoticeInput,
  type NewUserInput,
  type InviteInput,
  type DigestDryRun,
  type RelationshipInput,
  type AccessInput,
  type HandOverInput,
  type DigestSettings,
  type NotificationSettings,
  type PlannedEmail,
  type DependencyCheck,
  type DependencyImport,
  type IndirectPackage,
  type RepositoryChoices,
  type PersonInput,
  type LegalEntityInput,
  type ArrangementInput,
  type ProviderInput,
  type AgreementInput,
  type AgreementTerms,
  type ClauseInput,
  type ObligationInput,
  type DueDiligenceCheckInput,
  type RiskInput,
  type RiskPolicyInput,
  type AssetFactsInput,
  type EntityControlInput,
  type StatusChangeInput,
  type UndoTarget,
} from '@/lib/ui/api-client';
import {
  formToAppInput,
  formToDependencyInput,
  formToHostingInput,
  type AppFormValues,
  type DependencyFormValues,
  type HostingFormValues,
} from '@/lib/ui/forms';

/**
 * Server actions: the only bridge from the browser to the API. Each one makes
 * one API call with the Idempotency-Key the page rendered for that user action,
 * so a double-click or a retry of the same Save sends the same key.
 */

/** The overview, the applications list and every application page show app data. */
function refreshApps() {
  revalidatePath(ROUTES.home, 'layout');
}

export type CreateAppResult = ActionResult & {appId?: string};

export async function createAppAction(idempotencyKey: string, values: AppFormValues): Promise<CreateAppResult> {
  let appId: string | undefined;
  const result = await runAction(async () => {
    appId = (await apiClient().createApp(idempotencyKey, formToAppInput(values))).id;
  });
  refreshApps();
  return {...result, appId};
}

export async function updateAppAction(idempotencyKey: string, id: string, values: AppFormValues): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateApp(idempotencyKey, id, formToAppInput(values)));
  refreshApps();
  return result;
}

export async function archiveAppAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().archiveApp(idempotencyKey, id));
  refreshApps();
  return result;
}

const ARCHIVED_AGAIN = 'It was archived again after this Undo was offered. Unarchive it from Applications › Archived.';

/** Says done only when the app is active: a repeated Undo replays an earlier answer while the app may be archived again. */
export async function unarchiveAppAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  let isStillArchived = false;
  const result = await runAction(async () => {
    isStillArchived = (await apiClient().unarchiveApp(idempotencyKey, id)).archivedAt !== null;
  });
  refreshApps();
  return result.ok && isStillArchived ? {ok: false, error: ARCHIVED_AGAIN} : result;
}

export async function saveDependencyAction(
  idempotencyKey: string,
  appId: string,
  dependencyId: string | null,
  values: DependencyFormValues,
): Promise<ActionResult> {
  // Mapping runs inside runAction so forged form values become a message, not a 500.
  const result = await runAction(() => {
    const input = formToDependencyInput(values);
    return dependencyId
      ? apiClient().updateDependency(idempotencyKey, appId, dependencyId, input)
      : apiClient().addDependency(idempotencyKey, appId, input);
  });
  refreshApps();
  return result;
}

export type ImportDependenciesResult = ActionResult & {summary?: DependencyImport};

export type AppImportPlanResult = ActionResult & {plan?: ImportPlan};
export type AppImportResult = ActionResult & {counts?: AppImportCounts};

/** [39] The dry run of a CSV import: what each row would do. `csv` is the file the user picked; the API checks it. */
export async function dryRunAppImportAction(csv: string, onDuplicate: OnDuplicate): Promise<AppImportPlanResult> {
  let plan: ImportPlan | undefined;
  const result = await runAction(async () => {
    plan = await apiClient().dryRunAppImport(csv, onDuplicate);
  });
  return {...result, plan};
}

/** [39] Commits the dry run's plan for the same file and choice. */
export async function importAppsAction(idempotencyKey: string, csv: string, onDuplicate: OnDuplicate, planHash: string): Promise<AppImportResult> {
  let counts: AppImportCounts | undefined;
  const result = await runAction(async () => {
    counts = await apiClient().importApps(idempotencyKey, csv, onDuplicate, planHash);
  });
  refreshApps();
  return {...result, counts};
}

/** `fileText` is the package.json or package-lock.json the user picked; the API checks its size and shape. */
export async function importDependenciesAction(
  idempotencyKey: string,
  appId: string,
  fileText: string,
): Promise<ImportDependenciesResult> {
  let summary: DependencyImport | undefined;
  const result = await runAction(async () => {
    summary = await apiClient().importDependencies(idempotencyKey, appId, fileText);
  });
  refreshApps();
  return {...result, summary};
}

/** [129] Marks an advisory Not affected on one package's version in use. */
export async function markNotAffectedAction(idempotencyKey: string, appId: string, dependencyId: string, advisoryId: string, reason: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().markNotAffected(idempotencyKey, appId, dependencyId, {advisoryId, reason}));
  refreshApps();
  return result;
}

/** [129] Withdraws the Not affected record that applies to an advisory. */
export async function withdrawNotAffectedAction(idempotencyKey: string, appId: string, dependencyId: string, advisoryId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().withdrawNotAffected(idempotencyKey, appId, dependencyId, advisoryId));
  refreshApps();
  return result;
}

/** [130] AC8: marks an advisory Not affected on an indirect package's installed version. */
export async function markIndirectNotAffectedAction(idempotencyKey: string, appId: string, packageId: string, advisoryId: string, reason: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().markIndirectNotAffected(idempotencyKey, appId, packageId, {advisoryId, reason}));
  refreshApps();
  return result;
}

/** [130] AC8: withdraws the Not affected record that applies to an indirect package's advisory. */
export async function withdrawIndirectNotAffectedAction(idempotencyKey: string, appId: string, packageId: string, advisoryId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().withdrawIndirectNotAffected(idempotencyKey, appId, packageId, advisoryId));
  refreshApps();
  return result;
}

/** [131] Check now: what it read, changed, resolved and left open comes back for the tab to show. */
export type CheckDependenciesResult = ActionResult & {check?: DependencyCheck};

export async function checkDependenciesAction(appId: string): Promise<CheckDependenciesResult> {
  let check: DependencyCheck | undefined;
  const result = await runAction(async () => {
    check = await apiClient().checkDependencies(appId);
  });
  refreshApps();
  return {...result, check};
}

export async function removeDependencyAction(appId: string, dependencyId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removeDependency(appId, dependencyId));
  refreshApps();
  return result;
}

export async function saveHostingAction(
  idempotencyKey: string,
  appId: string,
  hostingId: string | null,
  values: HostingFormValues,
): Promise<ActionResult> {
  const result = await runAction(() => {
    const input = formToHostingInput(values);
    return hostingId
      ? apiClient().updateHosting(idempotencyKey, appId, hostingId, input)
      : apiClient().addHosting(idempotencyKey, appId, input);
  });
  refreshApps();
  return result;
}

/** Runs the hosting check for one app now: end-of-support dates and open provider incidents. Safe to repeat. */
export async function refreshHostingAction(appId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().refreshHosting(appId));
  refreshApps();
  return result;
}

export async function removeHostingAction(appId: string, hostingId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removeHosting(appId, hostingId));
  refreshApps();
  return result;
}

export async function savePersonAction(
  idempotencyKey: string,
  personId: string | null,
  values: PersonInput,
): Promise<ActionResult> {
  const result = await runAction(() =>
    personId
      ? apiClient().updatePerson(idempotencyKey, personId, values)
      : apiClient().createPerson(idempotencyKey, values),
  );
  revalidatePath(ROUTES.settings);
  return result;
}

export async function markPersonLeftAction(idempotencyKey: string, personId: string, leftOn: string): Promise<ActionResult> {
  const result = await runAction(() =>
    apiClient().updatePerson(idempotencyKey, personId, {status: PERSON_STATUS.left, leftOn}),
  );
  // [79] The person's page, the applications they own and the Governance Board all change: refresh every page.
  refreshApps();
  return result;
}

export async function markPersonActiveAction(idempotencyKey: string, personId: string): Promise<ActionResult> {
  const result = await runAction(() =>
    apiClient().updatePerson(idempotencyKey, personId, {status: PERSON_STATUS.active}),
  );
  revalidatePath(ROUTES.settings);
  return result;
}

export type CreateApiKeyResult = ActionResult & {apiKey?: ApiKey};

export async function createApiKeyAction(
  idempotencyKey: string,
  values: ApiKeyInput,
): Promise<CreateApiKeyResult> {
  let apiKey: ApiKey | undefined;
  const result = await runAction(async () => {
    apiKey = await apiClient().createApiKey(idempotencyKey, values);
  });
  revalidatePath(ROUTES.settings);
  return {...result, apiKey};
}

/** [85] Accepts or ignores a proposal from New this week; accepting records it on the application. */
export async function decideProposalAction(idempotencyKey: string, id: string, decision: ProposalDecision, ownerId?: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().decideProposal(idempotencyKey, id, decision, ownerId));
  refreshApps();
  return result;
}

export async function revokeApiKeyAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().revokeApiKey(idempotencyKey, id));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [59] Approve or deny an AI agent's request, [81] for the workspace chosen; a repeat of the same answer changes nothing. */
export async function decideAgentRequestAction(code: string, decision: AgentDecision, workspaceId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().decideAgentRequest(code, decision, workspaceId));
  revalidatePath(ROUTES.connectAgent);
  return result;
}

/** [59] Disconnect an AI agent at once. */
export async function revokeAgentSessionAction(id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().revokeAgentSession(id));
  revalidatePath(ROUTES.settings);
  return result;
}

/** Notices and the overview show notice statuses. */
function refreshNotices() {
  revalidatePath(ROUTES.home, 'layout');
}

/**
 * [37] Signs out: the session ends at once and the cookie is cleared. The cookie goes even when the API
 * call fails or the session had already ended (a 401 redirects): the token was only ever in that cookie.
 * [111] So does the sign-in page's reference to someone in no workspace yet (Sign out on "You're invited").
 */
export async function signOutAction(): Promise<void> {
  // [82] With Cognito, sign-out always ends at Cognito's /logout, whatever the API answers: else Cognito's own session
  // would sign the next person at this browser straight back in. App Register's session ends best-effort (an ended
  // one answers 401, which is fine).
  const settings = isCognitoSignIn() ? cognitoSettingsOrLog() : null;
  const destination = settings ? cognitoSignOutUrl(settings) : ROUTES.signIn;
  try {
    await runAction(() => signOutApiClient().signOut());
  } finally {
    (await cookies()).delete(SESSION_COOKIE);
    await forgetSignInReference();
  }
  redirect(destination);
}

/**
 * [81] Creates a workspace, moves this session into it and opens its Overview (with the first-run checklist). [111] The
 * visitor's address goes along for the rate limit.
 */
export async function createWorkspaceAction(idempotencyKey: string, name: string): Promise<ActionResult> {
  const visitor = visitorAddress((await headers()).get(API_HEADER.forwardedFor));
  const result = await runAction(async () => {
    const workspace = await apiClient().createWorkspace(idempotencyKey, name, visitor);
    await apiClient().switchWorkspace(workspace.id);
  });
  if (!result.ok) {
    return result;
  }
  revalidatePath(ROUTES.home, 'layout');
  redirect(ROUTES.home);
}

/** [111] Joins the workspace of one of the person's open invitations, moves this session there and opens its Overview. */
export async function joinInvitationAction(invitationId: string): Promise<ActionResult> {
  const result = await runAction(async () => {
    const workspace = await apiClient().acceptInvitation(invitationId);
    await apiClient().switchWorkspace(workspace.id);
  });
  if (!result.ok) {
    return result;
  }
  revalidatePath(ROUTES.home, 'layout');
  redirect(ROUTES.home);
}

/** [81] Moves this session to another of the person's workspaces and opens its Overview. */
export async function switchWorkspaceAction(id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().switchWorkspace(id));
  if (!result.ok) {
    return result;
  }
  revalidatePath(ROUTES.home, 'layout');
  redirect(ROUTES.home);
}

/** [81] Admin: renames the workspace; the top bar shows the new name. */
export async function renameWorkspaceAction(idempotencyKey: string, name: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().renameWorkspace(idempotencyKey, name));
  revalidatePath(ROUTES.home, 'layout');
  return result;
}

/** [81] Admin: adds someone with an account at once, or invites an email that has none. */
export async function inviteMemberAction(idempotencyKey: string, input: InviteInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().inviteMember(idempotencyKey, input));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [81] Admin: revokes an open invitation. */
export async function revokeInvitationAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().revokeInvitation(idempotencyKey, id));
  revalidatePath(ROUTES.settings);
  return result;
}

export type CreateShareLinkResult = ActionResult & {shareLink?: ShareLink};

/** [90] Admin: makes a read-only share link; its address is only in this answer. */
export async function createShareLinkAction(idempotencyKey: string, expiresInDays: number): Promise<CreateShareLinkResult> {
  let shareLink: ShareLink | undefined;
  const result = await runAction(async () => {
    shareLink = await apiClient().createShareLink(idempotencyKey, expiresInDays);
  });
  revalidatePath(ROUTES.settings);
  return {...result, shareLink};
}

/** [90] Admin: revokes a share link; it stops working at once. */
export async function revokeShareLinkAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().revokeShareLink(idempotencyKey, id));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [37] Admin: gives someone access with a role. */
export async function addUserAction(idempotencyKey: string, input: NewUserInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().addUser(idempotencyKey, input));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [37] Admin: changes a user's role (the last Admin stays one). */
export async function changeRoleAction(idempotencyKey: string, userId: string, role: MemberRole): Promise<ActionResult> {
  const result = await runAction(() => apiClient().changeRole(idempotencyKey, userId, role));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [37] Admin: removes a user's access and signs them out. */
export async function removeUserAction(userId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removeUser(userId));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [37] Changes the signed-in user's own password; their other sessions end. */
export async function changePasswordAction(currentPassword: string, newPassword: string): Promise<ActionResult> {
  return runAction(() => apiClient().changePassword(currentPassword, newPassword));
}

/** [36] Enters a licensing or pricing notice for one or more applications. */
export async function enterNoticeAction(idempotencyKey: string, input: EnteredNoticeInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().enterNotice(idempotencyKey, input));
  refreshNotices();
  return result;
}

/** [36] Links an entered notice to more applications. */
export async function linkNoticeAction(idempotencyKey: string, noticeId: string, appIds: string[]): Promise<ActionResult> {
  const result = await runAction(() => apiClient().linkNotice(idempotencyKey, noticeId, appIds));
  refreshNotices();
  return result;
}

export async function changeMatchStatusAction(idempotencyKey: string, matchId: string, change: StatusChangeInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().changeMatchStatus(idempotencyKey, matchId, change));
  refreshNotices();
  return result;
}

export async function assignMatchAction(idempotencyKey: string, matchId: string, assigneeId: string | null): Promise<ActionResult> {
  const result = await runAction(() => apiClient().assignMatch(idempotencyKey, matchId, assigneeId));
  refreshNotices();
  return result;
}

export async function undoMatchAction(idempotencyKey: string, matchId: string, target: UndoTarget): Promise<ActionResult> {
  const result = await runAction(() => apiClient().undoMatch(idempotencyKey, matchId, target));
  refreshNotices();
  return result;
}

/** [32] Switches the workspace's health scoring; every page with a score shows the new one. */
export async function setScoringVersionAction(idempotencyKey: string, version: ScoringVersion, note: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().setScoringVersion(idempotencyKey, version, note));
  refreshApps();
  return result;
}

/** [46] Turns generated notice summaries on or off (Settings › Health scoring). */
export async function setNoticeSummariesAction(idempotencyKey: string, isEnabled: boolean): Promise<ActionResult> {
  const result = await runAction(() => apiClient().setNoticeSummaries(idempotencyKey, isEnabled));
  refreshApps();
  return result;
}

/** [34] Saves a new version of an application's contract (the Licences tab). */
export async function saveContractAction(idempotencyKey: string, id: string, input: ContractInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().saveContract(idempotencyKey, id, input));
  refreshApps();
  return result;
}

/** [34] Records what happens at the current cancellation deadline. */
export async function recordDecisionAction(idempotencyKey: string, id: string, input: {decision: ContractDecision; note: string}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().recordDecision(idempotencyKey, id, input));
  refreshApps();
  return result;
}

/** [35] Changes who gets deadline alerts, or turns sending on or off. */
export async function updateNotificationsAction(idempotencyKey: string, input: Partial<Omit<NotificationSettings, 'dryRunAt'>>): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateNotifications(idempotencyKey, input));
  revalidatePath(ROUTES.settings);
  return result;
}

export type DryRunResult = ActionResult & {plan?: PlannedEmail[]};

/** [35] Lists what the next send would email, to whom, sending nothing. */
export async function dryRunAlertsAction(idempotencyKey: string): Promise<DryRunResult> {
  let plan: PlannedEmail[] | undefined;
  const result = await runAction(async () => {
    plan = await apiClient().dryRunAlerts(idempotencyKey);
  });
  revalidatePath(ROUTES.settings);
  return {...result, plan};
}

/** [35] Puts a failed or interrupted delivery back in the queue. */
export async function retryDeliveryAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().retryDelivery(idempotencyKey, id));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [38] Hides the first-run checklist for the workspace. */
export async function dismissChecklistAction(): Promise<ActionResult> {
  const result = await runAction(() => apiClient().dismissChecklist());
  revalidatePath(ROUTES.home);
  return result;
}

/** [38] Loads the fictional demo data into the empty workspace (Admin only); every page then says it is demo data. */
export async function loadDemoDataAction(): Promise<ActionResult> {
  const result = await runAction(() => apiClient().loadDemoData());
  refreshApps();
  return result;
}

/** [38] Removes every demo application, person and notice in one step (Admin only). */
export async function removeDemoDataAction(): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removeDemoData());
  refreshApps();
  return result;
}

/** [40] Changes who gets the weekly digest, whether it is sent, whether empty weeks are sent, and its time zone. */
export async function updateDigestAction(input: Partial<DigestSettings>): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateDigest(input));
  revalidatePath(ROUTES.settings);
  return result;
}

export type DigestDryRunResult = ActionResult & {dryRun?: DigestDryRun};

/** [40] Who the next run would send the weekly digest to; sends nothing. */
export async function dryRunDigestAction(): Promise<DigestDryRunResult> {
  let dryRun: DigestDryRun | undefined;
  const result = await runAction(async () => {
    dryRun = await apiClient().dryRunDigest();
  });
  return {...result, dryRun};
}

export type RemovalPreviewResult = ActionResult & {approvedReportSnapshots?: number};

/** [140] Before an Admin confirms a removal: how many approved CIMA inspection report snapshots name the person and keep the name. */
export async function removalPreviewAction(id: string): Promise<RemovalPreviewResult> {
  let approvedReportSnapshots: number | undefined;
  const result = await runAction(async () => {
    approvedReportSnapshots = (await apiClient().removalPreview(id)).approvedReportSnapshots;
  });
  // The check failed, not a save: say so.
  if (!result.ok && result.error === ACTION_MESSAGE.unexpected) {
    return {ok: false, error: REMOVAL_CHECK_FAILED};
  }
  return {...result, approvedReportSnapshots};
}

/** [41] Replaces a person's name and email; they then read "Removed person" everywhere. */
export async function removePersonalDataAction(id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removePersonalData(id));
  revalidatePath(ROUTES.home, 'layout');
  return result;
}

/** [42][53] Code-host tokens (Admin only): add, rotate, revoke. The token goes to the API once and is never shown again. */
export async function addSourceCredentialAction(
  idempotencyKey: string,
  input: {provider: SourceProvider; label: string; token: string; organization?: string; project?: string},
): Promise<ActionResult> {
  const result = await runAction(() => apiClient().addSourceCredential(idempotencyKey, input));
  revalidatePath(ROUTES.settings);
  revalidatePath(ROUTES.getStarted);
  return result;
}

/** [84] "Find my applications": reads every connected source, then the review shows what they found. */
export async function findApplicationsAction(): Promise<ActionResult & {outcomes?: DiscoveryOutcome[]}> {
  let outcomes: DiscoveryOutcome[] | undefined;
  const result = await runAction(async () => {
    outcomes = await apiClient().findApplications();
  });
  revalidatePath(ROUTES.getStarted);
  revalidatePath(ROUTES.getStartedReview);
  return {...result, outcomes};
}

/** [84] "Add N applications": the ticked candidates in one go, each with the owner picked or guessed. */
/** [84] "Add N applications": the counts, and the apps added without their repository (never silent: the review lists them). */
export async function addCandidatesAction(idempotencyKey: string, items: {id: string; ownerId?: string}[]): Promise<AppImportResult & {withoutRepository?: AddedWithoutRepository[]}> {
  let answer: {import: AppImportCounts; withoutRepository: AddedWithoutRepository[]} | undefined;
  const result = await runAction(async () => {
    answer = await apiClient().addCandidates(idempotencyKey, items);
  });
  refreshApps();
  revalidatePath(ROUTES.getStartedReview);
  return {...result, counts: answer?.import, withoutRepository: answer?.withoutRepository};
}

/** [84] "Link to ‹App›": a found repository or Azure group joins the application of its name already in the register. */
export async function linkCandidateAction(candidateId: string, appId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().linkCandidate(candidateId, appId));
  refreshApps();
  revalidatePath(ROUTES.getStartedReview);
  return result;
}

export async function rotateSourceCredentialAction(idempotencyKey: string, id: string, token: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().rotateSourceCredential(idempotencyKey, id, token));
  revalidatePath(ROUTES.settings);
  return result;
}

export async function revokeSourceCredentialAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().revokeSourceCredential(idempotencyKey, id));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [87] Connect Microsoft Entra ID (or replace its credentials), disconnect it, or read it now (Admin only). */
export async function connectEntraAction(idempotencyKey: string, input: {tenantId: string; clientId: string; clientSecret: string}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().connectEntra(idempotencyKey, input));
  revalidatePath(ROUTES.settings);
  return result;
}

/** [86] Connect Azure, or replace its service principal (Admin only); Azure is read once it is saved. */
export async function connectAzureAction(idempotencyKey: string, input: {tenantId: string; clientId: string; clientSecret: string}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().connectAzure(idempotencyKey, input));
  revalidatePath(ROUTES.settings);
  return result;
}

export async function disconnectEntraAction(idempotencyKey: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().disconnectEntra(idempotencyKey));
  revalidatePath(ROUTES.settings);
  return result;
}

export async function disconnectAzureAction(): Promise<ActionResult> {
  const result = await runAction(() => apiClient().disconnectAzure());
  revalidatePath(ROUTES.settings);
  return result;
}

export async function syncEntraAction(): Promise<ActionResult> {
  const result = await runAction(() => apiClient().syncEntra());
  revalidatePath(ROUTES.settings);
  revalidatePath(ROUTES.changes);
  return result;
}

/** [86] Link an Azure resource no app is linked to yet to an application (Admin only). */
export async function linkAzureResourceAction(resourceId: string, appId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().linkAzureResource(resourceId, appId));
  revalidatePath(ROUTES.settings);
  revalidatePath(ROUTES.changes);
  return result;
}

/** [86] Read Azure now; a failure shows on the Azure card, not as an error. */
export async function syncAzureAction(): Promise<ActionResult> {
  const result = await runAction(() => apiClient().syncAzure());
  revalidatePath(ROUTES.settings);
  revalidatePath(ROUTES.changes);
  return result;
}

/** [42] Link an application to a repository (Admin only) and read it at once. */
export async function linkRepositoryAction(appId: string, input: {provider: SourceProvider; owner: string; project?: string; name: string; credentialId: string}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().linkRepository(appId, input));
  refreshApps();
  return result;
}

export type RepositoryChoicesResult = ActionResult & {choices?: RepositoryChoices};

/** [113] The repositories a token can see, for the Repository field: read when the Admin asks, never stored or cached. */
export async function listRepositoryChoicesAction(credentialId: string, scope: {organization?: string; project?: string}): Promise<RepositoryChoicesResult> {
  let choices: RepositoryChoices | undefined;
  const result = await runAction(async () => {
    choices = await apiClient().listRepositoryChoices(credentialId, scope);
  });
  return {...result, choices};
}

/** [130] Every indirect package of an application, for "Show all N indirect packages"; read only, so nothing is refreshed. */
export async function listIndirectPackagesAction(appId: string): Promise<ActionResult & {packages?: IndirectPackage[]}> {
  let packages: IndirectPackage[] | undefined;
  const result = await runAction(async () => {
    packages = await apiClient().listIndirectPackages(appId);
  });
  return {...result, packages};
}

export async function unlinkRepositoryAction(appId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().unlinkRepository(appId));
  refreshApps();
  return result;
}

/** [42] Read the linked repository now; a failure is shown on the panel, not as an error. */
/** [80] Fetch the app's icon from its website again; how it went shows on the page. */
export async function refreshIconAction(appId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().refreshIcon(appId));
  refreshApps();
  return result;
}

/** [80] Show the app's initials instead of its fetched icon. */
export async function chooseInitialsAction(appId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().chooseInitials(appId));
  refreshApps();
  return result;
}

/** [44] Records a relationship entered by the signed-in person (verification: person). */
export async function addRelationshipAction(idempotencyKey: string, appId: string, input: RelationshipInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().addRelationship(idempotencyKey, appId, input));
  refreshApps();
  return result;
}

export async function removeRelationshipAction(appId: string, relationshipId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removeRelationship(appId, relationshipId));
  refreshApps();
  return result;
}

/** [79] Records that a person has access to the application (someone new by email is added to People). */
export async function addAccessAction(idempotencyKey: string, appId: string, input: AccessInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().addAccess(idempotencyKey, appId, input));
  refreshApps();
  return result;
}

/** [79] Marks access removed with the reason; App Register does not revoke it anywhere. */
export async function markAccessRemovedAction(idempotencyKey: string, appId: string, accessId: string, reason: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().markAccessRemoved(idempotencyKey, appId, accessId, reason));
  refreshApps();
  return result;
}

/** [79] Hands a leaver's applications and notices to one person: the items named, or all of them. */
export async function handOverAction(idempotencyKey: string, personId: string, input: HandOverInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().handOver(idempotencyKey, personId, input));
  refreshApps();
  return result;
}

/** [93] Every Governance › CIMA page shows the entity and its roles. */
function refreshCima() {
  revalidatePath(ROUTES.governanceCima, 'layout');
}

/** [93] Admin: adds a CIMA legal entity, with its compliance owner when one is named. */
export async function createLegalEntityAction(idempotencyKey: string, input: LegalEntityInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().createLegalEntity(idempotencyKey, input));
  refreshCima();
  return result;
}

/** [93] The compliance owner or an Admin changes a legal entity's profile. */
export async function updateLegalEntityAction(idempotencyKey: string, id: string, input: LegalEntityInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateLegalEntity(idempotencyKey, id, input));
  refreshCima();
  return result;
}

/** [93] Admin: archives a legal entity; its records stay readable. */
export async function archiveLegalEntityAction(idempotencyKey: string, id: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().archiveLegalEntity(idempotencyKey, id));
  refreshCima();
  return result;
}

/** [93] Admin: gives a member of the workspace a role on a legal entity. */
export async function grantEntityRoleAction(idempotencyKey: string, id: string, input: {userId: string; role: EntityRole}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().grantEntityRole(idempotencyKey, id, input));
  refreshCima();
  return result;
}

/** [93] Admin: removes someone's role on a legal entity; it stops granting anything at once. */
export async function removeEntityRoleAction(idempotencyKey: string, id: string, roleId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removeEntityRole(idempotencyKey, id, roleId));
  refreshCima();
  return result;
}

/** [97] Records a provider for a legal entity, with the apps a person confirmed for it. */
export async function createProviderAction(idempotencyKey: string, entityId: string, input: ProviderInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().createProvider(idempotencyKey, entityId, input));
  refreshCima();
  return result;
}

/** [97] Changes a provider's legal name, services or affiliate flag. */
export async function updateProviderAction(idempotencyKey: string, entityId: string, providerId: string, input: ProviderInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateProvider(idempotencyKey, entityId, providerId, input));
  refreshCima();
  return result;
}

/** [97] A person confirms apps from the register as relying on a provider. */
export async function linkProviderAppsAction(idempotencyKey: string, entityId: string, providerId: string, appIds: string[]): Promise<ActionResult> {
  const result = await runAction(() => apiClient().linkProviderApps(idempotencyKey, entityId, providerId, appIds));
  refreshCima();
  return result;
}

/** [97] Records an outsourcing arrangement with a provider. */
export async function createArrangementAction(idempotencyKey: string, entityId: string, providerId: string, input: ArrangementInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().createArrangement(idempotencyKey, entityId, providerId, input));
  refreshCima();
  return result;
}

/** [97] Changes an outsourcing arrangement; a terminated one takes its exit and data-return evidence here. */
export async function updateArrangementAction(idempotencyKey: string, entityId: string, arrangementId: string, input: Partial<ArrangementInput>): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateArrangement(idempotencyKey, entityId, arrangementId, input));
  refreshCima();
  return result;
}

/** [97] Terminates an outsourcing arrangement: it and its history stay. */
export async function terminateArrangementAction(
  idempotencyKey: string,
  entityId: string,
  arrangementId: string,
  input: {terminatedOn: string | null; exitEvidence: string | null; dataReturnEvidence: string | null},
): Promise<ActionResult> {
  const result = await runAction(() => apiClient().terminateArrangement(idempotencyKey, entityId, arrangementId, input));
  refreshCima();
  return result;
}

/** [99] Records one area of an arrangement's due diligence. */
export async function recordDueDiligenceCheckAction(idempotencyKey: string, entityId: string, arrangementId: string, input: DueDiligenceCheckInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().recordDueDiligenceCheck(idempotencyKey, entityId, arrangementId, input));
  refreshCima();
  return result;
}

/** [98] Records a contract agreement with one of the entity's providers, with its first version of the terms. */
export async function createAgreementAction(idempotencyKey: string, entityId: string, input: AgreementInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().createAgreement(idempotencyKey, entityId, input));
  refreshCima();
  return result;
}

/** [99] Marks an arrangement's due diligence reviewed, once every area is recorded; the next review follows the policy. */
export async function reviewDueDiligenceAction(idempotencyKey: string, entityId: string, arrangementId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().reviewDueDiligence(idempotencyKey, entityId, arrangementId));
  refreshCima();
  return result;
}

/** [98] Changes an agreement's title, accountable owner or the arrangements it covers. */
export async function updateAgreementAction(idempotencyKey: string, entityId: string, agreementId: string, input: AgreementInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateAgreement(idempotencyKey, entityId, agreementId, input));
  refreshCima();
  return result;
}

/** [99] Asks for an exception to an arrangement's due diligence, until a date. Someone else approves it. */
export async function requestDueDiligenceExceptionAction(idempotencyKey: string, entityId: string, arrangementId: string, input: {reason: string; expiresOn: string | null}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().requestDueDiligenceException(idempotencyKey, entityId, arrangementId, input));
  refreshCima();
  return result;
}

/** [98] Records a new version of an agreement's terms; the earlier version and its clause review stay as they were. */
export async function addAgreementVersionAction(idempotencyKey: string, entityId: string, agreementId: string, input: Partial<AgreementTerms>): Promise<ActionResult> {
  const result = await runAction(() => apiClient().addAgreementVersion(idempotencyKey, entityId, agreementId, input));
  refreshCima();
  return result;
}

/** [99] Approves someone else's exception to an arrangement's due diligence. */
export async function approveDueDiligenceExceptionAction(idempotencyKey: string, entityId: string, arrangementId: string, exceptionId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().approveDueDiligenceException(idempotencyKey, entityId, arrangementId, exceptionId));
  refreshCima();
  return result;
}

/** [98] Records whether a clause of the current version is present, with its page and evidence. */
export async function recordClauseAction(idempotencyKey: string, entityId: string, clauseId: string, input: ClauseInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().recordClause(idempotencyKey, entityId, clauseId, input));
  refreshCima();
  return result;
}

/** [99] Adds a risk to a legal entity's risk register. */
export async function createRiskAction(idempotencyKey: string, entityId: string, input: RiskInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().createRisk(idempotencyKey, entityId, input));
  refreshCima();
  return result;
}

/** [98] A person approves a clause someone else recorded, such as an AI extraction. */
export async function approveClauseAction(idempotencyKey: string, entityId: string, clauseId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().approveClause(idempotencyKey, entityId, clauseId));
  refreshCima();
  return result;
}

/** [99] Changes a risk; a changed assessment needs approving again. */
export async function updateRiskAction(idempotencyKey: string, entityId: string, riskId: string, input: Partial<RiskInput>): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateRisk(idempotencyKey, entityId, riskId, input));
  refreshCima();
  return result;
}

/** [98] Adds an obligation under an agreement, with its owner and due date. */
export async function addObligationAction(idempotencyKey: string, entityId: string, agreementId: string, input: ObligationInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().addObligation(idempotencyKey, entityId, agreementId, input));
  refreshCima();
  return result;
}

/** [99] Approves someone else's risk assessment. */
export async function approveRiskAction(idempotencyKey: string, entityId: string, riskId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().approveRisk(idempotencyKey, entityId, riskId));
  refreshCima();
  return result;
}

/** [98] Changes an open obligation, or marks it met. */
export async function updateObligationAction(idempotencyKey: string, entityId: string, obligationId: string, input: ObligationInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateObligation(idempotencyKey, entityId, obligationId, input));
  refreshCima();
  return result;
}

/** [99] Records the entity's approved risk tolerance and its review intervals. */
export async function updateRiskPolicyAction(idempotencyKey: string, entityId: string, input: Partial<RiskPolicyInput>): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateRiskPolicy(idempotencyKey, entityId, input));
  refreshCima();
  return result;
}

/** [98] The compliance owner sets how many days before each notice deadline the entity is reminded. */
export async function setContractRemindersAction(idempotencyKey: string, entityId: string, offsetDays: number[]): Promise<ActionResult> {
  const result = await runAction(() => apiClient().setContractReminders(idempotencyKey, entityId, offsetDays));
  refreshCima();
  return result;
}

/** [102] The compliance owner sets how many days before each calendar task's due day the entity is reminded. */
export async function setCalendarRemindersAction(idempotencyKey: string, entityId: string, offsetDays: number[]): Promise<ActionResult> {
  const result = await runAction(() => apiClient().setCalendarReminders(idempotencyKey, entityId, offsetDays));
  refreshCima();
  return result;
}

/** [102] The compliance owner puts a failed or interrupted calendar reminder back in the queue. */
export async function retryCalendarDeliveryAction(idempotencyKey: string, entityId: string, deliveryId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().retryCalendarDelivery(idempotencyKey, entityId, deliveryId));
  refreshCima();
  return result;
}

/** [96] Links an application of the register to a legal entity as its asset, with its CIMA facts. */
export async function linkEntityAssetAction(idempotencyKey: string, id: string, input: Partial<AssetFactsInput> & {appId: string}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().linkEntityAsset(idempotencyKey, id, input));
  refreshCima();
  return result;
}

/** [96] Changes an asset's CIMA facts. */
export async function updateEntityAssetAction(idempotencyKey: string, id: string, assetId: string, input: Partial<AssetFactsInput>): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateEntityAsset(idempotencyKey, id, assetId, input));
  refreshCima();
  return result;
}

/** [96] The application stops being the entity's asset; it stays in the register. */
export async function removeEntityAssetAction(idempotencyKey: string, id: string, assetId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().removeEntityAsset(idempotencyKey, id, assetId));
  refreshCima();
  return result;
}

/** [96] Adds a link to evidence about an asset. */
export async function addAssetEvidenceAction(idempotencyKey: string, id: string, assetId: string, input: {url: string; label: string}): Promise<ActionResult> {
  const result = await runAction(() => apiClient().addAssetEvidence(idempotencyKey, id, assetId, input));
  refreshCima();
  return result;
}

/** [96] The dry run of an asset CSV import: what each row would do. */
export async function dryRunAssetImportAction(id: string, csv: string, onDuplicate: OnDuplicate): Promise<AppImportPlanResult> {
  let plan: ImportPlan | undefined;
  const result = await runAction(async () => {
    plan = await apiClient().dryRunAssetImport(id, csv, onDuplicate);
  });
  return {...result, plan};
}

/** [96] Saves the accepted rows without an error, and links each to the entity. */
export async function importAssetsAction(idempotencyKey: string, id: string, csv: string, options: {onDuplicate: OnDuplicate; planHash: string; acceptedLines: number[]}): Promise<AppImportResult> {
  let counts: AppImportCounts | undefined;
  const result = await runAction(async () => {
    counts = await apiClient().importAssets(idempotencyKey, id, csv, options);
  });
  refreshApps();
  refreshCima();
  return {...result, counts};
}

/** [94] The compliance owner or an Admin loads the latest version of a control pack, unreviewed. */
export async function loadControlPackAction(idempotencyKey: string, id: string, packKey: PackKey): Promise<ActionResult> {
  const result = await runAction(() => apiClient().loadControlPack(idempotencyKey, id, packKey));
  refreshCima();
  return result;
}

/** [94] The compliance owner or an Admin, signed in, reviews a pack version's source mapping with a note. */
export async function reviewControlPackAction(idempotencyKey: string, id: string, packId: string, note: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().reviewControlPack(idempotencyKey, id, packId, note));
  refreshCima();
  return result;
}

/** [94] The compliance owner or an Admin, signed in, publishes a reviewed version: it becomes the active one. */
export async function publishControlPackAction(idempotencyKey: string, id: string, packId: string, markObligationsApplicable: boolean): Promise<ActionResult> {
  const result = await runAction(() => apiClient().publishControlPack(idempotencyKey, id, packId, markObligationsApplicable));
  refreshCima();
  return result;
}

/** [94] A compliance owner or a contributor records a control's applicability or owner. */
export async function updateEntityControlAction(idempotencyKey: string, id: string, controlId: string, input: EntityControlInput): Promise<ActionResult> {
  const result = await runAction(() => apiClient().updateEntityControl(idempotencyKey, id, controlId, input));
  refreshCima();
  return result;
}

/** [94] A compliance owner or an independent reviewer approves a not-applicable rationale someone else wrote. */
export async function approveEntityControlAction(idempotencyKey: string, id: string, controlId: string): Promise<ActionResult> {
  const result = await runAction(() => apiClient().approveEntityControl(idempotencyKey, id, controlId));
  refreshCima();
  return result;
}
