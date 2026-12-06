import {
  AGREEMENT_GAP,
  CENTS_PER_UNIT,
  CLAUSE_GAP,
  CLAUSE_SOURCE,
  CLAUSE_STATUS,
  CLAUSE_STATUSES,
  CONTRACT_CLAUSE,
  CONTRACT_REMINDER_MAX_DAYS,
  CONTRACT_REMINDERS_MAX,
  OBLIGATION_STATUS,
  RENEWAL_TYPE,
  RENEWAL_TYPES,
  type AgreementGap,
  type ClauseGap,
  type ClauseSource,
  type ClauseStatus,
  type ContractClause,
  type ObligationStatus,
  type RenewalType,
} from '@/lib/constants';
import type {AgreementHistoryEvent, AgreementTerms, AgreementVersion} from './api-client';
import {UNKNOWN} from './cima-providers';
import {NOT_SET} from './copy';
import {formatDate} from './register-view';

/** [98] Words for the Contracts tab. They describe the records kept; they never judge the entity or a provider. */

export const RENEWAL_TYPE_LABEL: Record<RenewalType, string> = {
  [RENEWAL_TYPE.automatic]: 'Renews automatically',
  [RENEWAL_TYPE.byAgreement]: 'Renews only by agreement',
  [RENEWAL_TYPE.none]: 'Does not renew',
};
export const RENEWAL_TYPE_OPTIONS = RENEWAL_TYPES.map((value) => ({value, label: RENEWAL_TYPE_LABEL[value]}));

export const CONTRACT_CLAUSE_LABEL: Record<ContractClause, string> = {
  [CONTRACT_CLAUSE.serviceLevels]: 'Service levels',
  [CONTRACT_CLAUSE.security]: 'Security',
  [CONTRACT_CLAUSE.privacy]: 'Privacy',
  [CONTRACT_CLAUSE.auditAccess]: 'Audit and regulator access',
  [CONTRACT_CLAUSE.incidentNotification]: 'Incident notification',
  [CONTRACT_CLAUSE.subcontracting]: 'Subcontracting',
  [CONTRACT_CLAUSE.continuity]: 'Continuity',
  [CONTRACT_CLAUSE.backup]: 'Backup',
  [CONTRACT_CLAUSE.exitAndData]: 'Exit and data return or destruction',
};

export const CLAUSE_STATUS_LABEL: Record<ClauseStatus, string> = {
  [CLAUSE_STATUS.present]: 'In the contract',
  [CLAUSE_STATUS.missing]: 'Missing',
  [CLAUSE_STATUS.notApplicable]: 'Not applicable',
  [CLAUSE_STATUS.pending]: 'Not reviewed yet',
};
/** What a person records: pending is where a clause starts, not a choice. */
export const CLAUSE_STATUS_OPTIONS = CLAUSE_STATUSES.filter((status) => status !== CLAUSE_STATUS.pending).map((value) => ({value, label: CLAUSE_STATUS_LABEL[value]}));

export const CLAUSE_SOURCE_LABEL: Record<ClauseSource, string> = {
  [CLAUSE_SOURCE.person]: 'My own reading of the contract',
  [CLAUSE_SOURCE.ai]: 'Extracted by an AI (needs a person to approve it)',
};
export const CLAUSE_SOURCE_OPTIONS = [CLAUSE_SOURCE.person, CLAUSE_SOURCE.ai].map((value) => ({value, label: CLAUSE_SOURCE_LABEL[value]}));

export const CLAUSE_GAP_LABEL: Record<ClauseGap, string> = {
  [CLAUSE_GAP.missing]: 'Missing from the contract',
  [CLAUSE_GAP.pending]: 'Not reviewed yet',
  [CLAUSE_GAP.unverified]: 'Waiting for another person to approve',
};

type BadgeTone = 'success' | 'error' | 'neutral' | 'warning';

