import {
  ARRANGEMENT_CRITICALITIES,
  ARRANGEMENT_CRITICALITY,
  ARRANGEMENT_GAP,
  ARRANGEMENT_OPEN_STATUSES,
  ARRANGEMENT_STATUS,
  DUE_DILIGENCE_STATUS,
  DUE_DILIGENCE_STATUSES,
  ISO_COUNTRY_CODES,
  MATERIALITIES,
  MATERIALITY,
  PROVIDER_SUGGESTION_SOURCE,
  type ArrangementCriticality,
  type ArrangementGap,
  type ArrangementStatus,
  type DueDiligenceStatus,
  type Materiality,
  type ProviderSuggestionSource,
} from '@/lib/constants';
import type {Arrangement, ArrangementInput, CimaProvider, ProviderHistoryEvent, ProviderSuggestion} from './api-client';
import {formatDate} from './register-view';

/** [97] Words for the Providers tab. They describe the records kept; they never judge the entity or a provider. */

/** Unknown is said as such: never read as "not material". */
export const UNKNOWN = 'Unknown';

export const MATERIALITY_LABEL: Record<Materiality, string> = {
  [MATERIALITY.material]: 'Material',
  [MATERIALITY.notMaterial]: 'Not material',
};

export const ARRANGEMENT_CRITICALITY_LABEL: Record<ArrangementCriticality, string> = {
  [ARRANGEMENT_CRITICALITY.critical]: 'Critical',
  [ARRANGEMENT_CRITICALITY.high]: 'High',
  [ARRANGEMENT_CRITICALITY.medium]: 'Medium',
  [ARRANGEMENT_CRITICALITY.low]: 'Low',
};

export const ARRANGEMENT_STATUS_LABEL: Record<ArrangementStatus, string> = {
  [ARRANGEMENT_STATUS.proposed]: 'Proposed',
  [ARRANGEMENT_STATUS.active]: 'Active',
  [ARRANGEMENT_STATUS.terminated]: 'Terminated',
};

export const DUE_DILIGENCE_LABEL: Record<DueDiligenceStatus, string> = {
  [DUE_DILIGENCE_STATUS.notStarted]: 'Not started',
  [DUE_DILIGENCE_STATUS.inProgress]: 'In progress',
  [DUE_DILIGENCE_STATUS.complete]: 'Complete',
};

export const ARRANGEMENT_GAP_LABEL: Record<ArrangementGap, string> = {
  [ARRANGEMENT_GAP.materialityUnknown]: 'Materiality not decided',
  [ARRANGEMENT_GAP.rationaleMissing]: 'No rationale for the materiality decision',
  [ARRANGEMENT_GAP.contractMissing]: 'No contract',
  [ARRANGEMENT_GAP.dueDiligenceMissing]: 'Due diligence not complete',
  [ARRANGEMENT_GAP.exitEvidenceMissing]: 'No exit evidence',
  [ARRANGEMENT_GAP.dataReturnEvidenceMissing]: 'No data-return evidence',
  [ARRANGEMENT_GAP.ownerMissing]: 'No accountable owner',
  [ARRANGEMENT_GAP.criticalityUnknown]: 'Criticality not decided',
  [ARRANGEMENT_GAP.serviceCountriesUnknown]: 'Service countries unknown',
  [ARRANGEMENT_GAP.dataLocationsUnknown]: 'Data locations unknown',
  [ARRANGEMENT_GAP.exitPlanMissing]: 'No exit plan',
};

export const SUGGESTION_SOURCE_LABEL: Record<ProviderSuggestionSource, string> = {
  [PROVIDER_SUGGESTION_SOURCE.vendor]: 'Supplier',
  [PROVIDER_SUGGESTION_SOURCE.hosting]: 'Hosting',
};

