import {
  CIMA_REPORT_KIND,
  EVIDENCE_STATE,
  EXIT_TASK_STATUS,
  FINDING_STATUS,
  REPORT_STATUS,
  type CimaReportKind,
  type EvidenceState,
  type ExitTaskStatus,
  type FindingStatus,
  type ReportStatus,
} from '@/lib/constants';

/**
 * [106] Words for Governance › CIMA › Reports and the nine inspection reports. A report describes the records kept and
 * what they lack; it never judges the entity, and it is never presented as a form CIMA issued.
 */

/** AC2: on every report, its preview, its PDF cover, the bundle's README and the screen. */
export const INSPECTION_AID_LABEL = 'Product-generated inspection aid, not an official CIMA form';

export type ReportDefinition = {
  title: string;
  /** What the report covers, in one line. */
  scope: string;
  /** What it leaves out, and why. */
  exclusions: string[];
  /** The spec features whose control clauses it cites (the controls report cites each control's own clause). */
  features: string[];
};

const ARCHIVED_APPS = 'Archived applications are left out.';
const ONE_ENTITY = 'Records of other legal entities are left out.';

export const REPORT_DEFINITION: Record<CimaReportKind, ReportDefinition> = {
  [CIMA_REPORT_KIND.providers]: {
    title: 'Outsourcing and critical provider register',
    scope: 'Every open outsourcing arrangement of the entity, with its provider, materiality, criticality, locations and due diligence.',
    exclusions: ['Terminated arrangements are left out: their exit is in the continuity report.', ONE_ENTITY],
    features: ['F03'],
  },
  [CIMA_REPORT_KIND.assets]: {
    title: 'Asset inventory',
    scope: 'Every application the entity relies on, with its criticality, classification and recovery objectives.',
    exclusions: [ARCHIVED_APPS, 'Applications removed from the entity are left out.', ONE_ENTITY],
    features: ['F02'],
  },
  [CIMA_REPORT_KIND.risks]: {
    title: 'Risk register',
    scope: 'Every risk recorded for the entity, with its inherent and residual scores, treatment, owner and approval.',
    exclusions: [ONE_ENTITY],
    features: ['F05'],
  },
  [CIMA_REPORT_KIND.contracts]: {
    title: 'Contract obligations and renewal schedule',
    scope: 'Every agreement with a provider, its current terms and notice deadline, and every obligation it holds.',
    exclusions: ['Earlier versions of an agreement are left out: the current terms are shown.', ONE_ENTITY],
    features: ['F04'],
  },
  [CIMA_REPORT_KIND.controls]: {
    title: 'Control assessment and gaps',
    scope: 'Every control of the active control pack, with its applicability, status, evidence and open findings.',
    exclusions: ['Preview packs are left out: only the active pack is assessed.', ONE_ENTITY],
    features: [],
  },
  [CIMA_REPORT_KIND.board]: {
    title: 'Board oversight pack',
    scope: 'Self-assessments, the decisions of the governing body and the actions they set, with their owners and due dates.',
    exclusions: [ONE_ENTITY],
    features: ['F06'],
  },
  [CIMA_REPORT_KIND.findings]: {
    title: 'Audit findings and remediation',
    scope: 'Every finding recorded for the entity, open and closed, with its owner, due date, retests and the controls it is about.',
    exclusions: [ONE_ENTITY],
    features: ['F10'],
  },
  [CIMA_REPORT_KIND.continuity]: {
    title: 'Continuity and testing',
    scope: 'Continuity plans, their recovery tests and exit tasks, and the critical applications and providers no plan covers.',
    exclusions: [ARCHIVED_APPS, ONE_ENTITY],
    features: ['F08'],
  },
  [CIMA_REPORT_KIND.incidents]: {
    title: 'Incident chronology and notification history',
    scope: 'Every incident of the entity as a timeline: discovery, chronology, corrections, notifications to CIMA and closure.',
    exclusions: ['Times are in the entity’s time zone.', ONE_ENTITY],
    features: ['F09'],
  },
};

/** Column headings the reports share. */
export const COLUMN = {
  kind: 'Kind',
  owner: 'Owner',
  status: 'Status',
  dueOn: 'Due on',
  title: 'Title',
  provider: 'Provider',
  date: 'Date',
  criticality: 'Criticality',
  severity: 'Severity',
  materiality: 'Materiality',
} as const;

/** What a row is, where one report lists several kinds of record. */
export const ROW_KIND = {
  agreement: 'Agreement',
  obligation: 'Obligation',
  selfAssessment: 'Self-assessment',
  decision: 'Board decision',
  action: 'Board action',
  plan: 'Plan',
  recoveryTest: 'Recovery test',
  appWithoutPlan: 'Application without a plan',
  providerWithoutPlan: 'Provider without a plan',
} as const;

/** The events of an incident's timeline. */
export const INCIDENT_EVENT = {discovered: 'Discovered', chronology: 'Chronology entry', correction: 'Correction', closed: 'Closed'} as const;

