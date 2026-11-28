import {randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions} from 'node:crypto';
import {PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH} from '@/lib/constants';
import {ValidationError} from './errors';

/**
 * [37] Passwords (D8): hashed with Node's scrypt, no new library. Stored as
 * `scrypt$N$r$p$salt$hash`, so the cost can be raised later without breaking old hashes.
 */

/** OWASP's scrypt minimum (Password Storage Cheat Sheet): N=2^14, r=8, p=5, about 16 MiB per hash. */
const COST = {N: 16384, r: 8, p: 5} as const;
const KEY_BYTES = 64;
const SALT_BYTES = 16;
const SCHEME = 'scrypt';
const SEPARATOR = '$';

function scrypt(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, KEY_BYTES, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** The password, or a 400 when it is too short or too long. Never trims: spaces are part of it. */
export function validatePassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
    throw new ValidationError(`A password needs ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters`);
  }
  return value;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(password, salt, COST);
  return [SCHEME, COST.N, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join(SEPARATOR);
}

/** True when the password matches the stored hash; a malformed hash never matches. Constant time. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split(SEPARATOR);
  if (scheme !== SCHEME || !salt || !hash) {
    return false;
  }
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), {N: Number(n), r: Number(r), p: Number(p)});
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** A hash no password matches, checked against when the email is unknown so the answer takes as long either way. */
export const UNKNOWN_USER_HASH = [SCHEME, COST.N, COST.r, COST.p, Buffer.alloc(SALT_BYTES).toString('base64'), Buffer.alloc(KEY_BYTES).toString('base64')].join(SEPARATOR);