export const MATERIALITY_OPTIONS = MATERIALITIES.map((value) => ({value, label: MATERIALITY_LABEL[value]}));
export const ARRANGEMENT_CRITICALITY_OPTIONS = ARRANGEMENT_CRITICALITIES.map((value) => ({value, label: ARRANGEMENT_CRITICALITY_LABEL[value]}));
export const ARRANGEMENT_STATUS_OPTIONS = ARRANGEMENT_OPEN_STATUSES.map((value) => ({value, label: ARRANGEMENT_STATUS_LABEL[value]}));
export const DUE_DILIGENCE_OPTIONS = DUE_DILIGENCE_STATUSES.map((value) => ({value, label: DUE_DILIGENCE_LABEL[value]}));

/** Cyber exposure as a choice: yes, no, or cleared for unknown. */
const EXPOSURE_CHOICE = {yes: 'yes', no: 'no'} as const;
export const CYBER_EXPOSURE_OPTIONS = [
  {value: EXPOSURE_CHOICE.yes, label: 'Yes'},
  {value: EXPOSURE_CHOICE.no, label: 'No'},
];
export const exposureChoice = (value: boolean | null) => (value === null ? null : value ? EXPOSURE_CHOICE.yes : EXPOSURE_CHOICE.no);
export const exposureFromChoice = (choice: string | null) => (choice === null ? null : choice === EXPOSURE_CHOICE.yes);

const REGION_NAMES = new Intl.DisplayNames(['en'], {type: 'region'});
export const UNKNOWN_LOCATION = 'Unknown location';

/** A country's English name from its ISO code, or the code itself when it has none; no code is an unknown location. */
export function countryName(code: string | null): string {
  return code === null ? UNKNOWN_LOCATION : (REGION_NAMES.of(code) ?? code);
}

/** The countries the server accepts (ISO 3166-1 alpha-2), by name, for the country pickers. */
export const COUNTRY_OPTIONS = ISO_COUNTRY_CODES.map((value) => ({value, label: `${countryName(value)} (${value})`}))
  .sort((a, b) => a.label.localeCompare(b.label));

/** "Ireland, United States", or the gap mark when none is recorded. */
export const countryList = (codes: string[], none: string) => (codes.length ? codes.map(countryName).join(', ') : none);

/** "2 gaps", or that nothing is missing. */
export function gapCountText(count: number): string {
  return count === 0 ? 'Nothing missing' : `${count} ${count === 1 ? 'gap' : 'gaps'}`;
}

/** An empty form for a new arrangement: every decision unknown until a person records it. */
export const EMPTY_ARRANGEMENT: ArrangementInput = {
  service: '',
  isNonIt: false,
  hasCyberExposure: null,
  materiality: null,
  materialityRationale: null,
  criticality: null,
  ownerId: null,
  serviceCountries: [],
  dataLocations: [],
  subcontractors: null,
  startOn: null,
  endOn: null,
  dueDiligenceStatus: null,
  dueDiligenceOn: null,
  nextReviewOn: null,
  exitPlan: null,
  recoveryCommitments: null,
  contractUrl: null,
  exitEvidence: null,
  dataReturnEvidence: null,
  status: ARRANGEMENT_STATUS.active,
};

/** The form's values for an arrangement as it is now. A terminated one sends no status: it stays terminated. */
export function arrangementForm(arrangement: Arrangement): ArrangementInput {
  const {owner, status, ...fields} = arrangement;
  return {
    ...EMPTY_ARRANGEMENT,
    service: fields.service,
    isNonIt: fields.isNonIt,
    hasCyberExposure: fields.hasCyberExposure,
    materiality: fields.materiality,
    materialityRationale: fields.materialityRationale,
    criticality: fields.criticality,
    ownerId: owner?.id ?? null,
    serviceCountries: fields.serviceCountries,
    dataLocations: fields.dataLocations,
    subcontractors: fields.subcontractors,
    startOn: fields.startOn,
    endOn: fields.endOn,
    dueDiligenceStatus: fields.dueDiligenceStatus,
    dueDiligenceOn: fields.dueDiligenceOn,
    nextReviewOn: fields.nextReviewOn,
    exitPlan: fields.exitPlan,
    recoveryCommitments: fields.recoveryCommitments,
    contractUrl: fields.contractUrl,
    exitEvidence: fields.exitEvidence,
    dataReturnEvidence: fields.dataReturnEvidence,
    status: status === ARRANGEMENT_STATUS.terminated ? undefined : status,
  };
}

