import {ENV} from '@/lib/constants';
import {ValidationError} from '@/lib/services/errors';
import {validEmail} from '@/lib/services/validation';

type Env = Record<string, string | undefined>;

/**
 * [83] Where "Contact us to upgrade" writes to, from UPGRADE_CONTACT_EMAIL (a team mailbox, never a person's own email
 * in code). Null when it is not set or not an email address: the pricing page then says to ask whoever runs App Register.
 */
export function upgradeContactEmail(env: Env = process.env): string | null {
  const value = env[ENV.upgradeContactEmail];
  if (!value) {
    return null;
  }
  try {
    return validEmail(value);
  } catch (error) {
    if (error instanceof ValidationError) {
      return null;
    }
    throw error;
  }
}
