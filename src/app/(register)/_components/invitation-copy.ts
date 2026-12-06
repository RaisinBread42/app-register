import type {MyInvitation} from '@/lib/ui/api-client';
import {ROLE_LABEL} from '../settings/UsersSection';

/**
 * [111] What an invitation says beside its workspace: the role, and who invited: their name and their email's domain
 * (verified, so a copy from another domain reads differently; never the address), or that an API key did.
 */
export function invitationDetail({role, invitedBy, inviterDomain}: MyInvitation): string {
  const from = invitedBy ? `invited by ${invitedBy}${inviterDomain ? ` · ${inviterDomain}` : ''}` : 'invited with an API key';
  return `As ${ROLE_LABEL[role]}, ${from}`;
}
