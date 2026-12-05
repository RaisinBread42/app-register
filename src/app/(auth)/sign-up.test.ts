import {eq} from 'drizzle-orm';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {COGNITO_FLOW_COOKIE, COGNITO_INVITATIONS_COOKIE, ENV, MEMBER_ROLE, PLAN, ROUTES, SIGN_IN_ERROR, UI_QUERY, WORKSPACE_CREATE_RATE_LIMIT} from '@/lib/constants';
import {callApi, fetchFromRoutes} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {userActor} from '@/lib/services/actor';
import {authenticateSession, signIn} from '@/lib/services/sessions';
import {fakeCognito, idClaims, signedToken, TEST_COGNITO, type FakeCognito} from '@/lib/services/test/fake-cognito';
import {createFirstAdmin} from '@/lib/services/users';
import {inviteMember} from '@/lib/services/workspaces';
import {publicApiClient, type CognitoSignInRequest} from '@/lib/ui/api-client';
import {finishCognitoSignIn} from '@/lib/ui/cognito-callback';
import {readFlowCookie, startCognitoSignIn, type CognitoFlow} from '@/lib/ui/cognito-flow';
import {keepSignedInAs, takeCognitoFlow} from '@/lib/ui/session-cookie';
import {joinInvitedWorkspaceAction, startOwnWorkspaceAction} from './actions';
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
 * workspace" (AC1), or first Join for each invitation (AC2); the choice travels through a fresh Cognito sign-in to the
 * API; local sign-in has no sign-up and the same name rule and limits (AC4); the page's words (AC5). Real route
 * handlers on PGlite, a fake Cognito. Fictional people and example.test only.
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
const PASSWORD = 'a long enough password';
/** Trust claims the product never makes (the guard in personal-data.test.ts). */
const TRUST_CLAIM = /audited|certified|certification|accredited|SOC ?2|ISO ?27001/i;

let cognito: FakeCognito;
let contosoId: string;
let morganId: string;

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
  ({workspaceId: contosoId, userId: morganId} = await createFirstAdmin(t.db, {setupPassword: 'setup', name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, 'setup'));
  await t.db.update(workspaces).set({name: 'Contoso'}).where(eq(workspaces.id, contosoId));
  cognito = fakeCognito();
  vi.stubEnv(ENV.appUrl, APP_URL);
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.startsWith(APP_URL) ? fetchFromRoutes(url, init) : cognito.fetch(url, init ?? {})));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const useCognito = () => Object.entries(COGNITO_ENV).forEach(([name, value]) => vi.stubEnv(name, value));
const workspaceCount = async () => (await t.db.select({id: workspaces.id}).from(workspaces)).length;

/** Quinn's first Cognito sign-in: in no workspace, so the callback keeps the email and invitations for the sign-in page. */
async function signInInNoWorkspace() {
  const flow = startCognitoSignIn(TEST_COGNITO, ROUTES.home).flow;
  const outcome = await finishCognitoSignIn(flow, cognitoReturns(flow), signInThroughApi);
  await keepSignedInAs(outcome.signedInAs ?? '', outcome.invitations);
  return outcome;
}

