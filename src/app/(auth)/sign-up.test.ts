import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  API_HEADER,
  COGNITO_FLOW_COOKIE,
  COGNITO_SIGN_IN_REFERENCE_COOKIE,
  COGNITO_SIGNED_IN_AS_MINUTES,
  ENV,
  EXTERNAL_SIGN_IN_PASSWORD_HASH,
  MEMBER_ROLE,
  MS_PER_SECOND,
  PLAN,
  ROUTES,
  SESSION_COOKIE,
  SIGN_IN_ERROR,
  UI_QUERY,
  WORKSPACE_CREATE_RATE_LIMIT,
} from '@/lib/constants';
import {callApi, fetchFromRoutes} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {apiKeyActor, userActor} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {authenticateSession, signIn} from '@/lib/services/sessions';
import {signInReference} from '@/lib/services/sign-in-reference';
import {fakeCognito, idClaims, signedToken, TEST_COGNITO, type FakeCognito} from '@/lib/services/test/fake-cognito';
import {createFirstAdmin} from '@/lib/services/users';
import {createWorkspace, inviteMember} from '@/lib/services/workspaces';
import {publicApiClient, type CognitoSignInRequest} from '@/lib/ui/api-client';
import {finishCognitoSignIn} from '@/lib/ui/cognito-callback';
import {readFlowCookie, startCognitoSignIn, type CognitoFlow} from '@/lib/ui/cognito-flow';
import {keepCognitoFlow, takeCognitoFlow} from '@/lib/ui/session-cookie';
import {signOutAction} from '../(register)/actions';
import {joinInvitedWorkspaceAction, startOwnWorkspaceAction} from './actions';
import {GET as cognitoCallback} from './auth/callback/route';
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
  // [111] Seals the sign-in page's reference.
  [ENV.credentialsKey]: randomBytes(32).toString('base64'),
};
const QUINN = {sub: 'cognito-sub-quinn', email: 'quinn@example.test'};
const PASSWORD = 'a long enough password';
const NO_WORKSPACE = {[UI_QUERY.signInError]: SIGN_IN_ERROR.noWorkspace};
/** The longest names a stranger can choose: a 100-character display name and 80-character workspace names, in CJK. */
const LONG_PERSON_NAME = '山田花子'.repeat(25);
const longWorkspaceName = (index: number) => `${'東京商事株式会社'.repeat(10).slice(0, 78)}${String(index).padStart(2, '0')}`;
/** Trust claims the product never makes (the guard in personal-data.test.ts). */
const TRUST_CLAIM = /audited|certified|certification|accredited|SOC ?2|ISO ?27001/i;

let cognito: FakeCognito;
let contosoId: string;
let morganId: string;

/** The page as HTML. */
async function signInHtml(query: Record<string, string> = {}): Promise<string> {
  return renderToStaticMarkup(await SignInPage({searchParams: Promise.resolve(query)}));
}

/** The page as text, tags removed. */
const asText = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const signInPage = async (query: Record<string, string> = {}) => asText(await signInHtml(query));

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

/** Cognito signs Quinn in for the flow this browser keeps and returns to the real callback route; answers where it sends the browser. */
async function cognitoCallsBack(): Promise<string> {
  const flow = readFlowCookie(jar.get(COGNITO_FLOW_COOKIE)) as CognitoFlow;
  const callback = new Request(`${APP_URL}${ROUTES.authCallback}?${cognitoReturns(flow)}`, {headers: {[API_HEADER.forwardedFor]: '203.0.113.9'}});
  return redirectOf(() => cognitoCallback(callback));
}

/** Quinn signs in with Cognito, in no workspace, through the real callback route; answers where it sends the browser. */
async function signInInNoWorkspace(): Promise<string> {
  const {flow} = startCognitoSignIn(TEST_COGNITO, ROUTES.home);
  await keepCognitoFlow(flow);
  return cognitoCallsBack();
}

/** The invitations the sign-in page's reference lists, asked of the API as the page asks. */
const listedBy = (reference: string) => callApi('', 'POST', '/api/sessions/cognito/invitations', {key: null, body: {reference}});

/** A person with a verified email, as Cognito sign-in makes them (fictional .test domains only). */
async function newVerifiedPerson(name: string, email: string): Promise<string> {
  const id = newId();
  await t.db.insert(users).values({id, name, email, passwordHash: EXTERNAL_SIGN_IN_PASSWORD_HASH, emailVerifiedAt: new Date()});
  return id;
}

/**
 * Strangers inviting Quinn, under the longest names, from a new workspace each time (`index`: the how-manyth). One account
 * starts WORKSPACE_CREATE_RATE_LIMIT workspaces an hour, so a long run takes several.
 */
