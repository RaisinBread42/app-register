import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {idempotencyKeys, sourceCredentials} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {createApiKey} from '@/lib/services/api-keys';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [53] Adversarial checks on source-credential Idempotency-Key wiring.
 * Fictional tokens only. Proves the token is left out of request_hash (D8-style).
 */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';

describe('[53] adversarial: source-credential idempotency', () => {
  let key: string;
  const api = (method: string, url: string, body?: unknown, idempotencyKey?: string | null) =>
    callApi(key, method, url, {body, idempotencyKey});

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', {status: 401})));
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Admin script')).key;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('ADV53-1: the code-host token is not recoverable from idempotency_keys.request_hash by a sha256 dictionary check (same contract as D8 for passwords)', async () => {
    const body = {label: 'Read-only portal', token: TOKEN, provider: 'github'};
    expect((await api('POST', '/api/settings/source-credentials', body, newId())).status).toBe(201);

    // An attacker who reads idempotency_keys (backup, replica, SQL access) knows label and provider from
    // source_credentials; one sha256 per guess then confirms the token — the same offline attack D8 blocks for passwords.
    const rows = await t.db.select({requestHash: idempotencyKeys.requestHash}).from(idempotencyKeys);
    const dictionary = [
      'github_pat_11WRONG0000000000000_abcdefghijklmnop',
      TOKEN,
      'github_pat_11FICTIONAL0000000000_otherguessvalue',
      `${TOKEN}x`,
    ];
    const cracked = dictionary.find((guess) =>
      rows.some(
        (row) =>
          sha256Hex(`POST\n/api/settings/source-credentials\n${JSON.stringify({...body, token: guess})}`) ===
          row.requestHash,
      ),
    );
    expect(cracked, 'a sha256 dictionary check recovered the code-host token from idempotency_keys.request_hash').toBeUndefined();
  }, 60_000);

  it('ADV53-2: rotating a token does not leave the new secret recoverable from request_hash either', async () => {
    const id = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential.id as string;
    const rotated = `${TOKEN}y`;
    const body = {token: rotated};
    expect((await api('POST', `/api/settings/source-credentials/${id}/rotate`, body, newId())).status).toBe(200);

    const rows = await t.db.select({requestHash: idempotencyKeys.requestHash}).from(idempotencyKeys);
    const dictionary = [TOKEN, rotated, `${TOKEN}z`, 'not-the-token'];
    const cracked = dictionary.find((guess) =>
      rows.some(
        (row) =>
          sha256Hex(`POST\n/api/settings/source-credentials/${id}/rotate\n${JSON.stringify({token: guess})}`) ===
          row.requestHash,
      ),
    );
    expect(cracked, 'a sha256 dictionary check recovered the rotated token from idempotency_keys.request_hash').toBeUndefined();
  }, 60_000);

  it('ADV53-3: the same Idempotency-Key with a different token still replays the first (token is left out of the hash, like a password)', async () => {
    const sameKey = newId();
    const first = await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN}, sameKey);
    const retry = await api(
      'POST',
      '/api/settings/source-credentials',
      {label: 'Read-only', token: `${TOKEN}other`},
      sameKey,
    );
    expect([first.status, retry.status]).toEqual([201, 201]);
    expect(retry.body.credential.id).toBe(first.body.credential.id);
    expect(await t.db.select({id: sourceCredentials.id}).from(sourceCredentials)).toHaveLength(1);
  }, 60_000);

  it('ADV53-4: a rotate replay leaves the sealed ciphertext and IV unchanged (the write must not run again)', async () => {
    const id = (await api('POST', '/api/settings/source-credentials', {label: 'Read-only', token: TOKEN})).body.credential
      .id as string;
    const rotateKey = newId();
    const rotated = `${TOKEN}y`;
    expect((await api('POST', `/api/settings/source-credentials/${id}/rotate`, {token: rotated}, rotateKey)).status).toBe(200);
    const [before] = await t.db
      .select({
        ciphertext: sourceCredentials.secretCiphertext,
        iv: sourceCredentials.secretIv,
        tag: sourceCredentials.secretTag,
      })
      .from(sourceCredentials)
      .where(eq(sourceCredentials.id, id));
    expect((await api('POST', `/api/settings/source-credentials/${id}/rotate`, {token: rotated}, rotateKey)).status).toBe(200);
    const [after] = await t.db
      .select({
        ciphertext: sourceCredentials.secretCiphertext,
        iv: sourceCredentials.secretIv,
        tag: sourceCredentials.secretTag,
      })
      .from(sourceCredentials)
      .where(eq(sourceCredentials.id, id));
    expect(after).toEqual(before);
  }, 60_000);
});
