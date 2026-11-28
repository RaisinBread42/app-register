import {beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, HISTORY_PERIOD, MEMBER_ROLE} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from './actor';
import {createApiKey} from './api-keys';
import {createApp, updateApp} from './apps';
import {createPerson} from './people';
import {addUser} from './users';

/** Adversarial: [50] GET /api/governance/history. Fictional people only. */

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

describe('adversarial: governance history API [50]', () => {
  let key: string;

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'History')).key;
  });

  it('a custom period with a real but early date is refused (400) or answered, never a server error', async () => {
    const response = await callApi(key, 'GET', `/api/governance/history?period=${HISTORY_PERIOD.custom}&from=0050-01-01&to=0050-01-02`);
    expect([200, 400]).toContain(response.status);
  }, 20_000);

  it('a cursor shaped like one but naming no real time is a 400 (docs/api.md: "400 for a bad ... cursor"), not a server error', async () => {
    const before = encodeURIComponent('2026-13-45T25:61:61.999Z~a00000000-0000-0000-0000-000000000000');
    const response = await callApi(key, 'GET', `/api/governance/history?before=${before}`);
    expect(response.status).toBe(400);
  }, 20_000);

  it('AC5: user, owner and app changes carry names only, never an email address', async () => {
    const avery = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    const blake = (await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'})).id;
    const app = (await createApp(t.db, t.workspaceId, {name: 'Portal', kind: APP_KIND.saas, ownerId: avery})).id;
    await updateApp(t.db, t.workspaceId, app, {ownerId: blake, backupOwnerId: avery}, undefined, SYSTEM_ACTOR);
    await addUser(t.db, t.workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: 'a long enough password', role: MEMBER_ROLE.member}, SYSTEM_ACTOR);

    const response = await callApi(key, 'GET', '/api/governance/history');
    expect(response.status).toBe(200);
    expect(response.body.history.entries.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(response.body)).not.toMatch(/@/);
  }, 20_000);

  it('filters by an app or a person of another workspace show nothing of that workspace', async () => {
    const other = await createTestDb();
    const otherPerson = (await createPerson(other.db, other.workspaceId, {name: 'Quinn Other', email: 'quinn@example.test'})).id;
    const otherApp = (await createApp(other.db, other.workspaceId, {name: 'Elsewhere', kind: APP_KIND.saas, ownerId: otherPerson})).id;
    for (const filter of [`appId=${otherApp}`, `ownerId=${otherPerson}`]) {
      const response = await callApi(key, 'GET', `/api/governance/history?${filter}`);
      expect(response.status).toBe(200);
      expect(response.body.history.entries).toEqual([]);
    }
  }, 30_000);
});