describe('[111] sign-up on the sign-in page', () => {
  it('AC1: someone signed in with Cognito in no workspace is offered "Create your workspace", and Create makes them its Admin, on the free plan, landing on its Overview', async () => {
    useCognito();
    const noWorkspace = await signInInNoWorkspace();
    expect(noWorkspace).toEqual({session: null, destination: `${ROUTES.signIn}?error=${SIGN_IN_ERROR.noWorkspace}`, signedInAs: QUINN.email, invitations: []});

    const page = await signInPage({[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace});
    expect(page).toContain('Create your workspace');
    expect(page).toContain(`You're signed in as ${QUINN.email}`);
    expect(page).toContain('Workspace name');
    expect(page).not.toContain('Join');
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

  it('AC2: someone invited sees the invitation first, with Join as the one primary action, and joins with one click instead of creating a workspace', async () => {
    useCognito();
    const invitationId = await inviteMember(t.db, contosoId, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId));
    const before = await workspaceCount();
    await signInInNoWorkspace();

    const html = renderToStaticMarkup(await SignInPage({searchParams: Promise.resolve({[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace})}));
    const page = await signInPage({[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace});
    expect(page).toContain("You're invited");
    expect(page.indexOf('Join Contoso')).toBeLessThan(page.indexOf('Workspace name'));
    expect(page).toContain('As Member, invited by Morgan Admin');
    expect(html.match(/data-variant="primary"/g)).toHaveLength(1);
    expect(html.indexOf('data-variant="primary"')).toBeLessThan(html.indexOf('Join Contoso'));

    // Join: the invitation goes with a fresh Cognito sign-in, which comes straight back into Contoso.
    expect(await redirectOf(() => joinInvitedWorkspaceAction(invitationId))).toMatch(`https://${TEST_COGNITO.domain}/oauth2/authorize?`);
    const flow = (await takeCognitoFlow()) as CognitoFlow;
    expect(flow).toMatchObject({next: ROUTES.home, invitationId, workspaceName: ''});
    const joined = await finishCognitoSignIn(flow, cognitoReturns(flow), signInThroughApi);

    expect(joined.destination).toBe(ROUTES.home);
    expect(await authenticateSession(t.db, joined.session?.token ?? '')).toMatchObject({workspaceId: contosoId, role: MEMBER_ROLE.member});
    expect(await workspaceCount()).toBe(before);
  });

  it('with several invitations no Join stands out (R1-1): each names who invited, newest first, and any that do not fit in the cookie are counted', async () => {
    useCognito();
    const real = {id: newId(), workspaceName: 'Contoso Real', role: MEMBER_ROLE.admin, invitedBy: 'Avery Admin'};
    const spam = Array.from({length: 40}, (_, index) => ({id: newId(), workspaceName: `Northwind Traders Holdings ${index}`, role: MEMBER_ROLE.member, invitedBy: 'Mallory Stranger'}));
    await keepSignedInAs(QUINN.email, [real, ...spam]);

    const html = renderToStaticMarkup(await SignInPage({searchParams: Promise.resolve({[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace})}));
    const page = await signInPage({[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace});

    expect(html).not.toContain('data-variant="primary"');
    expect(page.indexOf('Join Contoso Real')).toBeLessThan(page.indexOf('Join Northwind'));
    expect(page).toContain('As Admin, invited by Avery Admin');
    expect(page).toContain('As Member, invited by Mallory Stranger');
    const shown = page.match(/Join (Contoso|Northwind)/g)?.length ?? 0;
    expect(page).toContain(`${41 - shown} more invitations are waiting.`);
    expect(shown).toBeGreaterThan(1);
    // The browser keeps the cookie: well under its 4,096 bytes.
    expect((jar.get(COGNITO_INVITATIONS_COOKIE) ?? '').length).toBeLessThan(4_000);
  });

  it('a name the API refuses (a pasted tab, a line separator, too long) is refused on the form with its reason, before going to Cognito', async () => {
    useCognito();

    for (const name of ['Northwind\tTraders', 'Northwind\u2028Traders', 'N'.repeat(81)]) {
      expect(await startOwnWorkspaceAction(name)).toEqual({ok: false, error: expect.stringMatching(/one line|longer than 80/)});
    }
    expect(await joinInvitedWorkspaceAction('not-an-invitation')).toEqual({ok: false, error: expect.any(String)});
    expect(jar.has(COGNITO_FLOW_COOKIE)).toBe(false);
  });

  it('AC4: with AUTH_PROVIDER=local there is no public sign-up, and the name rule and creation limits are the same as with Cognito', async () => {
    const before = await workspaceCount();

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
    expect(await workspaceCount()).toBe(before);

    // Signed in with a password, the same name rule and the same limit as with Cognito.
    const morgan = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    expect((await callApi(morgan, 'POST', '/api/workspaces', {body: {name: 'Acme\tLtd'}})).status).toBe(400);
    const recently = new Date(Date.now() - 60_000);
    const made = Array.from({length: WORKSPACE_CREATE_RATE_LIMIT}, (_, index) => ({id: newId(), name: `Client ${index}`, slug: `client-${index}`, createdByUserId: morganId, createdAt: recently}));
    await t.db.insert(workspaces).values(made);
    expect((await callApi(morgan, 'POST', '/api/workspaces', {body: {name: 'One too many'}})).status).toBe(429);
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
