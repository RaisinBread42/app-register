import {createHash} from 'node:crypto';
import {describe, expect, it, vi} from 'vitest';
import {ROUTES} from '@/lib/constants';
import {cognitoConfig} from '@/lib/auth-provider';
import {TEST_COGNITO} from '@/lib/services/test/fake-cognito';
import {ApiError, type CognitoSessionStart} from './api-client';
import {finishCognitoSignIn} from './cognito-callback';
import {cognitoSignOutUrl, flowCookieValue, readFlowCookie, startCognitoSignIn, type CognitoFlow} from './cognito-flow';

/** [82] The browser's side of signing in with AWS Cognito: the start, the callback's state and cookie checks, sign-out. */

const SESSION: CognitoSessionStart = {token: 'ars_token', expiresAt: '2026-12-08T10:00:00.000Z', workspace: {id: 'w1', name: 'Contoso'}};
const FULL_ENV = {
  AUTH_PROVIDER: 'cognito',
  COGNITO_REGION: 'eu-west-2',
  COGNITO_USER_POOL_ID: 'eu-west-2_TestPool1',
  COGNITO_CLIENT_ID: 'test-client-id',
  COGNITO_DOMAIN: 'app-register-test.auth.eu-west-2.amazoncognito.com',
  APP_PUBLIC_URL: 'https://app-register.example.test',
};

function callback(flow: CognitoFlow | null, params: Record<string, string>, signIn = vi.fn(async () => SESSION)) {
  return {outcome: finishCognitoSignIn(flow, new URLSearchParams(params), signIn), signIn};
}

