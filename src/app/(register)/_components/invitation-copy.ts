import type {MyInvitation} from '@/lib/ui/api-client';
import {ROLE_LABEL} from '../settings/UsersSection';

/** [111] What an invitation says beside its workspace: the role, and who invited (their name, never an email). */
export function invitationDetail({role, invitedBy}: MyInvitation): string {
  return invitedBy ? `As ${ROLE_LABEL[role]}, invited by ${invitedBy}` : `As ${ROLE_LABEL[role]}`;
}
