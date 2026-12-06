import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, APPLICATIONS_REGISTER_SCOPES, MEMBER_ROLE, ONBOARDING_STEP} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {DEMO_APPS} from '@/lib/seed/demo-seed';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [38] The onboarding and demo-data routes through the handlers (PGlite), each answer checked against the OpenAPI spec. Fictional data only. */

const SETUP = 'setup-password-for-tests';
const PASSWORD = 'a long enough password';

describe('[38] onboarding and demo data API', () => {
  let admin: string;
  let member: string;

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    await addUser(t.db, first.workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    member = (await signIn(t.db, {email: 'riley@example.test', password: PASSWORD})).token;
  });

  it('AC1-AC3: anyone signed in reads the checklist and may dismiss it; an Admin loads demo data, then removes it in one request', async () => {
    const first = await callApi(member, 'GET', '/api/onboarding');
    expect(first.body.onboarding).toMatchObject({isDismissed: false, demoLoadedAt: null});
    expect(first.body.onboarding.steps.map((step: {step: string}) => step.step)).toEqual([ONBOARDING_STEP.addApps, ONBOARDING_STEP.connectSources, ONBOARDING_STEP.configureNotices]);
    expect((await callApi(member, 'POST', '/api/onboarding/dismiss')).body.onboarding.isDismissed).toBe(true);

    expect((await callApi(member, 'POST', '/api/demo-data')).status).toBe(403);
    const loaded = await callApi(admin, 'POST', '/api/demo-data');
    expect(loaded.status).toBe(200);
    expect(loaded.body.onboarding.demoLoadedAt).not.toBeNull();
    expect((await callApi(admin, 'GET', '/api/apps')).body.apps).toHaveLength(DEMO_APPS.length);
    // While demo data is there, a real person is refused with the reason.
    const refused = await callApi(admin, 'POST', '/api/people', {body: {name: 'Real Person', email: 'real@example.test'}});
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/demo data/);

    expect((await callApi(member, 'DELETE', '/api/demo-data')).status).toBe(403);
    const removed = await callApi(admin, 'DELETE', '/api/demo-data');
    expect(removed.body.removed.apps).toBe(DEMO_APPS.length);
    expect((await callApi(admin, 'GET', '/api/apps')).body.apps).toEqual([]);
    expect((await callApi(admin, 'DELETE', '/api/demo-data')).body.removed).toEqual({apps: 0, people: 0, notices: 0, legalEntities: 0});
  }, 60_000);

  it('a key scoped to the applications register may read the demo state but gets 403 from the writes; a full-access key may load demo data', async () => {
    const workspaceId = (await t.db.query.workspaces.findFirst())!.id;
    const scoped = (await createApiKey(t.db, workspaceId, 'From Settings', {scopes: [...APPLICATIONS_REGISTER_SCOPES]})).key;
    expect((await callApi(scoped, 'GET', '/api/onboarding')).status).toBe(200);
    for (const [method, url] of [['POST', '/api/onboarding/dismiss'], ['POST', '/api/demo-data'], ['DELETE', '/api/demo-data']]) {
      expect((await callApi(scoped, method, url)).status, `${method} ${url}`).toBe(403);
    }
    const hosting = (await createApiKey(t.db, workspaceId, 'Hosting only', {scopes: [API_KEY_SCOPE.hostingRead]})).key;
    expect((await callApi(hosting, 'GET', '/api/onboarding')).status).toBe(403);
    const full = (await createApiKey(t.db, workspaceId, 'Full')).key;
    expect((await callApi(full, 'POST', '/api/demo-data')).status).toBe(200);
  }, 60_000);
});