function strangersInvitingQuinn(): (index: number) => Promise<void> {
  const strangers: string[] = [];
  return async (index) => {
    const which = Math.floor(index / WORKSPACE_CREATE_RATE_LIMIT);
    strangers[which] ??= await newVerifiedPerson(LONG_PERSON_NAME, `stranger${which}@mallory-mail.test`);
    const workspace = await createWorkspace(t.db, strangers[which], longWorkspaceName(index), null, new Date(), `198.51.100.${index + 1}`);
    await inviteMember(t.db, workspace.id, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor(LONG_PERSON_NAME, strangers[which]));
  };
}

describe('[111] sign-up on the sign-in page', () => {
  it('AC1: someone signed in with Cognito in no workspace is offered "Create your workspace", and Create makes them its Admin, on the free plan, landing on its Overview', async () => {
    useCognito();
    expect(await signInInNoWorkspace()).toBe(`${ROUTES.signIn}?error=${SIGN_IN_ERROR.noWorkspace}`);
    // [111] Only the API's sealed reference is kept for the page: no email, no invitation.
    expect([...jar.keys()]).toEqual([COGNITO_SIGN_IN_REFERENCE_COOKIE]);
    expect(jar.get(COGNITO_SIGN_IN_REFERENCE_COOKIE)).not.toMatch(/quinn/i);

    const page = await signInPage(NO_WORKSPACE);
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

    const html = await signInHtml(NO_WORKSPACE);
    const page = asText(html);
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

  it('a stranger cannot crowd out a real invitation (R2-1): with 5, 10 and 25 of theirs under the longest names, every invitation is offered, the real one too, none stands out, and no cookie holds any', async () => {
    useCognito();
    await inviteMember(t.db, contosoId, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId), new Date(Date.now() - 600_000));
    const strangerInvites = strangersInvitingQuinn();
    let sent = 0;

    for (const total of [5, 10, 25]) {
      while (sent < total) {
        await strangerInvites(sent);
        sent += 1;
      }
      await signInInNoWorkspace();
      const html = await signInHtml(NO_WORKSPACE);
      const page = asText(html);

      expect({total, offered: page.match(/Join (Contoso|東京)/g)?.length, contoso: page.includes('Join Contoso'), primary: html.includes('data-variant="primary"')}).toEqual({
        total,
        offered: total + 1,
        contoso: true,
        primary: false,
      });
      expect(page).not.toMatch(/more invitations? (is|are) waiting/);
      // Every cookie stays one a browser keeps (under 4,096 bytes), and none holds an invitation, a name or an email.
      for (const [name, value] of jar) {
        expect(Buffer.byteLength(`${name}=${value}`)).toBeLessThan(4_096);
        expect(value).not.toMatch(/Contoso|東京|山田|Morgan|@/);
      }
    }
  });

  it("a copy of a real invitation reads differently (R2-2): the same workspace and inviter names, but the inviter's email domain differs; an API key's says so; no address shown, and no domain logged", async () => {
    useCognito();
    // Morgan signs in with Cognito, which verified morgan@example.test.
    await t.db.update(users).set({emailVerifiedAt: new Date()}).where(eq(users.id, morganId));
    await inviteMember(t.db, contosoId, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId), new Date(Date.now() - 600_000));
    // A stranger copies both names: they are theirs to choose. Their verified email is at a domain they control.
    const copier = await newVerifiedPerson('Morgan Admin', 'morgan.admin@contoso-support.test');
    const copy = await createWorkspace(t.db, copier, 'Contoso', null, new Date(), '198.51.100.120');
    await inviteMember(t.db, copy.id, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', copier), new Date(Date.now() - 300_000));
    const fabrikam = await createWorkspace(t.db, morganId, 'Fabrikam', null, new Date(), '198.51.100.121');
    const key = await createApiKey(t.db, fabrikam.id, 'Onboarding script');
    await inviteMember(t.db, fabrikam.id, {email: QUINN.email, role: MEMBER_ROLE.member}, apiKeyActor(key.name, key.id));
    const logs = [vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];

    await signInInNoWorkspace();
    const page = await signInPage(NO_WORKSPACE);
    const logged = JSON.stringify(logs.map((log) => log.mock.calls));
    logs.forEach((log) => log.mockRestore());

    const rows = page.match(/Join (Contoso|Fabrikam) As Member, invited [^]*?(?= Join | or start your own)/g);
    expect(rows).toEqual([
      'Join Fabrikam As Member, invited with an API key',
      'Join Contoso As Member, invited by Morgan Admin · contoso-support.test',
      'Join Contoso As Member, invited by Morgan Admin · example.test',
    ]);
    expect(page).not.toMatch(/morgan(\.admin)?@/);
    expect(logged).not.toMatch(/contoso-support|example\.test|Morgan/);
  });

  it('back on the page once the sign-in reference has ended, or with a forged one, nothing is listed and they are asked to sign in again', async () => {
    useCognito();
    await inviteMember(t.db, contosoId, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId));
    await signInInNoWorkspace();
    const [{id: quinnId}] = await t.db.select({id: users.id}).from(users).where(eq(users.email, QUINN.email));
    const endedAt = new Date(Date.now() - (COGNITO_SIGNED_IN_AS_MINUTES * 60 + 1) * MS_PER_SECOND);

    for (const reference of [signInReference(quinnId, endedAt) ?? '', `forged.${quinnId}.reference`]) {
      jar.set(COGNITO_SIGN_IN_REFERENCE_COOKIE, reference);
      const page = await signInPage(NO_WORKSPACE);
      expect(page).toContain('Your sign-in took too long or was already used. Please sign in again.');
      expect(page).not.toMatch(/Join|Contoso|quinn@/);
    }
  });

  it("a copy from a look-alike domain reads differently too (R3-2): the inviter's domain shows in ASCII, as browsers show it, so a Greek \"ο\" for an \"o\" shows as xn--…, and one that cannot be written so shows none", async () => {
    useCognito();
    const avery = await newVerifiedPerson('Avery Admin', 'avery@northwind.test');
    const northwind = await createWorkspace(t.db, avery, 'Northwind', null, new Date(), '198.51.100.130');
    await inviteMember(t.db, northwind.id, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Avery Admin', avery), new Date(Date.now() - 600_000));
    // Copies of the workspace's and Avery's names, sent from a Greek "ο" look-alike of the domain, then from one that is not valid.
    for (const [index, email] of ['avery@n\u03BFrthwind.test', 'avery@xn--zz.test'].entries()) {
      const copier = await newVerifiedPerson('Avery Admin', email);
      const copy = await createWorkspace(t.db, copier, 'Northwind', null, new Date(), `198.51.100.${131 + index}`);
      await inviteMember(t.db, copy.id, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Avery Admin', copier), new Date(Date.now() - 300_000 + index * MS_PER_SECOND));
    }

    await signInInNoWorkspace();
    const page = await signInPage(NO_WORKSPACE);

    expect(page.match(/Join Northwind As Member, invited by Avery Admin[^]*?(?= Join | or start your own)/g)).toEqual([
      'Join Northwind As Member, invited by Avery Admin',
      'Join Northwind As Member, invited by Avery Admin · xn--nrthwind-zdg.test',
      'Join Northwind As Member, invited by Avery Admin · northwind.test',
    ]);
    expect(page).not.toContain('\u03BF');
  });

  it("Sign out on \"You're invited\" leaves nothing for the next person at this browser (R3-1): the reference's cookie goes with the session's, and the page names no one and lists nothing", async () => {
    useCognito();
    await inviteMember(t.db, contosoId, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId));
    await signInInNoWorkspace();
    expect(await signInPage(NO_WORKSPACE)).toContain('Join Contoso');

    expect(await redirectOf(signOutAction)).toMatch(`https://${TEST_COGNITO.domain}/logout?`);

    expect(jar.has(COGNITO_SIGN_IN_REFERENCE_COOKIE)).toBe(false);
    const page = await signInPage(NO_WORKSPACE);
    expect(page).not.toMatch(/Join|Contoso|quinn@/);
  });

  it('once Quinn joins, the reference is done (R3-1): the callback deletes its cookie as it keeps the session, and a copy of it lists nothing any more (a 401)', async () => {
    useCognito();
    const invitationId = await inviteMember(t.db, contosoId, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId));
    const fabrikam = await createWorkspace(t.db, morganId, 'Fabrikam', null, new Date(), '198.51.100.140');
    await inviteMember(t.db, fabrikam.id, {email: QUINN.email, role: MEMBER_ROLE.member}, userActor('Morgan Admin', morganId));
    await signInInNoWorkspace();
    const reference = jar.get(COGNITO_SIGN_IN_REFERENCE_COOKIE) ?? '';
    expect((await listedBy(reference)).status).toBe(200);

    // Join Contoso: a fresh Cognito sign-in carrying the invitation, back through the real callback route.
    await redirectOf(() => joinInvitedWorkspaceAction(invitationId));
    expect(await cognitoCallsBack()).toBe(ROUTES.home);

    expect({session: jar.has(SESSION_COOKIE), reference: jar.has(COGNITO_SIGN_IN_REFERENCE_COOKIE)}).toEqual({session: true, reference: false});
    expect((await listedBy(reference)).status).toBe(401);
    jar.set(COGNITO_SIGN_IN_REFERENCE_COOKIE, reference);
    const page = await signInPage(NO_WORKSPACE);
    expect(page).toContain('Please sign in again.');
    expect(page).not.toMatch(/Join|Fabrikam|quinn@/);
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
    expect(await signInPage(NO_WORKSPACE)).not.toMatch(TRUST_CLAIM);
  });
});