/** Colour means state: in the contract, missing, not applicable, not reviewed yet. */
const CLAUSE_STATUS_TONE: Record<ClauseStatus, BadgeTone> = {
  [CLAUSE_STATUS.present]: 'success',
  [CLAUSE_STATUS.missing]: 'error',
  [CLAUSE_STATUS.notApplicable]: 'neutral',
  [CLAUSE_STATUS.pending]: 'warning',
};

/** A clause's badge. One waiting for approval is a warning whatever its status says, never a pass. */
export function clauseBadge(clause: {status: ClauseStatus; source: ClauseSource | null; gap: ClauseGap | null}): {label: string; variant: BadgeTone} {
  if (clause.gap !== CLAUSE_GAP.unverified) {
    return {label: CLAUSE_STATUS_LABEL[clause.status], variant: CLAUSE_STATUS_TONE[clause.status]};
  }
  const waiting = clause.source === CLAUSE_SOURCE.ai ? 'AI reading, not approved' : 'not approved yet';
  return {label: `${CLAUSE_STATUS_LABEL[clause.status]} (${waiting})`, variant: 'warning'};
}

export const AGREEMENT_GAP_LABEL: Record<AgreementGap, string> = {
  [AGREEMENT_GAP.noArrangement]: 'Covers no arrangement',
  [AGREEMENT_GAP.endDateUnknown]: 'End date unknown',
  [AGREEMENT_GAP.renewalTypeUnknown]: 'Renewal type unknown',
  [AGREEMENT_GAP.noticePeriodUnknown]: 'Notice period unknown',
  [AGREEMENT_GAP.costUnknown]: 'Cost or currency unknown',
  [AGREEMENT_GAP.ownerMissing]: 'No accountable owner',
  [AGREEMENT_GAP.clausesOpen]: 'Clauses missing or not reviewed',
  [AGREEMENT_GAP.obligationOverdue]: 'An obligation is overdue',
  [AGREEMENT_GAP.obligationOwnerMissing]: 'An obligation has no owner',
  [AGREEMENT_GAP.noticeBeforeStart]: 'Notice deadline is before the start date: check the dates',
  [AGREEMENT_GAP.renewalDatePassed]: 'Renewal date passed: record the new term',
};

export const OBLIGATION_STATUS_LABEL: Record<ObligationStatus, string> = {
  [OBLIGATION_STATUS.open]: 'Open',
  [OBLIGATION_STATUS.met]: 'Met',
};

/** "48,500.00 KYD" a year, or unknown when either the amount or the currency is. */
export function annualCost(cents: number | null, currency: string | null): string {
  if (cents === null || currency === null) {
    return UNKNOWN;
  }
  return `${(cents / CENTS_PER_UNIT).toLocaleString('en', {minimumFractionDigits: 2, maximumFractionDigits: 2})} ${currency} a year`;
}

/** "60 days", or unknown. */
export const noticePeriodText = (days: number | null) => (days === null ? UNKNOWN : `${days} ${days === 1 ? 'day' : 'days'}`);

/** A date, or unknown: an unknown date is a gap, never "none". */
export const dateOrUnknown = (iso: string | null) => (iso ? formatDate(iso) : UNKNOWN);

/** "3 Aug 2027 (90 days before)", one per reminder. */
export const reminderText = (reminder: {offsetDays: number; dueOn: string}) => `${formatDate(reminder.dueOn)} (${reminder.offsetDays} days before)`;

/** The reminder offsets as a person types them ("90, 60, 30"), or null when one is not a whole number of days in range. */
export function parseOffsets(text: string): number[] | null {
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
  const days = parts.map(Number);
  if (days.length === 0 || days.length > CONTRACT_REMINDERS_MAX || days.some((value) => !Number.isInteger(value) || value < 1 || value > CONTRACT_REMINDER_MAX_DAYS)) {
    return null;
  }
  return days;
}

/** A form's version of the terms: the annual cost in currency units as typed, not cents. */
export type TermsForm = Omit<AgreementTerms, 'annualCostCents'> & {annualCost: number | null};

