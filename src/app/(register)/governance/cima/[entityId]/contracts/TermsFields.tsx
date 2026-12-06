'use client';

import {DateInput} from '@astryxdesign/core/DateInput';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {CONTRACT_NOTICE_PERIOD_MAX_DAYS, type RenewalType} from '@/lib/constants';
import {UNKNOWN} from '@/lib/ui/cima-providers';
import {RENEWAL_TYPE_OPTIONS, type TermsForm} from '@/lib/ui/cima-contracts';
import {isoDate} from '../../../../_components/iso-date';

/** A number field's value, or null when it was cleared. */
const numberOrNull = (value: number | null) => (value !== null && Number.isFinite(value) ? value : null);

/**
 * [98] An agreement version's terms. Each one left empty stays unknown and shows as a gap; the notice deadline is the
 * end date less the notice period.
 */
export function TermsFields({values, onChange}: {values: TermsForm; onChange: (values: TermsForm) => void}) {
  const set = <K extends keyof TermsForm>(key: K) => (value: TermsForm[K]) => onChange({...values, [key]: value});
  return (
    <>
      <TextInput label="Reference" description="The contract's number or name, as the provider uses it." value={values.reference ?? ''} onChange={(value) => set('reference')(value || null)} isOptional />
      <DateInput label="Starts" value={isoDate(values.startsOn ?? '')} onChange={(value) => set('startsOn')(value ?? null)} hasClear isOptional />
      <DateInput label="Ends or renews" description="The expiry date the notice deadline counts back from." value={isoDate(values.endsOn ?? '')} onChange={(value) => set('endsOn')(value ?? null)} hasClear isOptional />
      <Selector label="Renewal" options={RENEWAL_TYPE_OPTIONS} value={values.renewalType} onChange={(value) => set('renewalType')((value as RenewalType | null) ?? null)} placeholder={UNKNOWN} hasClear isOptional />
      <NumberInput
        label="Notice period (days)"
        description="How long before the end date notice must be given."
        value={values.noticePeriodDays}
        onChange={(days) => set('noticePeriodDays')(numberOrNull(days))}
        min={0}
        max={CONTRACT_NOTICE_PERIOD_MAX_DAYS}
        step={1}
        hasClear
        isOptional
      />
      <TextInput label="Currency" description="Its ISO code, such as KYD or USD." value={values.currency ?? ''} onChange={(value) => set('currency')(value.trim() || null)} isOptional />
      <NumberInput label="Annual cost" value={values.annualCost} onChange={(cost) => set('annualCost')(numberOrNull(cost))} min={0} step={0.01} hasClear isOptional />
    </>
  );
}
