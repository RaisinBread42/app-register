'use server';

import {redirect} from 'next/navigation';
import {ROUTES} from '@/lib/constants';
import {cognitoSettingsOrLog, isCognitoSignIn} from '@/lib/auth-provider';
import {isUuid} from '@/lib/db/ids';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {publicApiClient, type FirstAdminInput, type SessionStart} from '@/lib/ui/api-client';
import {startCognitoSignIn, type SignUpChoice} from '@/lib/ui/cognito-flow';
import {keepCognitoFlow, keepSession} from '@/lib/ui/session-cookie';
import {safeNextPath} from '@/lib/ui/ui-access';
import {workspaceNameProblem} from '@/lib/workspace-name';

/** [37] Signing in and first-run setup. The session token goes into an httpOnly cookie (`session-cookie.ts`). */

export async function signInAction(email: string, password: string, next: string | null): Promise<ActionResult> {
  let session: SessionStart | undefined;
  const result = await runAction(async () => {
    session = await publicApiClient().signIn(email, password);
  });
  if (!result.ok || !session) {
    return result;
  }
  await keepSession(session);
  redirect(safeNextPath(next, ROUTES.home));
}

/** [91] `next`: where to go once set up (only a path on this site), such as keeping a stack check. */
export async function setUpAction(input: FirstAdminInput, next: string | null = null): Promise<ActionResult> {
  let session: SessionStart | undefined;
  const result = await runAction(async () => {
    session = await publicApiClient().setUp(input);
  });
  if (!result.ok || !session) {
    return result;
  }
  await keepSession(session);
  redirect(safeNextPath(next, ROUTES.home));
}

/**
 * [111] "Create your workspace", for someone signed in with Cognito who is in no workspace yet: the name, checked by the
 * API's own rule first, goes with a fresh Cognito sign-in (Cognito still knows them, so it comes straight back), and the
 * API makes the workspace as they come back, only if they are still in none, and opens its Overview. Nothing here makes
 * a workspace or proves who anyone is. With local sign-in there is no sign-up, so it starts nothing.
 */
export async function startOwnWorkspaceAction(name: string): Promise<ActionResult> {
  const problem = workspaceNameProblem(name);
  if (problem) {
    return {ok: false, error: problem};
  }
  return signInAgainTo({workspaceName: name.trim()});
}

/**
 * [111] "Join ‹workspace›", for someone signed in with Cognito who is in no workspace yet: the invitation they chose goes
 * with a fresh Cognito sign-in, and the API accepts that one invitation as they come back, only if it is still open and
 * theirs, and opens the workspace's Overview. Nothing here accepts anything.
 */
export async function joinInvitedWorkspaceAction(invitationId: string): Promise<ActionResult> {
  if (!isUuid(invitationId)) {
    return {ok: false, error: 'This invitation is not open any more. Sign in again to see yours.'};
  }
  return signInAgainTo({invitationId});
}

/** [111] Signs the person in with Cognito once more, carrying what they chose; with local sign-in there is nothing to do. */
async function signInAgainTo(choice: SignUpChoice): Promise<ActionResult> {
  const settings = isCognitoSignIn() ? cognitoSettingsOrLog() : null;
  if (!settings) {
    return {ok: false, error: 'Starting or joining a workspace here needs sign-in with AWS Cognito. Ask your administrator.'};
  }
  const {url, flow} = startCognitoSignIn(settings, ROUTES.home, choice);
  await keepCognitoFlow(flow);
  redirect(url);
}