export const EMPTY_TERMS: TermsForm = {reference: null, startsOn: null, endsOn: null, renewalType: null, noticePeriodDays: null, currency: null, annualCost: null};

export function termsForm(version: AgreementVersion): TermsForm {
  const {reference, startsOn, endsOn, renewalType, noticePeriodDays, currency, annualCostCents} = version;
  return {reference, startsOn, endsOn, renewalType, noticePeriodDays, currency, annualCost: annualCostCents === null ? null : annualCostCents / CENTS_PER_UNIT};
}

/** The terms a form sends. With `before` (the version as the form opened), only the terms that changed. */
export function termsInput(form: TermsForm, before?: TermsForm): Partial<AgreementTerms> {
  const all: AgreementTerms = {
    reference: form.reference || null,
    startsOn: form.startsOn,
    endsOn: form.endsOn,
    renewalType: form.renewalType,
    noticePeriodDays: form.noticePeriodDays,
    currency: form.currency ? form.currency.toUpperCase() : null,
    annualCostCents: form.annualCost === null ? null : Math.round(form.annualCost * CENTS_PER_UNIT),
  };
  if (!before) {
    return all;
  }
  const was = termsInput(before) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(all).filter(([key, value]) => value !== was[key]));
}

/** The field names an agreement's history uses (the API's), in words. */
const HISTORY_FIELD_LABEL: Record<string, string> = {
  title: 'title',
  ownerId: 'accountable owner',
  arrangementIds: 'arrangements covered',
  reference: 'reference',
  startsOn: 'start date',
  endsOn: 'end date',
  renewalType: 'renewal',
  noticePeriodDays: 'notice period',
  currency: 'currency',
  annualCostCents: 'annual cost',
  status: 'status',
  source: 'read by',
  pageReference: 'page reference',
  evidence: 'evidence',
  description: 'description',
  dueOn: 'due date',
};
const DATE_FIELDS = new Set(['startsOn', 'endsOn', 'dueOn']);
const CHOICE_LABEL: Record<string, Record<string, string>> = {
  renewalType: RENEWAL_TYPE_LABEL,
  status: CLAUSE_STATUS_LABEL,
  source: {[CLAUSE_SOURCE.person]: 'a person', [CLAUSE_SOURCE.ai]: 'an AI'},
};

/** A value as the history kept it, in words: a person by name (from `nameOf`), a date, a choice, an amount. */
function historyValue(field: string, value: string | null, nameOf: Map<string, string>): string {
  if (field === 'arrangementIds') return value === null ? 'none' : `${value.split(' ').length} ${value.includes(' ') ? 'arrangements' : 'arrangement'}`;
  if (value === null) return UNKNOWN;
  if (field === 'ownerId') return nameOf.get(value) ?? 'a person';
  if (field === 'noticePeriodDays') return noticePeriodText(Number(value));
  if (field === 'annualCostCents') return (Number(value) / CENTS_PER_UNIT).toLocaleString('en', {minimumFractionDigits: 2});
  if (DATE_FIELDS.has(field)) return formatDate(value);
  return CHOICE_LABEL[field]?.[value] ?? value;
}

/** What a history event changed: "end date: 31 Dec 2027 → 31 Dec 2029", the free text changed by name, or nothing to add. */
export function contractHistoryChange(event: AgreementHistoryEvent, nameOf: Map<string, string>): string | null {
  if (!event.note) return null;
  const fields = event.note.split(', ');
  const named = fields.map((field) => HISTORY_FIELD_LABEL[field] ?? field).join(', ');
  if (fields.length > 1 || (event.fromValue === null && event.toValue === null)) return named;
  return `${named}: ${historyValue(fields[0], event.fromValue, nameOf)} → ${historyValue(fields[0], event.toValue, nameOf)}`;
}

/** A clause's page and evidence on one line, or the gap mark. */
export const clauseDetail = (clause: {pageReference: string | null; evidence: string | null}) => [clause.pageReference, clause.evidence].filter(Boolean).join(' · ') || NOT_SET;