export const UNCOVERED = 'No continuity plan covers it';
export const UNKNOWN_AND_UNCOVERED = 'Criticality or materiality not recorded, and no plan covers it';
export const packVersionLabel = (version: number) => `Pack version ${version}`;

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  [REPORT_STATUS.draft]: 'Draft',
  [REPORT_STATUS.approved]: 'Approved',
};

export const EVIDENCE_STATE_LABEL: Record<EvidenceState, string> = {
  [EVIDENCE_STATE.missing]: 'not usable',
  [EVIDENCE_STATE.stale]: 'expired: not cover',
  [EVIDENCE_STATE.current]: 'current',
};

export const FINDING_STATUS_LABEL: Record<FindingStatus, string> = {[FINDING_STATUS.open]: 'Open', [FINDING_STATUS.closed]: 'Closed'};
export const EXIT_TASK_STATUS_LABEL: Record<ExitTaskStatus, string> = {[EXIT_TASK_STATUS.open]: 'Open', [EXIT_TASK_STATUS.done]: 'Done'};

export const OVERDUE = 'Overdue';
export const NO_OWNER = 'No accountable owner';
export const ARCHIVED_EVIDENCE = 'archived: not cover';
export const NOT_RECORDED = 'Not recorded';
export const NO_PACK = 'No active control pack: a gap';
export const NO_COMPLIANCE_OWNER = 'No compliance owner: a gap';

/** The cover of every report, in this order. */
export const COVER_LABEL = {
  entity: 'Legal entity',
  report: 'Report',
  asOf: 'As of',
  pack: 'Control pack',
  scope: 'Scope',
  owner: 'Owner',
  approval: 'Approval status',
  generated: 'Generated',
  records: 'Records',
  redacted: 'Redacted',
  label: 'This document',
} as const;

export const SECTION_TITLE = {
  register: 'Register',
  gaps: 'Unresolved gaps',
  evidence: 'Evidence references',
  clauses: 'Source clauses',
  exclusions: 'Exclusions',
} as const;

export const EMPTY_REGISTER = 'Nothing is recorded in this register yet. An empty register shows that nothing was recorded, not that nothing is needed.';
export const NO_GAPS_RECORDED = 'No gap is recorded against the records listed; anything not recorded is not checked.';
export const NO_EVIDENCE_LINKED = 'No evidence is linked to these records.';
export const NO_CLAUSES = 'No clause is cited: no active control pack covers this report.';
export const REDACTED_NOTE =
  'Yes: people’s names, free text, links, evidence titles and attachments are left out; provider and application names are business names, not personal data, and stay';
export const PDF_MORE_NOTE = 'see the CSV for every record';
/** The bundle's README: which evidence versions its attachments folder holds. */
export const ATTACHMENTS_CURRENT = 'The attachments folder holds the current version of each evidence file that is clean and kept, as it stands at download.';
export const ATTACHMENTS_CITED =
  'The attachments folder holds the evidence versions the reports cite that were usable (clean, kept and not archived) when the snapshot was made, as they were then; never a later version.';
/** The manifest's note on a cited evidence file whose bytes were deleted past retention: listed by its recorded SHA-256. */
export const NOT_HELD = 'no longer held';
/** The manifest's note on a cited evidence file that was waiting for its scan, quarantined or archived when the snapshot was made. */
export const NOT_USABLE = 'not usable when the snapshot was made';

/** The approval line on a cover: Draft until a second person approves the snapshot. */
export function approvalLine(status: {approvedByName: string | null; approvedAt: Date | null}, formatDate: (date: Date) => string): string {
  return status.approvedAt && status.approvedByName
    ? `${REPORT_STATUS_LABEL[REPORT_STATUS.approved]} by ${status.approvedByName} on ${formatDate(status.approvedAt)}`
    : `${REPORT_STATUS_LABEL[REPORT_STATUS.draft]}: not approved`;
}

/**
 * A report's file name: numbered in the order of the nine reports, so they sort the same everywhere, then `state` (the
 * day and draft or approved, or current, and whether it is redacted), so a file on its own still says what it is.
 */
export function reportFileName(kind: CimaReportKind, index: number, state: string, extension: string): string {
  return `${String(index + 1).padStart(2, '0')}-${kind}-${state}.${extension}`;
}

/** The screen. */
export const REPORTS_COPY = {
  intro: 'Nine reports built from this entity’s records: preview one, download it as PDF or CSV, or export them all with the evidence files.',
  currentHeading: 'Current state',
  currentIntro: 'Built from the records as they are now. Not approved: each one says Draft.',
  snapshotsHeading: 'Snapshots',
  snapshotsIntro: 'A snapshot freezes all nine reports as they are when it is made. Once a second person approves it, it never changes.',
  generate: 'Generate snapshot',
  approve: 'Approve',
  preview: 'Preview',
  closePreview: 'Close',
  exportZip: 'Export ZIP',
  exportRedacted: 'Export redacted ZIP',
  redactedHint: 'Redacted: leaves out people’s names, free text, links, evidence titles and attachments. Provider and application names stay.',
  ownApproval: 'You generated it: someone else approves it.',
} as const;
