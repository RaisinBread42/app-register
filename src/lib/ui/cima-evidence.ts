import {
  BYTES_PER_KB,
  BYTES_PER_MB,
  EVIDENCE_FILE_EXTENSIONS,
  EVIDENCE_FILE_MAX_BYTES,
  EVIDENCE_GAP,
  EVIDENCE_STATE,
  FINDING_CLOSURE,
  FINDING_GAP,
  FINDING_SEVERITIES,
  FINDING_SEVERITY,
  RETEST_RESULT,
  RETEST_RESULTS,
  SCAN_STATUS,
  type EvidenceGap,
  type FindingClosure,
  type FindingGap,
  type FindingSeverity,
  type RetestResult,
} from '@/lib/constants';
import type {EntityControl, Evidence, EvidenceVersion, RetentionPeriod} from './api-client';
import {CIMA_SOURCE_LABEL} from './cima';
import {formatDate} from './register-view';

/** [95] Words for the Evidence & Findings tab. They say what is kept and what is still missing; they never judge the entity. */

type Tone = 'success' | 'warning' | 'error' | 'accent' | 'neutral';
const EXPIRED = 'Expired';

export const EVIDENCE_GAP_LABEL: Record<EvidenceGap, string> = {
  [EVIDENCE_GAP.owner]: 'No accountable owner',
  [EVIDENCE_GAP.source]: 'No source',
  [EVIDENCE_GAP.scope]: 'No scope',
  [EVIDENCE_GAP.classification]: 'No classification',
  [EVIDENCE_GAP.review]: 'Not reviewed by a person',
  [EVIDENCE_GAP.expired]: EXPIRED,
  [EVIDENCE_GAP.scan]: 'Waiting for its malware scan',
  [EVIDENCE_GAP.infected]: 'Failed the malware scan',
};

export const FINDING_GAP_LABEL: Record<FindingGap, string> = {
  [FINDING_GAP.owner]: 'No accountable owner',
  [FINDING_GAP.action]: 'No action agreed',
  [FINDING_GAP.dueDate]: 'No due date',
  [FINDING_GAP.overdue]: 'Past its due date',
};

export const FINDING_SEVERITY_LABEL: Record<FindingSeverity, string> = {
  [FINDING_SEVERITY.low]: 'Low',
  [FINDING_SEVERITY.medium]: 'Medium',
  [FINDING_SEVERITY.high]: 'High',
  [FINDING_SEVERITY.critical]: 'Critical',
};
export const FINDING_SEVERITY_OPTIONS = FINDING_SEVERITIES.map((value) => ({value, label: FINDING_SEVERITY_LABEL[value]}));

export const RETEST_RESULT_LABEL: Record<RetestResult, string> = {[RETEST_RESULT.pass]: 'Passed', [RETEST_RESULT.fail]: 'Failed'};
export const RETEST_RESULT_OPTIONS = RETEST_RESULTS.map((value) => ({value, label: RETEST_RESULT_LABEL[value]}));

export const FINDING_CLOSURE_LABEL: Record<FindingClosure, string> = {
  [FINDING_CLOSURE.retest]: 'Its latest retest passed',
  [FINDING_CLOSURE.rationale]: 'Its rationale was approved',
};

/** The accepted file types, for the file picker. */
export const EVIDENCE_FILE_ACCEPT = EVIDENCE_FILE_EXTENSIONS.map((extension) => `.${extension}`).join(',');
export const EVIDENCE_FILE_DESCRIPTION = `${EVIDENCE_FILE_EXTENSIONS.map((extension) => extension.toUpperCase()).join(', ')}, at most ${EVIDENCE_FILE_MAX_BYTES / BYTES_PER_MB} MB. It waits for a malware scan before anyone can download or review it.`;

/** Until a scanner is set up, files wait: said once, above the evidence. */
export const NO_SCANNER_COPY = 'No malware scanner is set up yet, so uploaded files wait for their scan: nobody can download or review them until it is clean. Links to evidence kept elsewhere are not affected.';

/** "120 KB": a file's size in words. */
export function fileSizeLabel(bytes: number): string {
  return bytes >= BYTES_PER_MB ? `${(bytes / BYTES_PER_MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`;
}

/** One version's state in words and its colour: a failed scan is red; waiting, expired or unreviewed is a gap; only reviewed and current is green. */
export function versionTag(version: EvidenceVersion): {label: string; tone: Tone} {
  if (version.scanStatus === SCAN_STATUS.infected) return {label: 'Failed malware scan', tone: 'error'};
  if (version.filesDeletedAt) return {label: 'Files deleted', tone: 'neutral'};
  if (version.scanStatus === SCAN_STATUS.pending) return {label: 'Waiting for malware scan', tone: 'warning'};
  if (version.state === EVIDENCE_STATE.stale) return {label: EXPIRED, tone: 'warning'};
  if (!version.reviewedAt) return {label: 'Awaiting review', tone: 'accent'};
  return {label: 'Reviewed', tone: 'success'};
}

/** An evidence record's state: archived, or its current version's. */
export function evidenceTag(evidence: Evidence): {label: string; tone: Tone} {
  return evidence.archivedAt ? {label: 'Archived', tone: 'neutral'} : versionTag(evidence.current);
}

export const FINDING_SEVERITY_TONE: Record<FindingSeverity, Tone> = {
  [FINDING_SEVERITY.low]: 'neutral',
  [FINDING_SEVERITY.medium]: 'warning',
  [FINDING_SEVERITY.high]: 'error',
  [FINDING_SEVERITY.critical]: 'error',
};

/** "Rule: 24 months", or that no period is set and files are kept until one is. */
export function retentionLine(period: RetentionPeriod): string {
  const measure = CIMA_SOURCE_LABEL[period.measure];
  return period.retentionMonths === null ? `${measure}: not set. Files of evidence for its controls are kept until it is.` : `${measure}: ${period.retentionMonths} months after the evidence expires`;
}

/** How long one record's files are kept, from every measure its controls have ever come from. */
export function keptUntilLine(evidence: Evidence): string {
  const {measures, unset, keptUntil} = evidence.retention;
  if (measures.length === 0) return 'Kept: it has never been linked to a control, so no retention period covers it yet and its files cannot be deleted';
  if (unset.length > 0) return `Kept until a retention period is set for: ${unset.map((measure) => CIMA_SOURCE_LABEL[measure]).join(', ')}`;
  return keptUntil ? `Kept until ${formatDate(keptUntil)}` : 'Kept until a retention period is set';
}

/** The steps on one evidence record and on one finding: each gets its own Idempotency-Key when the page renders. */
export const EVIDENCE_STEPS = ['edit', 'replace', 'review', 'archive', 'hold', 'deleteFiles'] as const;
export const FINDING_STEPS = ['edit', 'retest', 'close'] as const;
export type EvidenceKeys = Record<(typeof EVIDENCE_STEPS)[number], string>;
export type FindingKeys = Record<(typeof FINDING_STEPS)[number], string>;

/** A record linked to a control, as the control's drawer shows it: only current and reviewed is green. */
export function linkedEvidenceTag(evidence: EntityControl['linkedEvidence'][number]): {label: string; tone: Tone} {
  if (evidence.state === EVIDENCE_STATE.stale) return {label: EXPIRED, tone: 'warning'};
  if (evidence.state === EVIDENCE_STATE.missing) return {label: 'Not usable yet: its file is not clean', tone: 'warning'};
  return evidence.isReviewed ? {label: 'Reviewed', tone: 'success'} : {label: 'Awaiting review', tone: 'accent'};
}
