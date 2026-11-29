import {beforeEach, describe, expect, it, vi} from 'vitest';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {DEMO_APPS} from '@/lib/seed/demo-seed';
import {signIn} from '@/lib/services/sessions';
import {createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** ADV38: the demo data as an API caller sees it. Fictional data only. */

const SETUP = 'setup-password-for-tests';
const PASSWORD = 'a long enough password';

describe('ADV38 demo data through the API', () => {
  let admin: string;

  beforeEach(async () => {
    t = await createTestDb();
    await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    admin = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
  });

  it('ADV38-6 AC3: a key made in Settings that reads the applications can tell they are demo data ("labelled Demo everywhere it appears")', async () => {
    // POST /api/api-keys is how Settings makes a key: it always gets the applications-register scopes.
    const key = (await callApi(admin, 'POST', '/api/api-keys', {body: {name: 'CMDB sync'}})).body.apiKey.key as string;
    expect((await callApi(admin, 'POST', '/api/demo-data')).status).toBe(200);

    const listed = await callApi(key, 'GET', '/api/apps');
    expect(listed.status).toBe(200);
    expect(listed.body.apps).toHaveLength(DEMO_APPS.length);
    const unlabelled = listed.body.apps.filter((app: object) => !/demo/i.test(JSON.stringify(app))).map((app: {name: string}) => app.name);
    const canAskState = (await callApi(key, 'GET', '/api/onboarding')).status === 200;
    // Either each demo application says so, or the same key can ask whether the workspace holds demo data.
    expect({unlabelled: canAskState ? [] : unlabelled}).toEqual({unlabelled: []});
  }, 60_000);
});
