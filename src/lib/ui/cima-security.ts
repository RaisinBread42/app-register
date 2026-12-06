import {
  CADENCE_BASIS,
  NOTICE_REMEDIATION_GAP,
  SECURITY_AREA,
  SECURITY_CSV_COLUMNS,
  SECURITY_RESULT,
  SECURITY_ROW_ACTION,
  SECURITY_TASK_GAP,
  SECURITY_TASK_STATE,
  type NoticeRemediationGap,
  type SecurityArea,
  type SecurityResult,
  type SecurityRowAction,
  type SecurityTaskGap,
  type SecurityTaskState,
} from '@/lib/constants';
import type {SecurityTask} from './api-client';

/**
 * [103] Words for the technical security evidence page. They say what was imported or linked and what is still missing;
 * App Register runs no scan or test itself, and the words never judge the entity.
 */

type Tone = 'success' | 'warning' | 'error' | 'accent' | 'neutral';

export const SECURITY_AREA_LABEL: Record<SecurityArea, string> = {
  [SECURITY_AREA.accessReview]: 'Access reviews',
  [SECURITY_AREA.privilegedAccess]: 'Privileged access',
  [SECURITY_AREA.configurationBaseline]: 'Configuration baselines',
  [SECURITY_AREA.loggingMonitoring]: 'Logging and monitoring',
  [SECURITY_AREA.patching]: 'Patching',
  [SECURITY_AREA.changeControl]: 'Change control',
  [SECURITY_AREA.secureDevelopment]: 'Secure development',
  [SECURITY_AREA.vulnerabilityAssessment]: 'Vulnerability assessments',
  [SECURITY_AREA.penetrationTest]: 'Penetration tests',
  [SECURITY_AREA.networkSecurity]: 'Network security',
  [SECURITY_AREA.encryption]: 'Encryption',
  [SECURITY_AREA.training]: 'Security training',
  [SECURITY_AREA.dataProtection]: 'Data protection',
};

/** A task's state and its colour: an open finding is red, a gap or a lapsed cadence amber, only evidenced in time green. */
export const SECURITY_TASK_STATE_TAG: Record<SecurityTaskState, {label: string; tone: Tone}> = {
  [SECURITY_TASK_STATE.failed]: {label: 'Open finding', tone: 'error'},
  [SECURITY_TASK_STATE.noEvidence]: {label: 'No evidence yet', tone: 'warning'},
  [SECURITY_TASK_STATE.stale]: {label: 'Stale: past its cadence', tone: 'warning'},
  [SECURITY_TASK_STATE.current]: {label: 'Evidenced within its cadence', tone: 'success'},
};

export const SECURITY_TASK_GAP_LABEL: Record<SecurityTaskGap, string> = {
  [SECURITY_TASK_GAP.owner]: 'No accountable owner',
  [SECURITY_TASK_GAP.cadenceUnapproved]: 'Policy cadence not approved',
};

export const NOTICE_REMEDIATION_GAP_LABEL: Record<NoticeRemediationGap, string> = {
  [NOTICE_REMEDIATION_GAP.unassigned]: 'Nobody assigned',
  [NOTICE_REMEDIATION_GAP.assigneeLeft]: 'Assignee has left',
};

export const SECURITY_RESULT_LABEL: Record<SecurityResult, string> = {[SECURITY_RESULT.pass]: 'Passed', [SECURITY_RESULT.fail]: 'Failed'};

export const SECURITY_ROW_ACTION_LABEL: Record<SecurityRowAction, string> = {
  [SECURITY_ROW_ACTION.add]: 'Add the result',
  [SECURITY_ROW_ACTION.retest]: 'Record as a retest of its open finding',
  [SECURITY_ROW_ACTION.duplicate]: 'Already imported: skip',
  [SECURITY_ROW_ACTION.error]: 'Cannot import',
};

/** The import dialog's description of the file it takes. */
export const SECURITY_CSV_DESCRIPTION = `Columns: ${SECURITY_CSV_COLUMNS.join(', ')}. One row per result an outside scanner or tester reported. A fail needs a severity and opens a finding; a later result with the same area and reference is a retest of that finding.`;

/** "Every 12 months, R2 9.1(h)", or a policy cadence with who set it and whether it is approved. */
export function cadenceLine(task: SecurityTask): string {
  const every = `Every ${task.cadenceMonths} ${task.cadenceMonths === 1 ? 'month' : 'months'}`;
  if (task.cadenceBasis === CADENCE_BASIS.clause) {
    return `${every}, ${task.cadenceClause}`;
  }
  return task.cadenceApprovedByName ? `${every}, policy approved by ${task.cadenceApprovedByName}` : `${every}, policy not approved yet`;
}
