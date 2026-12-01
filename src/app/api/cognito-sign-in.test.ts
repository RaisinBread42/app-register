import {readFileSync} from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ENV, MEMBER_ROLE, ROUTES} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {signIn} from '@/lib/services/sessions';
import {fakeCognito, idClaims, signedToken, TEST_COGNITO} from '@/lib/services/test/fake-cognito';
import {createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [82] The switch between local sign-in and AWS Cognito, through the API: Cognito sign-in end to end with a fake
 * Cognito (AC2), local sign-in unchanged and the password routes off with Cognito (AC5), and the setup as code (AC6).
 */

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const COGNITO_ENV = {
  [ENV.authProvider]: 'cognito',
  [ENV.cognitoRegion]: TEST_COGNITO.region,
  [ENV.cognitoUserPoolId]: TEST_COGNITO.userPoolId,
  [ENV.cognitoClientId]: TEST_COGNITO.clientId,
  [ENV.cognitoDomain]: TEST_COGNITO.domain,
  [ENV.appPublicUrl]: 'https://app-register.example.test',
};
const useCognito = (env: Record<string, string> = COGNITO_ENV) => Object.entries(env).forEach(([name, value]) => vi.stubEnv(name, value));

describe('[82] local sign-in or AWS Cognito', () => {
  let adminToken: string;

  beforeEach(async () => {
    t = await createTestDb();
    await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    adminToken = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('through the API, a Cognito code becomes an App Register session for the linked user', async () => {
    useCognito();
    const cognito = fakeCognito();
    vi.stubGlobal('fetch', cognito.fetch);
    cognito.issue('the-code', 'the-verifier', signedToken(idClaims({sub: 'sub-morgan', email: 'morgan@example.test', nonce: 'the-nonce'})));

    const started = await callApi('', 'POST', '/api/sessions/cognito', {key: null, body: {code: 'the-code', codeVerifier: 'the-verifier', nonce: 'the-nonce'}});

    expect(started.status).toBe(201);
    expect(started.body.workspace.name).toEqual(expect.any(String));
    const current = await callApi(started.body.token, 'GET', '/api/sessions/current');
    expect(current.body.user).toMatchObject({email: 'morgan@example.test', role: MEMBER_ROLE.admin});
  });

  it('without the setting, password sign-in works as today and the Cognito route does not exist', async () => {
    const signedIn = await callApi('', 'POST', '/api/sessions', {key: null, body: {email: 'morgan@example.test', password: PASSWORD}});
    const cognito = await callApi('', 'POST', '/api/sessions/cognito', {key: null, body: {code: 'c', codeVerifier: 'v', nonce: 'n'}});

    expect(signedIn.status).toBe(201);
    expect(cognito.status).toBe(404);
  });

  it('AC5: local sign-in is unchanged without the setting; with Cognito, password sign-in, password change, first-run setup and adding a user with a password are off', async () => {
    useCognito();

    const calls = await Promise.all([
      callApi('', 'POST', '/api/sessions', {key: null, body: {email: 'morgan@example.test', password: PASSWORD}}),
      callApi(adminToken, 'POST', '/api/sessions/current/password', {body: {currentPassword: PASSWORD, newPassword: 'another long password'}}),
      callApi('', 'POST', '/api/setup', {key: null, body: {setupPassword: SETUP, name: 'X', email: 'x@example.test', password: PASSWORD}}),
      callApi(adminToken, 'POST', '/api/users', {body: {name: 'Riley', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}}),
    ]);

    expect(calls.map((call) => call.status)).toEqual([404, 404, 404, 404]);
    expect((await callApi('', 'GET', '/api/setup', {key: null})).body).toEqual({isNeeded: false});
    // An existing session (and so API keys and agent connections) keeps working.
    expect((await callApi(adminToken, 'GET', '/api/sessions/current')).status).toBe(200);
  });

  it('a half configuration refuses to start Cognito sign-in and logs only the names of what is missing', async () => {
    useCognito({...COGNITO_ENV, [ENV.cognitoClientId]: ''});
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const call = await callApi('', 'POST', '/api/sessions/cognito', {key: null, body: {code: 'c', codeVerifier: 'v', nonce: 'n'}});

    expect(call.status).toBe(401);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('not configured'), {missing: [ENV.cognitoClientId]});
    log.mockRestore();
  });

  it('AC6: the setup is code: a CloudFormation template for the pool, domain, managed login and client, wired into UAT and documented', () => {
    const template = readFileSync(path.join(ROOT, 'infra', 'cognito', 'uat.yaml'), 'utf8');
    for (const part of [
      'Type: AWS::Cognito::UserPool',
      'UserPoolTier: ESSENTIALS',
      'Type: AWS::Cognito::UserPoolDomain',
      'ManagedLoginVersion: 2',
      'Type: AWS::Cognito::UserPoolClient',
      'GenerateSecret: false',
      'Type: AWS::Cognito::ManagedLoginBranding',
      `/auth/callback'`,
      `/sign-in'`,
      'ALLOW_USER_AUTH',
      'EMAIL_OTP',
    ]) {
      expect(template).toContain(part);
    }
    expect(ROUTES.authCallback).toBe('/auth/callback');
    const bicep = readFileSync(path.join(ROOT, 'infra', 'main.bicep'), 'utf8');
    for (const name of [ENV.authProvider, ENV.cognitoRegion, ENV.cognitoUserPoolId, ENV.cognitoClientId, ENV.cognitoDomain]) {
      expect(bicep).toContain(`name: '${name}'`);
    }
    expect(bicep).toContain("param authProvider string = 'local'");
    const guide = readFileSync(path.join(ROOT, 'docs', 'auth-cognito.md'), 'utf8');
    expect(guide).toContain('aws cloudformation deploy');
    expect(guide).toContain('## Rolling back');
  });
});
