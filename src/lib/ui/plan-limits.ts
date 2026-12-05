import type {PlanAllowance} from '@/lib/constants';
import type {ImportPlan, PlanUsage} from './api-client';

/** [83] One of the free plan's allowances when all of it is used (the upgrade card shows then), or null while there is room or no limit. */
export function fullAllowance(plan: PlanUsage | null, kind: PlanAllowance): {used: number; limit: number} | null {
  const allowance = plan?.[kind];
  return allowance && allowance.limit !== null && allowance.used >= allowance.limit ? {used: allowance.used, limit: allowance.limit} : null;
}

/** [83] Why an import's dry run cannot be imported on the plan, in words, or null when its new rows fit. */
export function importLimitSentence(plan: ImportPlan): string | null {
  const adding = plan.counts.create;
  if (plan.appsRoom === null || adding <= plan.appsRoom) {
    return null;
  }
  return `This file adds ${adding} applications, and the free plan has room for ${plan.appsRoom} more: import at most ${plan.appsRoom}, or see the paid plan.`;
}

/**
 * [83] The "Contact us to upgrade" link: an email to the configured mailbox naming the workspace and its id, so the
 * operator can switch it with `scripts/set-plan.ts`. Nothing personal is put in it.
 */
export function upgradeMailto(email: string, workspace: {id: string; name: string}): string {
  const subject = `Upgrade App Register: ${workspace.name}`;
  const body = `Please move this workspace to the paid plan.\n\nWorkspace: ${workspace.name}\nWorkspace id: ${workspace.id}`;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
