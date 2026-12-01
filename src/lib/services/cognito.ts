import {createHash, createPublicKey, timingSafeEqual, verify, type KeyObject} from 'node:crypto';
import {
  API_HEADER,
  COGNITO_GRANT_TYPE,
  COGNITO_PATH,
  FORM_CONTENT_TYPE,
  HTTP_METHOD,
  ID_TOKEN_USE,
  JSON_CONTENT_TYPE,
  JWK_KEY_TYPE_RSA,
  JWK_USE_SIGNATURE,
  JWT_ALGORITHM_RS256,
  MONITORING_TIMEOUT_MS,
  MONITORING_USER_AGENT,
  OAUTH_PARAM,
  SIGN_IN_ERROR,
  TOKEN_CLOCK_SKEW_SECONDS,
} from '@/lib/constants';
import {readTextUpTo} from '@/lib/capped-body';
import type {CognitoSettings} from '@/lib/auth-provider';
import {SignInRefusedError, UnauthorizedError} from './errors';
import {isPlainObject} from './validation';

/**
 * [82] The only module that talks to AWS Cognito, server to server, after managed login (the browser's side of the
 * authorization code grant with PKCE, state and nonce is `src/lib/ui/cognito-flow.ts`). App Register never sees a
 * password. Two outside calls, both with a time limit, a size cap and no redirects: the token endpoint (the code and
 * its verifier → tokens) and the pool's JWKS (the public keys that sign ID tokens, cached by `kid` and fetched again
 * when a token names a key not seen yet). The ID token is
 * verified with Node's crypto only: RS256 and nothing else, a key from the pool's JWKS, issuer, audience, `token_use`,
 * expiry, issue time, nonce and a verified email. Errors never quote a token or its claims. Tests pass a fake `fetch`.
 */

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** What App Register keeps from the person's verified ID token. */
/**
 * Who signed in. `issuer` is the user pool (its issuer URL) that `subject` belongs to. `email` is lower case;
 * `isAsciiEmail` says whether Cognito's email was plain ASCII, the only kind ever linked to an existing account (a
 * look-alike such as the Kelvin sign lower-cases onto an ASCII letter).
 */
export type CognitoIdentity = {subject: string; issuer: string; email: string; isAsciiEmail: boolean; name: string};

/** Printable ASCII only. */
const PLAIN_ASCII = /^[\x21-\x7e]+$/;

const FAILED = 'Signing in with AWS Cognito did not work. Please try again.';
const UNVERIFIED_EMAIL = 'Confirm your email address with AWS Cognito first, then sign in again.';
/** Token and JWKS answers are a few kilobytes; anything longer is refused unread. */
const MAX_ANSWER_BYTES = 65_536;
const SECONDS_MS = 1000;
/** Public keys by JWKS URL, then by `kid`. Lives as long as the server process. */
const keyCache = new Map<string, Map<string, KeyObject>>();

/** Exchanges the code and its PKCE verifier for tokens, then verifies the ID token and returns who signed in. */
export async function cognitoIdentity(
  settings: CognitoSettings,
  input: {code: string; codeVerifier: string; nonce: string},
  send: Fetch = fetch,
  now = new Date(),
): Promise<CognitoIdentity> {
  const idToken = await exchangeCode(settings, input.code, input.codeVerifier, send);
  return verifyIdToken(settings, idToken, input.nonce, send, now);
}

async function exchangeCode(settings: CognitoSettings, code: string, verifier: string, send: Fetch): Promise<string> {
  const body = new URLSearchParams({
    [OAUTH_PARAM.grantType]: COGNITO_GRANT_TYPE,
    [OAUTH_PARAM.clientId]: settings.clientId,
    [OAUTH_PARAM.code]: code,
    [OAUTH_PARAM.redirectUri]: settings.callbackUrl,
    [OAUTH_PARAM.codeVerifier]: verifier,
  });
  const answer = await callWith(send, new URL(COGNITO_PATH.token, `https://${settings.domain}`).toString(), {
    method: HTTP_METHOD.post,
    headers: {[API_HEADER.contentType]: FORM_CONTENT_TYPE},
    body: body.toString(),
  });
  if (!answer.ok || typeof answer.json.id_token !== 'string') {
    // Cognito's error code (such as invalid_grant) names no person; nothing else is logged.
    console.warn('Cognito sign-in refused: token exchange failed', {status: answer.status, error: stringOrNull(answer.json.error)});
    throw new UnauthorizedError(FAILED);
  }
  return answer.json.id_token;
}

