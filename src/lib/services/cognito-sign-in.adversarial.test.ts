import {generateKeyPairSync, sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {MEMBER_ROLE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {memberships, users} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from './actor';
import {verifyIdToken, type Fetch} from './cognito';
import {signInWithCognito} from './cognito-sign-in';
import {authenticateSession, signIn} from './sessions';
import {TEST_COGNITO, TEST_ISSUER, fakeCognito, idClaims, signedToken, type Claims, type FakeCognito} from './test/fake-cognito';
import {addUser, createFirstAdmin, removeUser} from './users';

/**
 * ADV82: attacks on signing in with AWS Cognito, beyond the PR's own tests. Fictional people, example.test only.
 */

const NOW = new Date('2026-12-01T10:00:00Z');
const VERIFIER = 'a-pkce-verifier-of-enough-length-0123456789';
const NONCE = 'the-nonce-this-browser-sent';
const PASSWORD = 'a long enough password';
const MORGAN = {sub: 'cognito-sub-morgan', email: 'morgan@example.test', nonce: NONCE};

let t: TestDb;
let cognito: FakeCognito;
let workspaceId: string;

beforeEach(async () => {
  t = await createTestDb();
  cognito = fakeCognito();
  ({workspaceId} = await createFirstAdmin(t.db, {setupPassword: 'setup', name: 'Morgan Admin', email: MORGAN.email, password: PASSWORD}, 'setup'));
});

function signInWith(claims: Claims) {
  const code = `code-${newId()}`;
  cognito.issue(code, VERIFIER, signedToken(claims));
  return signInWithCognito(t.db, TEST_COGNITO, {code, codeVerifier: VERIFIER, nonce: NONCE}, cognito.fetch, NOW);
}

const userByEmail = async (email: string) => (await t.db.select().from(users).where(eq(users.email, email)))[0];

describe('ADV82 account linking and the documented rollback', () => {
  // Adapted to lead decision 2 and 8: no workspace is created for a sign-up, and the doc no longer tells an Admin to
  // remove and re-add Cognito sign-ups (they cannot sign in with local sign-in until Cognito is back).
  it('ADV82-2 docs/auth-cognito.md "Rolling back": a Cognito sign-up has no workspace and no password, and the doc says so instead of "remove and re-add"', async () => {
    const quinn = {sub: 'cognito-sub-quinn', email: 'quinn@example.test', nonce: NONCE};
    const started = await signInWith(idClaims(quinn, NOW)).then(
      () => 'signed in',
      (error: Error) => error.message,
    );
    const quinnId = (await userByEmail(quinn.email)).id;
    const rows = await t.db.select().from(memberships).where(eq(memberships.userId, quinnId));
    const doc = readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'auth-cognito.md'), 'utf8');
    const rollingBack = doc.slice(doc.indexOf('## Rolling back'), doc.indexOf('## How it works'));

    expect({started, rows: rows.length}).toEqual({started: expect.stringMatching(/not in any workspace yet/), rows: 0});
    expect(rollingBack).not.toMatch(/adds them again/);
    expect(rollingBack).toMatch(/cannot sign in/);
  });

  it('ADV82-3 (REASONED) a link by email leaves sessions someone else opened with the account’s old password working', async () => {
    // Local mode, before the switch: an Admin adds Riley with a starting password the Admin knows, and signs in as Riley.
    await addUser(t.db, workspaceId, {name: 'Riley', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const adminAsRiley = await signIn(t.db, {email: 'riley@example.test', password: PASSWORD}, NOW);

    // After the switch, the real Riley proves the mailbox to Cognito and is linked to that account.
    await signInWith(idClaims({sub: 'cognito-sub-riley', email: 'riley@example.test', nonce: NONCE}, NOW));

    expect(await authenticateSession(t.db, adminAsRiley.token, NOW), 'the session opened with the pre-link password should end at link time').toBeNull();
  });

  it('ADV82-4 (REASONED) someone an Admin removed from every workspace signs in again and is made Admin of a new one', async () => {
    await addUser(t.db, workspaceId, {name: 'Riley', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const rileyId = (await userByEmail('riley@example.test')).id;
    await signInWith(idClaims({sub: 'cognito-sub-riley', email: 'riley@example.test', nonce: NONCE}, NOW));
    await removeUser(t.db, workspaceId, rileyId, SYSTEM_ACTOR);

    // Local sign-in refuses this person ("no access to any workspace: ask an Admin to add you").
    const again = await signInWith(idClaims({sub: 'cognito-sub-riley', email: 'riley@example.test', nonce: NONCE}, NOW)).then(
      (session) => `signed in to ${session.workspace.name}`,
      (error: Error) => error.message,
    );
    const rows = await t.db.select().from(memberships).where(eq(memberships.userId, rileyId));

    expect({again, rows: rows.length}).toEqual({again: expect.stringMatching(/no access|ask an Admin/i), rows: 0});
  });

  it('ADV82-5 (REASONED) the Cognito email changed (verified): App Register keeps the old one for good', async () => {
    await signInWith(idClaims(MORGAN, NOW));
    await signInWith(idClaims({...MORGAN, email: 'morgan.new@example.test'}, NOW));

    expect((await userByEmail(MORGAN.email))?.id, 'the user row still carries the email Cognito no longer has').toBeUndefined();
  });
});

describe('ADV82 the ID token check', () => {
  it('ADV82-6 (REASONED, not reachable: tokens come only from the token endpoint) a JWKS key marked use=enc signs an accepted token', async () => {
    const encKey = generateKeyPairSync('rsa', {modulusLength: 2048});
    const header = Buffer.from(JSON.stringify({alg: 'RS256', kid: 'enc-key'})).toString('base64url');
    const payload = Buffer.from(JSON.stringify(idClaims(MORGAN, NOW))).toString('base64url');
    const token = `${header}.${payload}.${sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), encKey.privateKey).toString('base64url')}`;
    const jwks: Fetch = async (url) =>
      url === `${TEST_ISSUER}/.well-known/jwks.json` ? Response.json({keys: [{...encKey.publicKey.export({format: 'jwk'}), kid: 'enc-key', use: 'enc'}]}) : new Response('', {status: 404});

    await expect(verifyIdToken(TEST_COGNITO, token, NONCE, jwks, NOW)).rejects.toMatchObject({name: 'UnauthorizedError'});
  });

  it('ADV82-7 (REASONED) a Kelvin sign in the Cognito email lowercases onto an existing user’s ASCII email and links to it', async () => {
    await addUser(t.db, workspaceId, {name: 'Kate', email: 'kate@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);

    const started = await signInWith(idClaims({sub: 'cognito-sub-lookalike', email: 'Kate@example.test', nonce: NONCE}, NOW)).then(
      (session) => session.workspace.id,
      () => 'refused',
    );

    expect(started, 'a different mailbox should not take over kate@').not.toBe(workspaceId);
  });
});

vi.setConfig({testTimeout: 60_000});
