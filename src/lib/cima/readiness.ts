import {
  APPLICABILITY,
  ASSESSMENT_CYCLE_STATE,
  CONTROL_STATUS,
  CONTROL_STATUSES,
  EVIDENCE_STATE,
  READINESS_LEVEL,
  SPEC_TEST_IDS,
  type Applicability,
  type AssessmentCycleState,
  type ControlStatus,
  type EvidenceState,
  type ReadinessLevel,
} from '@/lib/constants';

/**
 * [94] The readiness rules (spec §4, AC4): one status per control, by precedence, and the readiness figure. Pure, so the
 * server and the pages share them. An unknown value is a gap, never a pass: no evidence reads as missing evidence.
 */

export type ControlStatusInput = {
  applicability: Applicability;
  /** A not-applicable decision counts only once a second person has approved its rationale. */
  isRationaleApproved: boolean;
  isFailed: boolean;
  isOverdue: boolean;
  evidence: EvidenceState;
  /** An approver has reviewed the evidence. */
  isReviewed: boolean;
};

/** The first that holds: not applicable (approved), pending applicability, failed or overdue, missing or stale evidence, pending review, verified. */
export function controlStatus(input: ControlStatusInput): ControlStatus {
  if (input.applicability === APPLICABILITY.notApplicable && input.isRationaleApproved) {
    return CONTROL_STATUS.notApplicable;
  }
  if (input.applicability !== APPLICABILITY.applicable) {
    return CONTROL_STATUS.pendingApplicability;
  }
  if (input.isFailed) {
    return CONTROL_STATUS.failed;
  }
  if (input.isOverdue) {
    return CONTROL_STATUS.overdue;
  }
  if (input.evidence === EVIDENCE_STATE.missing) {
    return CONTROL_STATUS.missingEvidence;
  }
  if (input.evidence === EVIDENCE_STATE.stale) {
    return CONTROL_STATUS.staleEvidence;
  }
  return input.isReviewed ? CONTROL_STATUS.verified : CONTROL_STATUS.pendingReview;
}

export type Readiness = {
  /** Controls that apply: every control but those not applicable and those still pending applicability. */
  applicable: number;
  verified: number;
  /** Shown apart from the figure; while any is left, nothing is "fully ready". */
  pendingApplicability: number;
  byStatus: Record<ControlStatus, number>;
  /** Verified ÷ applicable × 100, rounded down so it never reads higher than it is; null (N/A) with no applicable control. */
  percent: number | null;
  isFullyReady: boolean;
};

/** The readiness of the statuses of an entity's active, in-force controls (preview controls are never passed in). */
export function readiness(statuses: ControlStatus[]): Readiness {
  const byStatus = Object.fromEntries(CONTROL_STATUSES.map((status) => [status, statuses.filter((value) => value === status).length])) as Record<ControlStatus, number>;
  const pendingApplicability = byStatus[CONTROL_STATUS.pendingApplicability];
  const applicable = statuses.length - byStatus[CONTROL_STATUS.notApplicable] - pendingApplicability;
  const verified = byStatus[CONTROL_STATUS.verified];
  const percent = applicable === 0 ? null : Math.floor((verified / applicable) * 100);
  return {applicable, verified, pendingApplicability, byStatus, percent, isFullyReady: applicable > 0 && verified === applicable && pendingApplicability === 0};
}

/**
 * [101] T06: readiness as a colour. Red when the annual assessment is overdue or a control has failed or is overdue; amber
 * for any other gap (no approved schedule, anything not verified, applicability still pending, nothing applicable);
 * green only when every applicable control is verified and the assessment is not overdue.
 */
export function readinessLevel(readiness: Readiness, cycle: AssessmentCycleState): ReadinessLevel {
  if (cycle === ASSESSMENT_CYCLE_STATE.overdue || readiness.byStatus[CONTROL_STATUS.failed] > 0 || readiness.byStatus[CONTROL_STATUS.overdue] > 0) {
    return READINESS_LEVEL.red;
  }
  return cycle === ASSESSMENT_CYCLE_STATE.notScheduled || !readiness.isFullyReady ? READINESS_LEVEL.amber : READINESS_LEVEL.green;
}

type SourceMetadata = {docTitle: string; docVersion: string; sourceUrl: string; retrievedOn: string | null; clauseRef: string; clauseText: string; classification: string};

/** Spec §6: a control can be active only with its source title, version, URL, retrieval date, clause and classification. */
export function hasSourceMetadata(control: SourceMetadata): boolean {
  return [control.docTitle, control.docVersion, control.sourceUrl, control.retrievedOn, control.clauseRef, control.clauseText, control.classification].every(
    (value) => typeof value === 'string' && value.trim() !== '',
  );
}

/** Spec §6: a control can be active only when the matrix names at least one acceptance test for it, each a real spec test id. */
export function hasTests(testIds: readonly string[]): boolean {
  return testIds.length > 0 && testIds.every((id) => SPEC_TEST_IDS.includes(id));
}
