import {REMOVED_PERSON_NAME} from '@/lib/constants';

/**
 * [140] When Settings › Data cannot count the approved inspection reports that name someone: the check failed, so the
 * confirmation does not open and nothing is removed.
 */
export const REMOVAL_CHECK_FAILED = 'Could not check which approved inspection reports name them, so nothing was removed. Please try again.';

/**
 * [41] What removing a person's personal data does, as the confirmation in Settings › Data says it. [140] When approved
 * CIMA inspection report snapshots hold their current name, it says how many, and that those keep it (decision C10);
 * when none do, it says nothing about them.
 */
export function removalDescription(approvedReportSnapshots: number): string {
  const kept =
    approvedReportSnapshots === 1
      ? '1 approved CIMA inspection report snapshot holds their current name. It keeps it: approved reports are the regulator’s record.'
      : `${approvedReportSnapshots} approved CIMA inspection report snapshots hold their current name. They keep it: approved reports are the regulator’s record.`;
  return [
    `Their name and email are replaced for good. Applications, notices and the audit trail keep every entry, and those entries read "${REMOVED_PERSON_NAME}". Notes people typed are not changed.`,
    approvedReportSnapshots > 0 ? kept : null,
    'This cannot be undone.',
  ]
    .filter(Boolean)
    .join(' ');
}
