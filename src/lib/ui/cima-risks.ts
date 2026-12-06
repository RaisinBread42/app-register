import {
  DUE_DILIGENCE_AREA,
  DUE_DILIGENCE_AREA_FIELD,
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_NOTE,
  DUE_DILIGENCE_RESULT,
  DUE_DILIGENCE_RESULTS,
  EXCEPTION_STATUS,
  RISK_GAP,
  RISK_RATING_MAX,
  RISK_RATING_MIN,
  RISK_TREATMENT,
  RISK_TREATMENTS,
  dueDiligenceAreaNote,
  type DueDiligenceArea,
  type DueDiligenceResult,
  type ExceptionStatus,
  type RiskGap,
  type RiskTreatment,
} from '@/lib/constants';
import type {Risk, RiskInput, RiskPolicy} from './api-client';

/** [99] Words for the Risks tab and the due diligence on an arrangement. They describe the records kept; they never judge the entity. */

export const RISK_TREATMENT_LABEL: Record<RiskTreatment, string> = {
  [RISK_TREATMENT.mitigate]: 'Mitigate',
  [RISK_TREATMENT.accept]: 'Accept',
  [RISK_TREATMENT.transfer]: 'Transfer',
  [RISK_TREATMENT.avoid]: 'Avoid',
};
export const RISK_TREATMENT_OPTIONS = RISK_TREATMENTS.map((value) => ({value, label: RISK_TREATMENT_LABEL[value]}));

export const RISK_GAP_LABEL: Record<RiskGap, string> = {
  [RISK_GAP.inherentUnknown]: 'Inherent risk not assessed',
  [RISK_GAP.residualUnknown]: 'Residual risk not assessed',
  [RISK_GAP.treatmentMissing]: 'No treatment decided',
  [RISK_GAP.ownerMissing]: 'No accountable owner',
  [RISK_GAP.reviewDateMissing]: 'No review date',
  [RISK_GAP.reviewOverdue]: 'Review overdue',
  [RISK_GAP.notApproved]: 'Not approved',
};

/** 1 (lowest) to 5 (highest), for likelihood and impact. */
export const RATING_OPTIONS = Array.from({length: RISK_RATING_MAX - RISK_RATING_MIN + 1}, (_, index) => {
  const value = String(RISK_RATING_MIN + index);
  return {value, label: value};
});

export const DUE_DILIGENCE_AREA_LABEL: Record<DueDiligenceArea, string> = {
  [DUE_DILIGENCE_AREA.capability]: 'Capability',
  [DUE_DILIGENCE_AREA.financialViability]: 'Financial viability',
  [DUE_DILIGENCE_AREA.security]: 'Security',
  [DUE_DILIGENCE_AREA.independentAssurance]: 'Independent assurance',
  [DUE_DILIGENCE_AREA.jurisdictions]: 'Jurisdictions',
  [DUE_DILIGENCE_AREA.subcontractors]: 'Subcontractors',
  [DUE_DILIGENCE_AREA.dataIsolation]: 'Data isolation',
  [DUE_DILIGENCE_AREA.recovery]: 'Recovery',
  [DUE_DILIGENCE_AREA.exit]: 'Exit',
};

export const DUE_DILIGENCE_RESULT_LABEL: Record<DueDiligenceResult, string> = {
  [DUE_DILIGENCE_RESULT.satisfactory]: 'Satisfactory',
  [DUE_DILIGENCE_RESULT.concern]: 'Concern',
  [DUE_DILIGENCE_RESULT.notApplicable]: 'Not applicable',
};
export const DUE_DILIGENCE_RESULT_OPTIONS = DUE_DILIGENCE_RESULTS.map((value) => ({value, label: DUE_DILIGENCE_RESULT_LABEL[value]}));

export const EXCEPTION_STATUS_LABEL: Record<ExceptionStatus, string> = {
  [EXCEPTION_STATUS.pending]: 'Waiting for approval',
  [EXCEPTION_STATUS.inForce]: 'Approved',
  [EXCEPTION_STATUS.expired]: 'Expired: the gap is open again',
  [EXCEPTION_STATUS.ended]: 'Ended: the review was done',
};

/** The history's field names for due diligence (`security.result`, `expiresOn`), in words. */
export const DUE_DILIGENCE_HISTORY_LABEL: Record<string, string> = {
  ...Object.fromEntries(
    DUE_DILIGENCE_AREAS.flatMap((area) => {
      const name = DUE_DILIGENCE_AREA_LABEL[area].toLowerCase();
      return [
        [dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.result), `${name} result`],
        [dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.checkedOn), `${name} checked on`],
        [dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.notes), `${name} notes`],
      ];
    }),
  ),
  [DUE_DILIGENCE_NOTE.expiresOn]: 'exception expiry',
  [DUE_DILIGENCE_NOTE.exceptionStatus]: 'exception',
};
/** The due diligence history fields that hold a date. */
export const DUE_DILIGENCE_DATE_FIELDS = [DUE_DILIGENCE_NOTE.expiresOn, ...DUE_DILIGENCE_AREAS.map((area) => dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.checkedOn))];
/** The due diligence history fields that hold a choice, with its words. */
export const DUE_DILIGENCE_CHOICE_LABEL: Record<string, Record<string, string>> = {
  ...Object.fromEntries(DUE_DILIGENCE_AREAS.map((area) => [dueDiligenceAreaNote(area, DUE_DILIGENCE_AREA_FIELD.result), DUE_DILIGENCE_RESULT_LABEL])),
  [DUE_DILIGENCE_NOTE.exceptionStatus]: EXCEPTION_STATUS_LABEL,
};

/** "4 × 5 = 20", or unknown while either rating is missing. */
export function scoreText(likelihood: number | null, impact: number | null, score: number | null, unknown: string): string {
  return score === null ? unknown : `${likelihood} × ${impact} = ${score}`;
}

/** The tolerance in words: the approved score and where it was approved, or a gap. */
export function toleranceText(policy: RiskPolicy): string {
  return policy.tolerance === null ? 'None recorded yet' : `Residual score above ${policy.tolerance} escalates`;
}

/** An empty form for a new risk: every rating unknown until a person assesses it. */
export const EMPTY_RISK: RiskInput = {
  title: '',
  inherentLikelihood: null,
  inherentImpact: null,
  residualLikelihood: null,
  residualImpact: null,
  rationale: null,
  controls: null,
  treatment: null,
  ownerId: null,
  reviewOn: null,
};

/** The form's values for a risk as it is now. */
export function riskForm(risk: Risk): RiskInput {
  return {
    title: risk.title,
    inherentLikelihood: risk.inherentLikelihood,
    inherentImpact: risk.inherentImpact,
    residualLikelihood: risk.residualLikelihood,
    residualImpact: risk.residualImpact,
    rationale: risk.rationale,
    controls: risk.controls,
    treatment: risk.treatment,
    ownerId: risk.owner?.id ?? null,
    reviewOn: risk.reviewOn,
  };
}

/** Only the fields that changed since the form was opened: an owner who has left never blocks saving the rest. */
export function changedFields<T extends Record<string, unknown>>(values: T, before: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== before[key])) as Partial<T>;
}

/** A rating from the picker: null when cleared. */
export const ratingOf = (value: string | null) => (value === null ? null : Number(value));
