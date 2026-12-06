import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {COGNITO_SIGN_IN_REFERENCE_COOKIE, ENV, HTTP_STATUS, JSON_CONTENT_TYPE, ROUTES, SESSION_COOKIE} from '@/lib/constants';
import {TEST_COGNITO} from '@/lib/services/test/fake-cognito';
import {cognitoSignOutUrl} from '@/lib/ui/cognito-flow';
import {signOutAction} from './actions';

/**
 * ADV82 AC4 "Sign out ends both the App Register session and the Cognito session". The App Register session can end
 * on its own (an Admin removed the person, it expired, another tab signed out with local sign-in before the switch):
 * the sign-out call to the API then answers 401. Does the browser still go to Cognito's /logout?
 */

const deleted: unknown[] = [];
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
vi.mock('next/headers', () => ({
  cookies: async () => ({get: () => ({value: 'ars_ended-session'}), delete: (cookie: unknown) => void deleted.push(cookie)}),
}));

const COGNITO_ENV = {
  [ENV.authProvider]: 'cognito',
  [ENV.cognitoRegion]: TEST_COGNITO.region,
  [ENV.cognitoUserPoolId]: TEST_COGNITO.userPoolId,
  [ENV.cognitoClientId]: TEST_COGNITO.clientId,
  [ENV.cognitoDomain]: TEST_COGNITO.domain,
  [ENV.appPublicUrl]: 'https://app-register.example.test',
  [ENV.appUrl]: 'http://register.test',
};

async function redirectOf(action: () => Promise<unknown>): Promise<string> {
  try {
    await action();
    return 'no redirect';
  } catch (error) {
    const digest = String((error as {digest?: string}).digest ?? error);
    return digest.split(';')[2] ?? digest;
  }
}

describe('ADV82 sign-out with AWS Cognito', () => {
  beforeEach(() => {
    deleted.length = 0;
    Object.entries(COGNITO_ENV).forEach(([name, value]) => vi.stubEnv(name, value));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('control: a live session ends and the browser goes to Cognito /logout', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, {status: HTTP_STATUS.noContent}));

    expect(await redirectOf(signOutAction)).toBe(cognitoSignOutUrl(TEST_COGNITO));
  });

  it('ADV82-1 AC4: when the App Register session already ended (API 401), Cognito’s session is still ended', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(JSON.stringify({error: 'Session ended'}), {status: HTTP_STATUS.unauthorized, headers: {'content-type': JSON_CONTENT_TYPE}}),
    );

    const destination = await redirectOf(signOutAction);

    // [111] With the sign-in page's reference to someone in no workspace yet, if this browser has one.
    expect(deleted, 'the App Register cookie is cleared').toEqual([SESSION_COOKIE, {name: COGNITO_SIGN_IN_REFERENCE_COOKIE, path: ROUTES.signIn}]);
    expect(destination, 'the browser must reach Cognito /logout, or Cognito signs the next person straight back in').toBe(cognitoSignOutUrl(TEST_COGNITO));
  });
});
