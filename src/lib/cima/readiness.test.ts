import {describe, expect, it} from 'vitest';
import {APPLICABILITY, CONTROL_STATUS, EVIDENCE_STATE} from '@/lib/constants';
import {controlStatus, readiness, type ControlStatusInput} from './readiness';

/** [94] AC4: the status precedence and the readiness figure (spec §4). */

const VERIFIED: ControlStatusInput = {applicability: APPLICABILITY.applicable, isRationaleApproved: false, isFailed: false, isOverdue: false, evidence: EVIDENCE_STATE.current, isReviewed: true};

describe('[94] control status and readiness', () => {
  it('AC4: status follows the precedence not applicable (approved), pending applicability, failed or overdue, missing or stale evidence, pending review, verified', () => {
    const everything: ControlStatusInput = {applicability: APPLICABILITY.notApplicable, isRationaleApproved: true, isFailed: true, isOverdue: true, evidence: EVIDENCE_STATE.missing, isReviewed: false};
    expect(controlStatus(everything)).toBe(CONTROL_STATUS.notApplicable);
    expect(controlStatus({...everything, isRationaleApproved: false})).toBe(CONTROL_STATUS.pendingApplicability);
    expect(controlStatus({...everything, applicability: APPLICABILITY.pending})).toBe(CONTROL_STATUS.pendingApplicability);
    const applicable = {...everything, applicability: APPLICABILITY.applicable};
    expect(controlStatus(applicable)).toBe(CONTROL_STATUS.failed);
    expect(controlStatus({...applicable, isFailed: false})).toBe(CONTROL_STATUS.overdue);
    expect(controlStatus({...applicable, isFailed: false, isOverdue: false})).toBe(CONTROL_STATUS.missingEvidence);
    expect(controlStatus({...VERIFIED, evidence: EVIDENCE_STATE.stale})).toBe(CONTROL_STATUS.staleEvidence);
    expect(controlStatus({...VERIFIED, isReviewed: false})).toBe(CONTROL_STATUS.pendingReview);
    expect(controlStatus(VERIFIED)).toBe(CONTROL_STATUS.verified);
  });

  it('AC4: readiness is verified applicable controls ÷ applicable controls × 100, with pending applicability apart and blocking "fully ready"', () => {
    const statuses = [...Array(19).fill(CONTROL_STATUS.verified), ...Array(6).fill(CONTROL_STATUS.missingEvidence), CONTROL_STATUS.notApplicable, CONTROL_STATUS.pendingApplicability];
    expect(readiness(statuses)).toMatchObject({applicable: 25, verified: 19, pendingApplicability: 1, percent: 76, isFullyReady: false});
    expect(readiness([CONTROL_STATUS.verified, CONTROL_STATUS.verified, CONTROL_STATUS.pendingApplicability])).toMatchObject({percent: 100, isFullyReady: false});
    expect(readiness([CONTROL_STATUS.verified, CONTROL_STATUS.notApplicable])).toMatchObject({percent: 100, isFullyReady: true});
  });

  it('AC4: zero applicable controls is N/A, never 0% or 100%, and never fully ready', () => {
    expect(readiness([])).toMatchObject({applicable: 0, percent: null, isFullyReady: false});
    expect(readiness([CONTROL_STATUS.notApplicable, CONTROL_STATUS.pendingApplicability])).toMatchObject({applicable: 0, percent: null, isFullyReady: false});
  });

  it('edge: readiness rounds down, so 199 of 200 verified reads 99%, never 100%', () => {
    expect(readiness([...Array(199).fill(CONTROL_STATUS.verified), CONTROL_STATUS.pendingReview]).percent).toBe(99);
  });
});