/** Checks every part of the ID token that matters; any failure is the same friendly 401, and the log names the check. */
export async function verifyIdToken(settings: CognitoSettings, token: string, nonce: string, send: Fetch = fetch, now = new Date()): Promise<CognitoIdentity> {
  const parts = token.split('.');
  const header = parts.length === 3 ? decodeJson(parts[0]) : null;
  const claims = parts.length === 3 ? decodeJson(parts[1]) : null;
  if (!header || !claims) {
    return refuse('malformed token');
  }
  if (header.alg !== JWT_ALGORITHM_RS256 || typeof header.kid !== 'string') {
    return refuse('algorithm not RS256');
  }
  const key = await signingKey(issuerOf(settings), header.kid, send);
  if (!key) {
    return refuse('unknown signing key');
  }
  if (!verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))) {
    return refuse('bad signature');
  }
  const nowSeconds = now.getTime() / SECONDS_MS;
  const checks: [boolean, string][] = [
    [claims.iss === issuerOf(settings), 'wrong issuer'],
    [claims.aud === settings.clientId, 'wrong audience'],
    [claims.token_use === ID_TOKEN_USE, 'not an ID token'],
    [typeof claims.exp === 'number' && claims.exp + TOKEN_CLOCK_SKEW_SECONDS > nowSeconds, 'expired'],
    [typeof claims.iat === 'number' && claims.iat - TOKEN_CLOCK_SKEW_SECONDS <= nowSeconds, 'issued in the future'],
    [typeof claims.nonce === 'string' && isSameSecret(claims.nonce, nonce), 'wrong nonce'],
    [typeof claims.sub === 'string' && claims.sub !== '', 'no subject'],
    [typeof claims.email === 'string' && claims.email !== '', 'no email'],
  ];
  const failed = checks.find(([isOk]) => !isOk);
  if (failed) {
    return refuse(failed[1]);
  }
  if (claims.email_verified !== true) {
    console.warn('Cognito sign-in refused: email not verified');
    throw new SignInRefusedError(UNVERIFIED_EMAIL, SIGN_IN_ERROR.unverifiedEmail);
  }
  const email = (claims.email as string).trim();
  return {
    subject: claims.sub as string,
    issuer: issuerOf(settings),
    email: email.toLowerCase(),
    isAsciiEmail: PLAIN_ASCII.test(email),
    name: firstText([claims.name, claims.preferred_username, claims['cognito:username'], claims.email]),
  };
}

function refuse(reason: string): never {
  console.warn('Cognito sign-in refused: ID token check failed', {reason});
  throw new UnauthorizedError(FAILED);
}

function issuerOf(settings: CognitoSettings): string {
  return `https://cognito-idp.${settings.region}.amazonaws.com/${settings.userPoolId}`;
}

/** The key for `kid` from the cache, or from the JWKS fetched again once when the cache does not know it. */
async function signingKey(issuer: string, kid: string, send: Fetch): Promise<KeyObject | null> {
  const jwksUrl = `${issuer}${COGNITO_PATH.jwks}`;
  const cached = keyCache.get(jwksUrl)?.get(kid);
  if (cached) {
    return cached;
  }
  const answer = await callWith(send, jwksUrl, {method: HTTP_METHOD.get});
  if (!answer.ok || !Array.isArray(answer.json.keys)) {
    console.warn('Cognito sign-in refused: JWKS unavailable', {status: answer.status});
    throw new UnauthorizedError(FAILED);
  }
  keyCache.set(jwksUrl, rsaKeys(answer.json.keys));
  return keyCache.get(jwksUrl)?.get(kid) ?? null;
}

/** Only RSA signing keys meant for RS256: a key whose `alg` or `use` says otherwise is ignored. */
function rsaKeys(keys: unknown[]): Map<string, KeyObject> {
  const byKid = new Map<string, KeyObject>();
  for (const jwk of keys) {
    const isRsaSigningKey =
      isPlainObject(jwk) &&
      jwk.kty === JWK_KEY_TYPE_RSA &&
      typeof jwk.kid === 'string' &&
      typeof jwk.n === 'string' &&
      typeof jwk.e === 'string' &&
      (jwk.alg === undefined || jwk.alg === JWT_ALGORITHM_RS256) &&
      (jwk.use === undefined || jwk.use === JWK_USE_SIGNATURE);
    if (isRsaSigningKey) {
      byKid.set(jwk.kid as string, createPublicKey({key: {kty: JWK_KEY_TYPE_RSA, n: jwk.n as string, e: jwk.e as string}, format: 'jwk'}));
    }
  }
  return byKid;
}

type Answer = {ok: boolean; status: number; json: Record<string, unknown>};

/** One call: a time limit over the whole answer, a size cap, no redirects; an answer that is not a JSON object counts as empty. */
async function callWith(send: Fetch, url: string, init: RequestInit): Promise<Answer> {
  const stop = AbortSignal.timeout(MONITORING_TIMEOUT_MS);
  try {
    const response = await send(url, {
      ...init,
      headers: {...init.headers, [API_HEADER.accept]: JSON_CONTENT_TYPE, [API_HEADER.userAgent]: MONITORING_USER_AGENT},
      redirect: 'error',
      signal: stop,
    });
    const text = await readTextUpTo(response, MAX_ANSWER_BYTES, stop);
    const json = text === null ? null : parseJson(text);
    return {ok: response.ok, status: response.status, json: json ?? {}};
  } catch (error) {
    console.warn('Cognito sign-in refused: Cognito did not answer', {name: error instanceof Error ? error.name : typeof error});
    throw new UnauthorizedError(FAILED);
  }
}

/** The first claim that holds text (the email always does, so there is one). */
function firstText(candidates: unknown[]): string {
  const text = candidates.find((value): value is string => typeof value === 'string' && value.trim() !== '');
  return (text as string).trim();
}

function decodeJson(segment: string): Record<string, unknown> | null {
  return parseJson(Buffer.from(segment, 'base64url').toString());
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Constant-time compare: hashing first makes both sides the same length. */
function isSameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
