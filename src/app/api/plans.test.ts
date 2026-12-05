import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, FREE_PLAN_LIMIT, PLAN, PLAN_LIMIT_ERROR} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {OPERATOR_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createApp} from '@/lib/services/apps';
import {createPerson} from '@/lib/services/people';
import {setWorkspacePlan} from '@/lib/services/plans';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [83] Plan limits through the handlers (PGlite), against the OpenAPI spec. Fictional data only. */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';

describe('[83] plan limits API', () => {
  let key: string;
  const api = (method: string, url: string, body?: unknown) => callApi(key, method, url, {body});

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('AC3: at the limit the API refuses with a 403, the words and a code an agent can act on, and reports the usage', async () => {
    const ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    for (let n = 1; n <= FREE_PLAN_LIMIT.apps; n += 1) {
      await createApp(t.db, t.workspaceId, {name: `Fictional App ${n}`, kind: APP_KIND.saas, ownerId});
    }
    const refused = await api('POST', '/api/apps', {name: 'One Too Many', kind: APP_KIND.saas, ownerId});
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe(PLAN_LIMIT_ERROR.apps);
    expect(refused.body.error).toContain('The free plan holds 10 active applications');

    expect((await api('POST', '/api/settings/source-credentials', {label: 'Code host', token: TOKEN})).status).toBe(201);
    const source = await api('POST', '/api/settings/source-credentials', {label: 'Second host', token: TOKEN});
    expect([source.status, source.body.code]).toEqual([403, PLAN_LIMIT_ERROR.sources]);

    const plan = await api('GET', '/api/workspace/plan');
    expect(plan.body).toEqual({plan: {plan: PLAN.free, apps: {used: 10, limit: 10}, sources: {used: 1, limit: 1}}});
  }, 60_000);
});