describe('[82] signing in with AWS Cognito in the browser', () => {
  it('AC1: Sign in goes to Cognito managed login with the code flow, S256 PKCE, state, nonce and the callback URL', () => {
    const {url, flow} = startCognitoSignIn(TEST_COGNITO, '/notices');

    const sent = new URL(url);
    expect(`${sent.origin}${sent.pathname}`).toBe(`https://${TEST_COGNITO.domain}/oauth2/authorize`);
    expect(Object.fromEntries(sent.searchParams)).toEqual({
      response_type: 'code',
      client_id: TEST_COGNITO.clientId,
      redirect_uri: TEST_COGNITO.callbackUrl,
      scope: 'openid email profile',
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    expect(new Set([flow.state, flow.nonce, flow.verifier]).size).toBe(3);
    expect(readFlowCookie(flowCookieValue(flow))).toEqual(flow);
  });

  it('the Cognito settings come from the environment, and a half configuration names only what is missing', () => {
    expect(cognitoConfig(FULL_ENV).settings).toEqual({...TEST_COGNITO});
    const half = cognitoConfig({...FULL_ENV, COGNITO_CLIENT_ID: '', COGNITO_DOMAIN: 'https://not-a-host/x'});
    expect(half).toEqual({settings: null, missing: ['COGNITO_CLIENT_ID', 'COGNITO_DOMAIN']});
  });

  it('a matching state and flow hand the code, the verifier and the nonce to the API, then go to the page asked for', async () => {
    const {flow} = startCognitoSignIn(TEST_COGNITO, '/notices?status=new');
    const {outcome, signIn} = callback(flow, {code: 'the-code', state: flow.state});

    expect(await outcome).toEqual({session: SESSION, destination: '/notices?status=new'});
    expect(signIn).toHaveBeenCalledWith({code: 'the-code', codeVerifier: flow.verifier, nonce: flow.nonce});
  });

  it('AC4: signing out also ends the Cognito session, which then returns to sign-in', () => {
    const url = new URL(cognitoSignOutUrl(TEST_COGNITO));

    expect(`${url.origin}${url.pathname}`).toBe(`https://${TEST_COGNITO.domain}/logout`);
    expect(Object.fromEntries(url.searchParams)).toEqual({client_id: TEST_COGNITO.clientId, logout_uri: TEST_COGNITO.signOutUrl});
  });

  describe('refuses, without calling the API, and says why in words', () => {
    it('a state that does not match this browser’s flow', async () => {
      const {flow} = startCognitoSignIn(TEST_COGNITO, '/');
      const {outcome, signIn} = callback(flow, {code: 'c', state: 'attacker-state'});

      expect(await outcome).toEqual({session: null, destination: `${ROUTES.signIn}?error=failed`});
      expect(signIn).not.toHaveBeenCalled();
    });

    it('a missing or already used flow cookie (the callback deletes it as it reads it)', async () => {
      const {outcome, signIn} = callback(readFlowCookie(undefined), {code: 'c', state: 's'});

      expect(await outcome).toEqual({session: null, destination: `${ROUTES.signIn}?error=expired`});
      expect(signIn).not.toHaveBeenCalled();
      expect(readFlowCookie('tampered.value')).toBeNull();
    });

    it('an error from Cognito, or no code', async () => {
      const {flow} = startCognitoSignIn(TEST_COGNITO, '/');
      const {outcome, signIn} = callback(flow, {error: 'access_denied', state: flow.state});

      expect((await outcome).destination).toBe(`${ROUTES.signIn}?error=failed`);
      expect(signIn).not.toHaveBeenCalled();
    });
  });

  it('an unverified email reads as such, and any other refusal as a plain failure', async () => {
    const {flow} = startCognitoSignIn(TEST_COGNITO, '/');
    const unverified = callback(flow, {code: 'c', state: flow.state}, vi.fn(async () => Promise.reject(new ApiError(403, 'x', 'unverified-email'))));
    const refused = callback(flow, {code: 'c', state: flow.state}, vi.fn(async () => Promise.reject(new ApiError(401, 'x'))));

    expect((await unverified.outcome).destination).toBe(`${ROUTES.signIn}?error=unverified-email`);
    expect((await refused.outcome).destination).toBe(`${ROUTES.signIn}?error=failed`);
  });

  it('someone in no workspace yet gets no session; [111] the sign-in page gets only the API\'s reference to them, and without one sign-in is not set up', async () => {
    const {flow} = startCognitoSignIn(TEST_COGNITO, '/');
    const reject = vi.fn(async () => Promise.reject(new ApiError(403, 'x', 'no-workspace', 'a-sealed-reference')));
    const noKey = vi.fn(async () => Promise.reject(new ApiError(403, 'x', 'no-workspace', null)));

    expect(await callback(flow, {code: 'c', state: flow.state}, reject).outcome).toEqual({
      session: null,
      destination: `${ROUTES.signIn}?error=no-workspace`,
      signInReference: 'a-sealed-reference',
    });
    expect(await callback(flow, {code: 'c', state: flow.state}, noKey).outcome).toEqual({session: null, destination: `${ROUTES.signIn}?error=not-configured`});
  });

  it('[111] starting a workspace past the rate limit (429) reads as such, with no session', async () => {
    const {flow} = startCognitoSignIn(TEST_COGNITO, '/', {workspaceName: 'Northwind Traders'});
    const limited = vi.fn(async () => Promise.reject(new ApiError(429, 'Too many workspaces')));

    expect(await callback(flow, {code: 'c', state: flow.state}, limited).outcome).toEqual({session: null, destination: `${ROUTES.signIn}?error=too-many-workspaces`});
    expect(limited).toHaveBeenCalledWith({code: 'c', codeVerifier: flow.verifier, nonce: flow.nonce, workspaceName: 'Northwind Traders'});
  });

  it.each(['https://evil.example.test/', '//evil.example.test/x', '/\\evil.example.test', 'javascript:alert(1)'])(
    'never sends the browser off this site after signing in: next = %s',
    async (next) => {
      const flow = readFlowCookie(flowCookieValue({state: 's', nonce: 'n', verifier: 'v', next, invitationId: '', workspaceName: ''})) as CognitoFlow;
      const {outcome} = callback(flow, {code: 'c', state: 's'});

      expect((await outcome).destination).toBe(ROUTES.home);
    },
  );
});
