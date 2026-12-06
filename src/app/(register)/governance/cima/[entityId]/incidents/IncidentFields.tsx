'use client';

import {DateInput} from '@astryxdesign/core/DateInput';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TimeInput, type ISOTimeString} from '@astryxdesign/core/TimeInput';
import {CIMA_INCIDENT_AFFECTED_KIND, CIMA_INCIDENT_MATERIALITY, CIMA_INCIDENT_SEVERITY, type IncidentMateriality, type IncidentSeverity} from '@/lib/constants';
import type {CimaIncident, CimaIncidentInput, PersonRef} from '@/lib/ui/api-client';
import {MATERIALITY_OPTIONS, SEVERITY_OPTIONS} from '@/lib/ui/cima-incidents';
import {isoDate} from '../../../../_components/iso-date';

/**
 * [100] The incident form: what recording or changing an incident asks. Affected items are one name per line; an asset
 * linked to an application in the register keeps that link while its line is kept (`assetApps`: name → application id).
 */
export type IncidentForm = {
  title: string;
  date: string;
  time: string;
  severity: IncidentSeverity;
  materiality: IncidentMateriality;
  impact: string;
  ownerPersonId: string | null;
  assets: string;
  providers: string;
  assetApps: Record<string, string>;
  response: string;
  recovery: string;
  findings: string;
};

export const emptyIncidentForm = (): IncidentForm => ({
  title: '',
  date: '',
  time: '',
  severity: CIMA_INCIDENT_SEVERITY.unknown,
  materiality: CIMA_INCIDENT_MATERIALITY.unknown,
  impact: '',
  ownerPersonId: null,
  assets: '',
  providers: '',
  assetApps: {},
  response: '',
  recovery: '',
  findings: '',
});

const namesOf = (incident: CimaIncident, kind: string) =>
  incident.affected
    .filter((item) => item.kind === kind)
    .map((item) => item.name)
    .join('\n');

export const incidentForm = (incident: CimaIncident): IncidentForm => ({
  ...emptyIncidentForm(),
  title: incident.title,
  severity: incident.severity,
  materiality: incident.materiality,
  impact: incident.impact ?? '',
  ownerPersonId: incident.owner?.id ?? null,
  assets: namesOf(incident, CIMA_INCIDENT_AFFECTED_KIND.asset),
  providers: namesOf(incident, CIMA_INCIDENT_AFFECTED_KIND.provider),
  assetApps: Object.fromEntries(incident.affected.filter((item) => item.kind === CIMA_INCIDENT_AFFECTED_KIND.asset && item.appId).map((item) => [item.name, item.appId as string])),
  response: incident.response ?? '',
  recovery: incident.recovery ?? '',
  findings: incident.findings ?? '',
});

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function inputOf(form: IncidentForm, isNew: boolean): CimaIncidentInput {
  return {
    title: form.title,
    ...(isNew ? {discoveredAt: localDateTime(form.date, form.time)} : {}),
    severity: form.severity,
    materiality: form.materiality,
    impact: form.impact || null,
    ownerPersonId: form.ownerPersonId,
    affected: [
      ...lines(form.assets).map((name) => (form.assetApps[name] ? {kind: CIMA_INCIDENT_AFFECTED_KIND.asset, appId: form.assetApps[name]} : {kind: CIMA_INCIDENT_AFFECTED_KIND.asset, name})),
      ...lines(form.providers).map((name) => ({kind: CIMA_INCIDENT_AFFECTED_KIND.provider, name})),
    ],
    ...(isNew ? {} : {response: form.response || null, recovery: form.recovery || null, findings: form.findings || null}),
  };
}

/**
 * What the form sends, or null while the title (and for a new incident, the discovery date and time) is missing.
 * Given the form as it was opened (`before`), only the fields that changed are sent.
 */
export function incidentFormToInput(form: IncidentForm, isNew = true, before?: IncidentForm): CimaIncidentInput | null {
  if (!form.title.trim() || (isNew && (!form.date || !form.time))) {
    return null;
  }
  const input = inputOf(form, isNew);
  if (!before) {
    return input;
  }
  const was = inputOf(before, isNew) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(input).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(was[key]))) as CimaIncidentInput;
}

/** A date and a time on the entity's clock, as the API takes them (`YYYY-MM-DDTHH:mm`). */
export function DateTimeFields({label, date, time, timeZone, onChange}: {label: string; date: string; time: string; timeZone: string; onChange: (date: string, time: string) => void}) {
  return (
    <HStack gap={3} wrap="wrap">
      <DateInput label={label} description={timeZone} value={isoDate(date)} onChange={(value) => onChange(value ?? '', time)} isRequired />
      <TimeInput label="At" description="24-hour clock" hourFormat="24h" value={time ? (time as ISOTimeString) : undefined} onChange={(value) => onChange(date, value ?? '')} isRequired />
    </HStack>
  );
}

/** `YYYY-MM-DDTHH:mm` from the two fields. */
export const localDateTime = (date: string, time: string) => `${date}T${time.slice(0, 5)}`;

type Props = {values: IncidentForm; onChange: (values: IncidentForm) => void; people: PersonRef[]; timeZone: string; isNew?: boolean};

export function IncidentFields({values, onChange, people, timeZone, isNew = false}: Props) {
  const set = (change: Partial<IncidentForm>) => onChange({...values, ...change});
  return (
    <>
      <TextInput label="Title" value={values.title} onChange={(title) => set({title})} description="Say what happened, without naming the people affected." isRequired />
      {isNew && (
        <DateTimeFields label="Discovered on" date={values.date} time={values.time} timeZone={timeZone} onChange={(date, time) => set({date, time})} />
      )}
      <Selector label="Severity" description="By your incident management framework. Unknown asks for an urgent review." options={SEVERITY_OPTIONS} value={values.severity} onChange={(severity) => set({severity: (severity as IncidentSeverity | null) ?? CIMA_INCIDENT_SEVERITY.unknown})} isRequired />
      <Selector
        label="Materiality"
        description="Material or potentially material must be notified to CIMA immediately."
        options={MATERIALITY_OPTIONS}
        value={values.materiality}
        onChange={(materiality) => set({materiality: (materiality as IncidentMateriality | null) ?? CIMA_INCIDENT_MATERIALITY.unknown})}
        isRequired
      />
      <TextArea label="Impact" value={values.impact} onChange={(impact) => set({impact})} isOptional />
      <Selector label="Owner" options={people.map((person) => ({value: person.id, label: person.name}))} value={values.ownerPersonId} onChange={(ownerPersonId) => set({ownerPersonId})} placeholder="Choose a person" hasClear hasSearch isOptional />
      <TextArea label="Affected assets" description="One per line" value={values.assets} onChange={(assets) => set({assets})} isOptional />
      <TextArea label="Affected providers" description="One per line" value={values.providers} onChange={(providers) => set({providers})} isOptional />
      {!isNew && (
        <>
          <TextArea label="Response" value={values.response} onChange={(response) => set({response})} isOptional />
          <TextArea label="Recovery" value={values.recovery} onChange={(recovery) => set({recovery})} isOptional />
          <TextArea label="Post-incident findings" value={values.findings} onChange={(findings) => set({findings})} isOptional />
        </>
      )}
    </>
  );
}
