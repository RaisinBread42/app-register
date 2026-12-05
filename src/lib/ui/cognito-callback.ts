import {HTTP_STATUS, OAUTH_PARAM, ROUTES, SIGN_IN_ERROR, SIGN_IN_ERRORS, UI_QUERY, type SignInError} from '@/lib/constants';
import {ApiError, type CognitoSessionStart, type CognitoSignInRequest} from './api-client';
import {isSameState, type CognitoFlow} from './cognito-flow';
import {safeNextPath} from './ui-access';

/**
 * [82] What `/auth/callback` does when Cognito sends the browser back: the flow this browser started must still be
 * there (it is read once) and its state must match; then the API exchanges the code and verifies the ID token, and the
 * person goes to the page they asked for, in their starting workspace. Anything else goes back to sign-in with a reason
 * in words, never the token or what Cognito said. Someone in no workspace yet gets no session: the sign-in page names
 * the email they signed in with, offers Join for each of their open invitations and to start their own workspace
 * ([111]). What they choose rides in the next flow, and the API does it as they come back.
 */

/**
 * [111] `signInReference`: for someone Cognito signed in who is in no workspace yet, the API's sealed, short-lived
 * reference to them, which the sign-in page asks for their email and open invitations with.
 */
export type CallbackOutcome = {session: CognitoSessionStart | null; destination: string; signInReference?: string};

type SignInWithCognito = (input: CognitoSignInRequest) => Promise<CognitoSessionStart>;

export async function finishCognitoSignIn(flow: CognitoFlow | null, params: URLSearchParams, signIn: SignInWithCognito): Promise<CallbackOutcome> {
  if (!flow) {
    console.warn('Cognito sign-in refused: no sign-in was started in this browser, or it was already used');
    return refused(SIGN_IN_ERROR.expired);
  }
  if (!isSameState(flow, params.get(OAUTH_PARAM.state))) {
    console.warn('Cognito sign-in refused: state does not match');
    return refused(SIGN_IN_ERROR.failed);
  }
  const code = params.get(OAUTH_PARAM.code);
  if (params.get(OAUTH_PARAM.error) || !code) {
    console.warn('Cognito sign-in refused: Cognito returned no code');
    return refused(SIGN_IN_ERROR.failed);
  }
  try {
    const session = await signIn({
      code,
      codeVerifier: flow.verifier,
      nonce: flow.nonce,
      ...(flow.invitationId ? {invitationId: flow.invitationId} : {}),
      ...(flow.workspaceName ? {workspaceName: flow.workspaceName} : {}),
    });
    return {session, destination: safeNextPath(flow.next, ROUTES.home)};
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.tooManyRequests) {
      return refused(SIGN_IN_ERROR.tooManyWorkspaces);
    }
    if (error instanceof ApiError && error.status === HTTP_STATUS.forbidden && SIGN_IN_ERRORS.includes(error.code as SignInError)) {
      return error.code === SIGN_IN_ERROR.noWorkspace ? waitingForWorkspace(error.reference) : refused(error.code as SignInError);
    }
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      return refused(SIGN_IN_ERROR.notConfigured);
    }
    console.warn('Cognito sign-in refused by the API', {name: error instanceof Error ? error.name : typeof error});
    return refused(SIGN_IN_ERROR.failed);
  }
}

/**
 * [111] Someone in no workspace goes to the sign-in page with the reference that lists their invitations. Without one
 * (the server has no CREDENTIALS_KEY to seal it) the page could not show their invitations, so sign-in is not set up.
 */
function waitingForWorkspace(reference: string | null): CallbackOutcome {
  return reference ? {...refused(SIGN_IN_ERROR.noWorkspace), signInReference: reference} : refused(SIGN_IN_ERROR.notConfigured);
}

/** The sign-in page with a reason it can put in words. */
export function signInWithError(reason: SignInError): string {
  return `${ROUTES.signIn}?${new URLSearchParams({[UI_QUERY.signInError]: reason})}`;
}

function refused(reason: SignInError): CallbackOutcome {
  return {session: null, destination: signInWithError(reason)};
}