/** The field names a provider's history uses (the API's), in words. */
const HISTORY_FIELD_LABEL: Record<string, string> = {
  legalName: 'legal name',
  services: 'services',
  isAffiliate: 'affiliate',
  service: 'service',
  isNonIt: 'non-IT outsourcing',
  hasCyberExposure: 'cyber exposure',
  materiality: 'materiality',
  materialityRationale: 'materiality rationale',
  criticality: 'criticality',
  ownerId: 'accountable owner',
  serviceCountries: 'service countries',
  dataLocations: 'data locations',
  subcontractors: 'subcontractors',
  startOn: 'start date',
  endOn: 'end date',
  status: 'status',
  dueDiligenceStatus: 'due diligence',
  dueDiligenceOn: 'due diligence date',
  nextReviewOn: 'next review date',
  exitPlan: 'exit plan',
  recoveryCommitments: 'recovery commitments',
  contractUrl: 'contract link',
  exitEvidence: 'exit evidence',
  dataReturnEvidence: 'data-return evidence',
};
const DATE_FIELDS = new Set(['startOn', 'endOn', 'dueDiligenceOn', 'nextReviewOn']);
const COUNTRY_FIELDS = new Set(['serviceCountries', 'dataLocations']);
const BOOLEAN_TRUE = String(true);
const CHOICE_LABEL: Record<string, Record<string, string>> = {
  materiality: MATERIALITY_LABEL,
  criticality: ARRANGEMENT_CRITICALITY_LABEL,
  status: ARRANGEMENT_STATUS_LABEL,
  dueDiligenceStatus: DUE_DILIGENCE_LABEL,
};

/** A value as the history kept it, in words: a person by name (from `nameOf`), a country by name, a date, yes or no. */
function historyValue(field: string, value: string | null, nameOf: Map<string, string>): string {
  if (value === null) return UNKNOWN;
  if (field === 'ownerId') return nameOf.get(value) ?? 'a person';
  if (COUNTRY_FIELDS.has(field)) return countryList(value.split(' '), UNKNOWN);
  if (DATE_FIELDS.has(field)) return formatDate(value);
  if (field in CHOICE_LABEL) return CHOICE_LABEL[field][value] ?? value;
  if (value === BOOLEAN_TRUE || value === String(false)) return value === BOOLEAN_TRUE ? 'Yes' : 'No';
  return value;
}

/** What a history event changed: "materiality: Material → Not material", or the notes changed by name, or nothing to add. */
export function historyChange(event: ProviderHistoryEvent, nameOf: Map<string, string>): string | null {
  if (!event.note) return null;
  const fields = event.note.split(', ');
  const named = fields.map((field) => HISTORY_FIELD_LABEL[field] ?? field).join(', ');
  if (fields.length > 1 || (event.fromValue === null && event.toValue === null)) return named;
  return `${named}: ${historyValue(fields[0], event.fromValue, nameOf)} → ${historyValue(fields[0], event.toValue, nameOf)}`;
}

/** The "Link to" choice for a new provider rather than one already recorded. */
export const NEW_PROVIDER = 'new';

/** Where a suggestion can be linked: the provider its name matches first, then every other provider, then a new one. */
export function linkTargetOptions(suggestion: ProviderSuggestion, providers: CimaProvider[]): {value: string; label: string}[] {
  const matched = providers.filter((provider) => provider.id === suggestion.providerId);
  const others = providers.filter((provider) => provider.id !== suggestion.providerId);
  return [
    ...[...matched, ...others].map((provider) => ({value: provider.id, label: provider.legalName})),
    {value: NEW_PROVIDER, label: `A new provider named ${suggestion.name}`},
  ];
}
