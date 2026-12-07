import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, API_KEY_PURPOSE, APPLICATIONS_REGISTER_SCOPES, DEPLOY_REPORT_SCOPES, MEMBER_ROLE, PROPOSAL_DECISION} from '@/lib/constants';
import {callApi as callApiOnce, fetchFromRoutes, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail} from '@/lib/email';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {sendWeeklyDigests, updateDigestSettings} from '@/lib/services/digest';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {indirectFromLockfile, packagesFromLockfile, reportBody, sendReport} from '../../../.github/actions/deploy-report/deploy-report.mjs';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [85] Deploy reports, New this week and proposal decisions through the routes (PGlite), against the OpenAPI spec. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const OWNER_EMAIL = 'avery.owner@example.test';
const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});
const signedOut = (method: string, url: string, body?: unknown) => callApi('', method, url, {body, key: null});
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});
const report = (buildId: string, packages: unknown[]) => ({buildId, environment: 'production', commit: '9f2c4e1a7b', packages});

describe('[85] deploy reports API', () => {
  let admin: string;
  let deployKey: string;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const {workspaceId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    const owner = (await callApi(admin, 'POST', '/api/people', {body: {name: 'Avery Owner', email: OWNER_EMAIL}})).body.person;
    appId = (await callApi(admin, 'POST', '/api/apps', {body: {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: owner.id}})).body.app.id;
    expect((await callApi(admin, 'POST', '/api/api-keys', {body: {name: 'Unbound pipeline', purpose: API_KEY_PURPOSE.deploys}})).status, 'a deploy key names its application').toBe(400);
    const created = await callApi(admin, 'POST', '/api/api-keys', {body: {name: 'Bookings pipeline', purpose: API_KEY_PURPOSE.deploys, appId}});
    expect(created.body.apiKey).toMatchObject({scopes: DEPLOY_REPORT_SCOPES, scopeLabel: 'Deploy reports', appId});
    deployKey = created.body.apiKey.key;
    // Another workspace in the same database.
    await t.db.insert(workspaces).values({id: newId(), name: 'Fabrikam', slug: 'fabrikam'});
    expect(workspaceId).not.toBeNull();
  });

  async function connectAgent(approver: string): Promise<string> {
    const {userCode, pollToken} = (await signedOut('POST', '/api/agent-connections', {agentName: 'Claude'})).body.request;
    await callApi(approver, 'POST', `/api/agent-connections/requests/${userCode}/decision`, {body: {decision: 'approve'}});
    return (await signedOut('POST', '/api/agent-connections/token', {pollToken})).body.token as string;
  }

  it('AC1: a deploy key posts a report, without an Idempotency-Key; the same build again answers the first report; an agent connection may post one too', async () => {
    const first = await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('412', [npm('express', '4.21.2'), npm('pg', '8.13.1')]), idempotencyKey: null});
    expect(first.status).toBe(201);
    expect(first.body.report).toMatchObject({appId, buildId: '412', environment: 'production', commit: '9f2c4e1a7b', packageCount: 2, changes: {added: 2, removed: 0, changed: 0}});
    const again = await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('412', [npm('express', '5.0.0')]), idempotencyKey: null});
    expect(again.status).toBe(200);
    expect(again.body.report).toEqual(first.body.report);

    const agent = await connectAgent(admin);
    const byAgent = await callApi(agent, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('413', [npm('express', '4.21.2'), npm('twilio', '5.3.0')])});
    expect(byAgent.status).toBe(201);
    // [59] An agent removes nothing: pg, which its report leaves out, stays.
    expect(byAgent.body.report.changes).toEqual({added: 1, removed: 0, changed: 0, noticesResolved: 0});
  }, 60_000);

  it('security: a wrong scope gets 403, another workspace\'s app 404, and a deploy key can do nothing else', async () => {
    const registerKey = (await createApiKey(t.db, (await t.db.select().from(workspaces))[0].id, 'Register script', {scopes: APPLICATIONS_REGISTER_SCOPES})).key;
    expect((await callApi(registerKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('1', [npm('express', '4.21.2')])})).status).toBe(403);
    expect((await callApi(deployKey, 'GET', '/api/changes')).status).toBe(403);
    expect((await callApi(deployKey, 'GET', `/api/apps/${appId}`)).status).toBe(403);

    const otherWorkspace = (await t.db.select().from(workspaces)).find((row) => row.slug === 'fabrikam')!.id;
    await addUser(t.db, otherWorkspace, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const otherKey = (await createApiKey(t.db, otherWorkspace, 'Fabrikam pipeline', {scopes: DEPLOY_REPORT_SCOPES})).key;
    expect((await callApi(otherKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('1', [npm('express', '4.21.2')])})).status).toBe(404);
    const otherAdmin = (await signIn(t.db, {email: 'quinn@example.test', password: PASSWORD})).token;
    await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('2', [npm('twilio', '5.3.0')])});
    const proposalId = (await callApi(admin, 'GET', '/api/changes')).body.changes.proposals[0].id;
    expect((await callApi(otherAdmin, 'POST', `/api/proposals/${proposalId}/decision`, {body: {decision: PROPOSAL_DECISION.accept}})).status).toBe(404);
    expect((await callApi(otherAdmin, 'GET', '/api/changes')).body.changes.proposals).toEqual([]);

    // ADV85-2: a name outside npm's rule, or a version with whitespace, is refused at the door.
    for (const bad of [npm('left pad', '1.3.0'), npm('left-pad\nInjected line', '1.3.0'), npm('left-pad', '1.3.0\nInjected line'), npm('left-pad', '1.3 .0')]) {
      expect((await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('9', [bad])})).status).toBe(400);
    }
    // A proposal is a person's judgement: an AI agent may list changes, not decide.
    const agent = await connectAgent(admin);
    expect((await callApi(agent, 'GET', '/api/changes')).status).toBe(200);
    expect((await callApi(agent, 'POST', `/api/proposals/${proposalId}/decision`, {body: {decision: PROPOSAL_DECISION.accept}})).status).toBe(403);
  }, 60_000);

  it('security: no personal data in logs while reports are received, refused and decided', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'info')];
    await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('7', [npm('twilio', '5.3.0')])});
    await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report(OWNER_EMAIL, [])});
    const proposalId = (await callApi(admin, 'GET', '/api/changes')).body.changes.proposals[0].id;
    await callApi(admin, 'POST', `/api/proposals/${proposalId}/decision`, {body: {decision: PROPOSAL_DECISION.accept}});
    const written = logs.flatMap((spy) => spy.mock.calls.map((call) => JSON.stringify(call))).join('\n');
    expect(written).not.toContain(OWNER_EMAIL);
    expect(written).not.toContain('Avery Owner');
    expect(written).not.toContain('Morgan Admin');
    logs.forEach((spy) => spy.mockRestore());
  }, 60_000);

  it('AC4: New this week lists open proposals first, then the facts recorded, each with its source and time; the weekly digest gains a New this week section', async () => {
    const monday = new Date();
    await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('411', [npm('moment', '2.29.4'), npm('xlsx', '0.20.3')])});
    await callApi(deployKey, 'POST', `/api/apps/${appId}/deploy-reports`, {body: report('412', [npm('twilio', '5.3.0'), npm('xlsx', '0.20.4')])});
    const {changes} = (await callApi(admin, 'GET', '/api/changes')).body;
    expect(changes.proposals).toMatchObject([{app: {id: appId, name: 'Harbour Bookings'}, subjectName: 'Twilio', evidence: 'twilio', buildId: '412', sourceLabel: 'Deploy report', status: 'open'}]);
    expect(changes.facts.filter((fact: {buildId: string}) => fact.buildId === '412').map((fact: {kind: string; subject: string}) => `${fact.kind} ${fact.subject}`).sort()).toEqual([
      'package_added twilio',
      'package_changed xlsx',
      'package_removed moment',
    ]);
    expect(changes.facts[0]).toMatchObject({sourceLabel: 'Deploy report', environment: 'production', occurredAt: expect.any(String)});
    expect(changes.factCount).toBe(5);

    const people = (await callApi(admin, 'GET', '/api/people')).body.people as {id: string}[];
    const workspaceId = (await t.db.select().from(workspaces))[0].id;
    await updateDigestSettings(t.db, workspaceId, {isSendingEnabled: true, recipientIds: people.map((person) => person.id)});
    const sink = createSinkEmail();
    await sendWeeklyDigests(t.db, workspaceId, {email: sink, from: 'register@example.test', now: new Date(monday.getTime() + 7 * 86_400_000)});
    const [digest] = sink.messages;
    expect(digest.text).toContain('New this week (2)');
    expect(digest.text).toContain('Harbour Bookings: add Twilio as a third-party service? (twilio arrived; decide in App Register)');
    const line = digest.text.split('\n').find((row) => row.startsWith('- Harbour Bookings: added'));
    expect(line).toContain('added twilio 5.3.0');
    expect(line).toContain('removed moment');
    expect(line).toContain('xlsx 0.20.3 → 0.20.4');
  }, 60_000);

  it('AC5: the CI step reads an npm lock file and posts its runtime packages as the deploy report', async () => {
    const lockfile = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': {dependencies: {express: '^4.21.0', twilio: '^5.3.0'}, optionalDependencies: {'fsevents-mac': '^2.3.3'}, devDependencies: {vitest: '^3.2.0'}},
        'node_modules/express': {version: '4.21.2'},
        'node_modules/twilio': {version: '5.3.0'},
        'node_modules/vitest': {version: '3.2.4', dev: true},
      },
    });
    const packages = packagesFromLockfile(lockfile);
    expect(packages).toEqual([
      {...npm('express', '4.21.2'), sourceHost: null},
      {...npm('twilio', '5.3.0'), sourceHost: null},
    ]);
    const sent = await sendReport({url: 'http://localhost/', apiKey: deployKey, appId, buildId: '20261205.3', environment: 'staging', component: 'api', commit: '9f2c4e1a7b', packages}, fetchFromRoutes as typeof fetch);
    expect(sent).toMatchObject({buildId: '20261205.3', environment: 'staging', component: 'api', changes: {added: 2}});
    // The key goes in a header: never to a plain http address other than this machine.
    await expect(sendReport({url: 'http://register.example.test', apiKey: deployKey, appId, buildId: '2', environment: 'production', commit: 'abc', packages}, fetchFromRoutes as typeof fetch)).rejects.toThrow(/https/);
    await expect(sendReport({url: 'http://localhost', apiKey: 'ar_not-a-real-key', appId, buildId: '1', environment: 'staging', commit: 'abc', packages}, fetchFromRoutes as typeof fetch)).rejects.toThrow(/answered 401/);
  }, 60_000);

  it('[130] the CI step also posts the indirect packages, which a production report stores and the API lists; past the limits it leaves them out', async () => {
    const lockfile = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': {dependencies: {express: '^4.21.0'}, devDependencies: {vitest: '^3.2.0'}},
        'node_modules/express': {version: '4.21.2', dependencies: {'body-parser': '1.20.3'}},
        'node_modules/body-parser': {version: '1.20.3'},
        'node_modules/vitest': {version: '3.2.4', dev: true},
      },
    });
    const indirectPackages = indirectFromLockfile(lockfile);
    expect(indirectPackages).toEqual([{...npm('body-parser', '1.20.3'), via: ['express'], viaCount: 1, sourceHost: null}]);
    await sendReport({url: 'http://localhost/', apiKey: deployKey, appId, buildId: '20261206.1', environment: 'production', commit: '9f2c4e1a7b', packages: packagesFromLockfile(lockfile), indirectPackages}, fetchFromRoutes as typeof fetch);
    const listed = await callApi(admin, 'GET', `/api/apps/${appId}/indirect-packages`);
    expect(listed.body.indirectPackages.map((item: {name: string; version: string; via: string[]}) => [item.name, item.version, item.via])).toEqual([['body-parser', '1.20.3', ['express']]]);
    expect((await callApi(admin, 'GET', `/api/apps/${appId}`)).body.app.indirectPackages).toMatchObject({count: 1, atRisk: 0});
    // A build too big for one report sends its direct packages alone, and says so.
    const huge = Array.from({length: 5001}, (_, index) => ({...npm(`pkg-${index}`, '1.0.0'), via: ['express'], viaCount: 1}));
    expect(JSON.parse(reportBody({buildId: '2', environment: 'production', component: 'main', commit: 'abc', packages: [], indirectPackages: huge}).body)).not.toHaveProperty('indirectPackages');
  }, 60_000);
});
