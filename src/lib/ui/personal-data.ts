import {REMOVED_PERSON_NAME} from '@/lib/constants';

/**
 * [41] What removing a person's personal data does, as the confirmation in Settings › Data says it. [140] When approved
 * CIMA inspection report snapshots name them, it says how many, and that those keep the name (decision C10); when none
 * do, it says nothing about them.
 */
export function removalDescription(approvedReportSnapshots: number): string {
  const kept =
    approvedReportSnapshots === 1
      ? '1 approved snapshot of CIMA inspection reports names them. It keeps the name: an approved report is a regulatory record.'
      : `${approvedReportSnapshots} approved snapshots of CIMA inspection reports name them. They keep the name: an approved report is a regulatory record.`;
  return [
    `Their name and email are replaced for good. Applications, notices and the audit trail keep every entry, and those entries read "${REMOVED_PERSON_NAME}". Notes people typed are not changed.`,
    approvedReportSnapshots > 0 ? kept : null,
    'This cannot be undone.',
  ]
    .filter(Boolean)
    .join(' ');
}
