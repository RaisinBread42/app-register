import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import {ENV} from '@/lib/constants';

/**
 * [42] Secrets at rest (decision D11): source tokens are encrypted with AES-256-GCM under a key from the
 * CREDENTIALS_KEY environment variable (32 random bytes, base64), never stored in the database or logged. Each secret
 * has its own random IV, and the GCM tag makes a changed ciphertext fail to open instead of yielding garbage.
 */

export type SealedSecret = {ciphertext: string; iv: string; tag: string};

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64 = 'base64';

/** Thrown when CREDENTIALS_KEY is missing or not 32 bytes: no source can be connected until it is set. */
export class CredentialsKeyError extends Error {
  constructor() {
    super(`${ENV.credentialsKey} is not set to 32 random bytes in base64: sources that need a token cannot be connected`);
    this.name = 'CredentialsKeyError';
  }
}

function key(raw: string | undefined = process.env[ENV.credentialsKey]): Buffer {
  const bytes = raw ? Buffer.from(raw, BASE64) : Buffer.alloc(0);
  if (bytes.length !== KEY_BYTES) {
    throw new CredentialsKeyError();
  }
  return bytes;
}

/** Whether a valid key is set, so the UI can say why a token cannot be added. */
export function hasCredentialsKey(): boolean {
  try {
    key();
    return true;
  } catch {
    return false;
  }
}

export function seal(secret: string, rawKey?: string): SealedSecret {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key(rawKey), iv, {authTagLength: TAG_BYTES});
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {ciphertext: ciphertext.toString(BASE64), iv: iv.toString(BASE64), tag: cipher.getAuthTag().toString(BASE64)};
}

export function open(sealed: SealedSecret, rawKey?: string): string {
  const tag = Buffer.from(sealed.tag, BASE64);
  // The full 16-byte tag only: a shortened tag would make forging a ciphertext far easier.
  if (tag.length !== TAG_BYTES) {
    throw new Error('The sealed secret is damaged');
  }
  const decipher = createDecipheriv(ALGORITHM, key(rawKey), Buffer.from(sealed.iv, BASE64), {authTagLength: TAG_BYTES});
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, BASE64)), decipher.final()]).toString('utf8');
}
