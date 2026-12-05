import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {idempotencyKeys} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {createApiKey} from '@/lib/services/api-keys';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from '@/lib/services/test/fake-azure';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [86] Adversarial: the client secret and the stored Idempotency-Key. `idempotency.ts` ([37][53]): "The request hash is a
 * fast SHA-256 kept for a day, so a secret in it could be guessed offline at SHA-256 speed: it is left out." Fictional data.
 */

const PATH = '/api/settings/azure';
const CONNECTION = {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET};

describe('[86] adversarial: Azure connection API', () => {
  let key: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    vi.stubGlobal('fetch', fakeAzure({resources: [siteRow('quay-tracker-prod')]}).send);
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('ADV86-09 the stored request hash of POST /api/settings/azure leaves the client secret out, like every other secret field', async () => {
    const idempotencyKey = newId();
    const connected = await callApi(key, 'POST', PATH, {body: CONNECTION, idempotencyKey});
    expect(connected.status).toBe(200);
    const [stored] = await t.db.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, idempotencyKey));
    const withSecret = sha256Hex(`POST\n${PATH}\n${JSON.stringify(CONNECTION)}`);
    const withoutSecret = sha256Hex(`POST\n${PATH}\n${JSON.stringify({...CONNECTION, clientSecret: ''})}`);
    expect(stored.requestHash).not.toBe(withSecret);
    expect(stored.requestHash).toBe(withoutSecret);
  }, 60_000);
});
