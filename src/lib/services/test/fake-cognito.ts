import {generateKeyPairSync, sign, type KeyObject} from 'node:crypto';
import type {CognitoSettings} from '@/lib/auth-provider';
import type {Fetch} from '../cognito';

/**
 * Test-only: a fake AWS Cognito user pool. Its `fetch` answers the token endpoint (one ID token per code, for the
 * right PKCE verifier only, once) and the pool's JWKS, signing with a test RSA key. Fictional people and
 * example.test addresses only.
 */

export const TEST_COGNITO: CognitoSettings = {
  region: 'eu-west-2',
  userPoolId: 'eu-west-2_TestPool1',
  clientId: 'test-client-id',
  domain: 'app-register-test.auth.eu-west-2.amazoncognito.com',
  callbackUrl: 'https://app-register.example.test/auth/callback',
  signOutUrl: 'https://app-register.example.test/sign-in',
};

export const TEST_ISSUER = `https://cognito-idp.${TEST_COGNITO.region}.amazonaws.com/${TEST_COGNITO.userPoolId}`;
const TOKEN_URL = `https://${TEST_COGNITO.domain}/oauth2/token`;
const JWKS_URL = `${TEST_ISSUER}/.well-known/jwks.json`;
const KID = 'test-key-1';

const pool = generateKeyPairSync('rsa', {modulusLength: 2048});
/** Another key, never in the JWKS: a token it signs is a forgery. */
export const FORGER_KEY: KeyObject = generateKeyPairSync('rsa', {modulusLength: 2048}).privateKey;

export type Claims = Record<string, unknown>;

/** Valid ID-token claims for a person, at `now`; override any of them. */
export function idClaims(person: {sub: string; email: string; nonce: string}, now = new Date(), overrides: Claims = {}): Claims {
  const seconds = Math.floor(now.getTime() / 1000);
  return {
    sub: person.sub,
    email: person.email,
    email_verified: true,
    'cognito:username': person.email.split('@')[0],
    iss: TEST_ISSUER,
    aud: TEST_COGNITO.clientId,
    token_use: 'id',
    auth_time: seconds,
    iat: seconds,
    exp: seconds + 3600,
    nonce: person.nonce,
    ...overrides,
  };
}

const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A JWT signed RS256 with the pool's key (or `key`), with any header. */
export function signedToken(claims: Claims, options: {header?: Claims; key?: KeyObject} = {}): string {
  const header = segment({alg: 'RS256', kid: KID, typ: 'JWT', ...options.header});
  const payload = segment(claims);
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), options.key ?? pool.privateKey).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

/** An unsigned token (`alg: none`), as an attacker would send it. */
export function unsignedToken(claims: Claims): string {
  return `${segment({alg: 'none', kid: KID})}.${segment(claims)}.`;
}

export type FakeCognito = {
  fetch: Fetch;
  /** The ID token the next exchange of `code` with `verifier` answers. */
  issue(code: string, verifier: string, idToken: string): void;
  requests: {url: string; body: string | null}[];
};

export function fakeCognito(): FakeCognito {
  const codes = new Map<string, {verifier: string; idToken: string}>();
  const requests: {url: string; body: string | null}[] = [];
  const fetch: Fetch = async (url, init = {}) => {
    const body = typeof init.body === 'string' ? init.body : null;
    requests.push({url, body});
    if (url === JWKS_URL) {
      return Response.json({keys: [{...pool.publicKey.export({format: 'jwk'}), kid: KID, alg: 'RS256', use: 'sig'}]});
    }
    if (url === TOKEN_URL) {
      const form = new URLSearchParams(body ?? '');
      const grant = codes.get(form.get('code') ?? '');
      const isValid =
        grant &&
        form.get('grant_type') === 'authorization_code' &&
        form.get('client_id') === TEST_COGNITO.clientId &&
        form.get('redirect_uri') === TEST_COGNITO.callbackUrl &&
        form.get('code_verifier') === grant.verifier;
      if (!grant || !isValid) {
        return Response.json({error: 'invalid_grant'}, {status: 400});
      }
      codes.delete(form.get('code') ?? '');
      return Response.json({id_token: grant.idToken, access_token: 'opaque-access', refresh_token: 'opaque-refresh', token_type: 'Bearer', expires_in: 3600});
    }
    return new Response('not found', {status: 404});
  };
  return {fetch, issue: (code, verifier, idToken) => void codes.set(code, {verifier, idToken}), requests};
}
