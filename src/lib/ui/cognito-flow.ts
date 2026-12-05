import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {
  COGNITO_CODE_CHALLENGE_METHOD,
  COGNITO_FLOW_MINUTES,
  COGNITO_PATH,
  COGNITO_RANDOM_BYTES,
  COGNITO_RESPONSE_TYPE,
  COGNITO_SCOPES,
  OAUTH_PARAM,
} from '@/lib/constants';
import type {CognitoSettings} from '@/lib/auth-provider';

/**
 * [82] The browser's side of signing in with AWS Cognito managed login, on the UI server: the authorization code grant
 * with PKCE (S256), `state` and `nonce`. A fresh verifier, state and nonce per sign-in wait, with the page to return
 * to, in a short-lived httpOnly cookie scoped to the callback; the callback reads it once and deletes it. Cognito's
 * sign-out URL ends its own session too. The code exchange and the ID token checks are the API's (`services/cognito.ts`).
 */

/**
 * One sign-in attempt, between leaving for Cognito and coming back. `next` is a path on this site. [111] What someone in
 * no workspace chose on the sign-in page, done once they are signed in again ('' for none): `invitationId`, the
 * invitation to join, or `workspaceName`, the workspace to start.
 */
export type CognitoFlow = {state: string; nonce: string; verifier: string; next: string; invitationId: string; workspaceName: string};
/** [111] What the person chose to do once signed in: join an invitation or start a workspace (neither by default). */
export type SignUpChoice = Partial<Pick<CognitoFlow, 'invitationId' | 'workspaceName'>>;

/** How long the flow cookie lives: long enough to sign up and confirm an email, short enough not to linger. */
export const COGNITO_FLOW_SECONDS = COGNITO_FLOW_MINUTES * 60;

const FLOW_SEPARATOR = '.';
const FLOW_PARTS = 6;
const encoded = (value: string) => Buffer.from(value).toString('base64url');
const decoded = (value: string) => Buffer.from(value, 'base64url').toString();

function randomValue(): string {
  return randomBytes(COGNITO_RANDOM_BYTES).toString('base64url');
}

/** A fresh flow for one sign-in, and the managed-login URL that starts it. */
export function startCognitoSignIn(settings: CognitoSettings, next: string, choice: SignUpChoice = {}): {url: string; flow: CognitoFlow} {
  const flow: CognitoFlow = {
    state: randomValue(),
    nonce: randomValue(),
    verifier: randomValue(),
    next,
    invitationId: choice.invitationId ?? '',
    workspaceName: choice.workspaceName ?? '',
  };
  const url = new URL(COGNITO_PATH.authorize, `https://${settings.domain}`);
  url.search = new URLSearchParams({
    [OAUTH_PARAM.responseType]: COGNITO_RESPONSE_TYPE,
    [OAUTH_PARAM.clientId]: settings.clientId,
    [OAUTH_PARAM.redirectUri]: settings.callbackUrl,
    [OAUTH_PARAM.scope]: COGNITO_SCOPES,
    [OAUTH_PARAM.state]: flow.state,
    [OAUTH_PARAM.nonce]: flow.nonce,
    [OAUTH_PARAM.codeChallenge]: createHash('sha256').update(flow.verifier).digest('base64url'),
    [OAUTH_PARAM.codeChallengeMethod]: COGNITO_CODE_CHALLENGE_METHOD,
  }).toString();
  return {url: url.toString(), flow};
}

/**
 * The flow as one cookie value: state, nonce and verifier (base64url), then the next page, the invitation id and the
 * workspace name in base64url, joined by dots. [111] A cookie in an older format is not read: that sign-in starts again.
 */
export function flowCookieValue(flow: CognitoFlow): string {
  return [flow.state, flow.nonce, flow.verifier, encoded(flow.next), encoded(flow.invitationId), encoded(flow.workspaceName)].join(FLOW_SEPARATOR);
}

/** The flow a cookie holds, or null when it is missing or not one this server wrote. */
export function readFlowCookie(value: string | undefined): CognitoFlow | null {
  const parts = value?.split(FLOW_SEPARATOR) ?? [];
  if (parts.length !== FLOW_PARTS || parts.slice(0, 3).some((part) => !part)) {
    return null;
  }
  const [state, nonce, verifier, next, invitationId, workspaceName] = parts;
  return {state, nonce, verifier, next: decoded(next), invitationId: decoded(invitationId), workspaceName: decoded(workspaceName)};
}

/** True when the state Cognito sent back is the one this browser's flow started with (constant time). */
export function isSameState(flow: CognitoFlow, returned: string | null): boolean {
  if (returned === null) {
    return false;
  }
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(flow.state), digest(returned));
}

/** Where to send the browser to end the Cognito session too; Cognito then sends it back to sign-in. */
export function cognitoSignOutUrl(settings: CognitoSettings): string {
  const url = new URL(COGNITO_PATH.logout, `https://${settings.domain}`);
  url.search = new URLSearchParams({[OAUTH_PARAM.clientId]: settings.clientId, [OAUTH_PARAM.logoutUri]: settings.signOutUrl}).toString();
  return url.toString();
}
