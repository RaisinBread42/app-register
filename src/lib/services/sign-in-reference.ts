import {COGNITO_SIGNED_IN_AS_MINUTES, MS_PER_SECOND, SIGN_IN_REFERENCE_PURPOSE} from '@/lib/constants';
import {isUuid} from '@/lib/db/ids';
import {hasCredentialsKey, open, seal} from '@/lib/secret-box';
import {UnauthorizedError} from './errors';

/**
 * [111] A short-lived reference to someone Cognito signed in who is in no workspace yet, so the sign-in page can ask
 * for their open invitations each time it renders instead of keeping them in a cookie. It holds their user id and when
 * it ends, sealed with CREDENTIALS_KEY (`secret-box`: AES-256-GCM), so nobody without the server's key can read, make
 * or change one. Anything that is not a live reference reads as "sign in again".
 */

const PART_SEPARATOR = '.';
const SEALED_PARTS = 3;
const LIFETIME_MS = COGNITO_SIGNED_IN_AS_MINUTES * 60 * MS_PER_SECOND;
const SIGN_IN_AGAIN = 'Your sign-in has ended. Please sign in again.';

/** A reference for this person, for COGNITO_SIGNED_IN_AS_MINUTES from `now`; null when CREDENTIALS_KEY is not set. */
export function signInReference(userId: string, now: Date): string | null {
  if (!hasCredentialsKey()) {
    return null;
  }
  const {iv, tag, ciphertext} = seal([SIGN_IN_REFERENCE_PURPOSE, userId, now.getTime() + LIFETIME_MS].join(PART_SEPARATOR));
  return [iv, tag, ciphertext].join(PART_SEPARATOR);
}

/** The user id a live reference names; a 401 for anything else (missing, changed, made up, ended, or no key). */
export function referencedUserId(reference: unknown, now: Date): string {
  const [purpose, userId = '', endsAt] = opened(reference);
  if (purpose !== SIGN_IN_REFERENCE_PURPOSE || !isUuid(userId) || !(Number(endsAt) > now.getTime())) {
    throw new UnauthorizedError(SIGN_IN_AGAIN);
  }
  return userId;
}

/** What a reference sealed, in its parts; none when it does not open. */
function opened(reference: unknown): string[] {
  const parts = typeof reference === 'string' ? reference.split(PART_SEPARATOR) : [];
  if (parts.length !== SEALED_PARTS) {
    return [];
  }
  const [iv, tag, ciphertext] = parts;
  try {
    return open({iv, tag, ciphertext}).split(PART_SEPARATOR);
  } catch {
    return [];
  }
}
