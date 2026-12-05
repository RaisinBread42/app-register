import {eq} from 'drizzle-orm';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {COGNITO_FLOW_COOKIE, ENV, MEMBER_ROLE, PLAN, ROUTES, SIGN_IN_ERROR, UI_QUERY} from '@/lib/constants';
import {callApi, fetchFromRoutes} from '@/lib/api/test/client';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {authenticateSession} from '@/lib/services/sessions';
import {fakeCognito, idClaims, signedToken, TEST_COGNITO, type FakeCognito} from '@/lib/services/test/fake-cognito';
import {createFirstAdmin} from '@/lib/services/users';
import {publicApiClient} from '@/lib/ui/api-client';
import {finishCognitoSignIn, type CognitoSignInRequest} from '@/lib/ui/cognito-callback';
import {readFlowCookie, startCognitoSignIn, type CognitoFlow} from '@/lib/ui/cognito-flow';
import {keepSignedInAs, takeCognitoFlow} from '@/lib/ui/session-cookie';
import {startOwnWorkspaceAction} from './actions';
import SignInPage from './sign-in/page';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
/** The browser's cookies for this site, as the UI server reads and writes them. */
const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? {name, value: jar.get(name)} : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (cookie: string | {name: string}) => void jar.delete(typeof cookie === 'string' ? cookie : cookie.name),
  }),
}));

/**
 * [111] Sign-up in the browser's steps, minus the browser: the sign-in page offers someone in no workspace "Create your
 * workspace" (AC1), the name travels through a fresh Cognito sign-in to the API, local sign-in is unchanged (AC4), and
 * the page's words (AC5). Real route handlers on PGlite, a fake Cognito. Fictional people and example.test only.
 */

const APP_URL = 'http://register.test';
const COGNITO_ENV = {
  [ENV.authProvider]: 'cognito',
  [ENV.cognitoRegion]: TEST_COGNITO.region,
  [ENV.cognitoUserPoolId]: TEST_COGNITO.userPoolId,
  [ENV.cognitoClientId]: TEST_COGNITO.clientId,
  [ENV.cognitoDomain]: TEST_COGNITO.domain,
  [ENV.appPublicUrl]: 'https://app-register.example.test',
};
const QUINN = {sub: 'cognito-sub-quinn', email: 'quinn@example.test'};
/** Trust claims the product never makes (the guard in personal-data.test.ts). */
const TRUST_CLAIM = /audited|certified|certification|accredited|SOC ?2|ISO ?27001/i;

let cognito: FakeCognito;

/** The page as text, tags removed. */
async function signInPage(query: Record<string, string> = {}): Promise<string> {
  const html = renderToStaticMarkup(await SignInPage({searchParams: Promise.resolve(query)}));
  return html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
}

/** Where a server action sent the browser. */
async function redirectOf(action: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await action());
  } catch (error) {
    return String((error as {digest?: string}).digest ?? error).split(';')[2];
  }
}

/** Cognito signs Quinn in for this flow and sends the browser back with a code. */
function cognitoReturns(flow: CognitoFlow): URLSearchParams {
  const code = `code-${flow.state.slice(0, 8)}`;
  cognito.issue(code, flow.verifier, signedToken(idClaims({...QUINN, nonce: flow.nonce})));
  return new URLSearchParams({code, state: flow.state});
}

const signInThroughApi = (input: CognitoSignInRequest) => publicApiClient().signInWithCognito(input, '203.0.113.9');

beforeEach(async () => {
  t = await createTestDb();
  jar.clear();
  await createFirstAdmin(t.db, {setupPassword: 'setup', name: 'Morgan Admin', email: 'morgan@example.test', password: 'a long enough password'}, 'setup');
  cognito = fakeCognito();
  vi.stubEnv(ENV.appUrl, APP_URL);
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.startsWith(APP_URL) ? fetchFromRoutes(url, init) : cognito.fetch(url, init ?? {})));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const useCognito = () => Object.entries(COGNITO_ENV).forEach(([name, value]) => vi.stubEnv(name, value));

describe('[111] sign-up on the sign-in page', () => {
  it('AC1: someone signed in with Cognito in no workspace is offered "Create your workspace", and Create makes them its Admin, on the free plan, landing on its Overview', async () => {
    useCognito();
    const first = startCognitoSignIn(TEST_COGNITO, ROUTES.home).flow;
    const noWorkspace = await finishCognitoSignIn(first, cognitoReturns(first), signInThroughApi);
    expect(noWorkspace).toEqual({session: null, destination: `${ROUTES.signIn}?error=${SIGN_IN_ERROR.noWorkspace}`, signedInAs: QUINN.email});
    await keepSignedInAs(QUINN.email);

    const page = await signInPage({[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace});
    expect(page).toContain('Create your workspace');
    expect(page).toContain(`You're signed in as ${QUINN.email}`);
    expect(page).toContain('Workspace name');
    expect(page).not.toContain('Ask an Admin to invite you');

    // Create: the name goes with a fresh Cognito sign-in, which comes straight back.
    expect(await redirectOf(() => startOwnWorkspaceAction('Northwind Traders'))).toMatch(`https://${TEST_COGNITO.domain}/oauth2/authorize?`);
    expect(readFlowCookie(jar.get(COGNITO_FLOW_COOKIE))).toMatchObject({next: ROUTES.home, workspaceName: 'Northwind Traders'});
    const second = (await takeCognitoFlow()) as CognitoFlow;
    const started = await finishCognitoSignIn(second, cognitoReturns(second), signInThroughApi);

    expect(started.destination).toBe(ROUTES.home);
    const session = await authenticateSession(t.db, started.session?.token ?? '');
    expect(session?.role).toBe(MEMBER_ROLE.admin);
    const [own] = await t.db.select({name: workspaces.name, plan: workspaces.plan}).from(workspaces).where(eq(workspaces.id, session?.workspaceId ?? ''));
    expect(own).toEqual({name: 'Northwind Traders', plan: PLAN.free});
  });

  it('AC4: with AUTH_PROVIDER=local nothing changes: the password form, no sign-up words or form, and no way to start a workspace signed out', async () => {
    const before = (await t.db.select({id: workspaces.id}).from(workspaces)).length;

    const queries: Record<string, string>[] = [{}, {[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace}];
    for (const query of queries) {
      const page = await signInPage(query);
      expect(page).toContain('Use the email and password your Admin gave you.');
      expect(page).toContain('Password');
      expect(page).not.toMatch(/sign up|free workspace|Create your workspace|Workspace name/i);
    }
    expect(await startOwnWorkspaceAction('Northwind Traders')).toEqual({ok: false, error: expect.stringContaining('AWS Cognito')});
    expect(jar.has(COGNITO_FLOW_COOKIE)).toBe(false);
    const viaApi = await callApi('', 'POST', '/api/sessions/cognito', {key: null, body: {code: 'c', codeVerifier: 'v', nonce: 'n', workspaceName: 'Northwind Traders'}});
    expect(viaApi.status).toBe(404);
    expect((await t.db.select({id: workspaces.id}).from(workspaces)).length).toBe(before);
  });

  it('AC5: the sign-in page says anyone can sign up and start a free workspace, and claims no certification', async () => {
    useCognito();

    const page = await signInPage();

    expect(page).toContain('Anyone can sign up and start a free workspace.');
    expect(page).toContain('Sign in or create an account');
    expect(page).not.toMatch(TRUST_CLAIM);
    expect(await signInPage({[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace})).not.toMatch(TRUST_CLAIM);
  });
});
