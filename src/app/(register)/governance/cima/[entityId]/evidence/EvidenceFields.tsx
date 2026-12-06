'use client';

import {DateInput} from '@astryxdesign/core/DateInput';
import {FileInput} from '@astryxdesign/core/FileInput';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {EVIDENCE_FILE_MAX_BYTES, EVIDENCE_KIND, type DataClassification, type EvidenceKind} from '@/lib/constants';
import type {Evidence, EvidenceInput, EvidenceVersionInput, PersonRef} from '@/lib/ui/api-client';
import {DATA_CLASSIFICATION_OPTIONS} from '@/lib/ui/cima-assets';
import {EVIDENCE_FILE_ACCEPT, EVIDENCE_FILE_DESCRIPTION} from '@/lib/ui/cima-evidence';
import {isoDate} from '../../../../_components/iso-date';

/** [95] The fields of an evidence record and of one version, and what each form sends. */

export type LinkOption = {id: string; label: string};
/** A control to link, by id, with the reference evidence keeps for it. */
export type ControlOption = LinkOption & {controlRef: string};

export type DetailsForm = {title: string; source: string; scope: string; ownerUserId: string | null; classification: DataClassification | null; controlIds: string[]; assetIds: string[]};
export type VersionForm = {kind: EvidenceKind; url: string; file: File | null; collectedOn: string; expiresOn: string};

export const emptyDetails = (): DetailsForm => ({title: '', source: '', scope: '', ownerUserId: null, classification: null, controlIds: [], assetIds: []});
export const emptyVersion = (today: string): VersionForm => ({kind: EVIDENCE_KIND.link, url: '', file: null, collectedOn: today, expiresOn: ''});

/** The form of a record as it is: its controls by id (of those that can still be linked) and its assets. */
export function detailsOf(evidence: Evidence, controls: ControlOption[]): DetailsForm {
  return {
    title: evidence.title,
    source: evidence.source ?? '',
    scope: evidence.scope ?? '',
    ownerUserId: evidence.owner?.id ?? null,
    classification: evidence.classification,
    controlIds: controls.filter((control) => evidence.controlRefs.includes(control.controlRef)).map((control) => control.id),
    assetIds: evidence.assets.map((asset) => asset.id),
  };
}

const textOrNull = (value: string) => (value.trim() === '' ? null : value.trim());
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((value) => b.includes(value));

/** Every field of a new record. */
export function detailsInput(values: DetailsForm): EvidenceInput {
  return {
    title: values.title.trim(),
    source: textOrNull(values.source),
    scope: textOrNull(values.scope),
    ownerUserId: values.ownerUserId,
    classification: values.classification,
    controlIds: values.controlIds,
    assetIds: values.assetIds,
  };
}

/** Only what changed: saving one field must not rewrite (or record a change to) the others. */
export function changedDetails(values: DetailsForm, before: DetailsForm): EvidenceInput {
  const all = detailsInput(values);
  const was = detailsInput(before);
  return {
    ...(all.title !== was.title ? {title: all.title} : {}),
    ...(all.source !== was.source ? {source: all.source} : {}),
    ...(all.scope !== was.scope ? {scope: all.scope} : {}),
    ...(all.ownerUserId !== was.ownerUserId ? {ownerUserId: all.ownerUserId} : {}),
    ...(all.classification !== was.classification ? {classification: all.classification} : {}),
    ...(!sameSet(values.controlIds, before.controlIds) ? {controlIds: values.controlIds} : {}),
    ...(!sameSet(values.assetIds, before.assetIds) ? {assetIds: values.assetIds} : {}),
  };
}

/** The file's bytes as base64 text, the way the API takes an upload. */
async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const CHUNK = 0x8000;
  let binary = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(binary);
}

/** A version to send, or null while it lacks its link, file or dates. */
export async function versionInput(values: VersionForm): Promise<EvidenceVersionInput | null> {
  const dates = {collectedOn: values.collectedOn, expiresOn: values.expiresOn};
  if (values.kind === EVIDENCE_KIND.file) {
    return values.file ? {...dates, file: {name: values.file.name, contentBase64: await base64Of(values.file)}} : null;
  }
  return values.url.trim() ? {...dates, url: values.url.trim()} : null;
}

export const isVersionReady = (values: VersionForm) => values.collectedOn !== '' && values.expiresOn !== '' && (values.kind === EVIDENCE_KIND.file ? values.file !== null : values.url.trim() !== '');

type DetailsProps = {values: DetailsForm; onChange: (values: DetailsForm) => void; owners: PersonRef[]; controls: ControlOption[]; assets: LinkOption[]};

export function DetailsFields({values, onChange, owners, controls, assets}: DetailsProps) {
  const set =
    <K extends keyof DetailsForm>(key: K) =>
    (value: DetailsForm[K]) =>
      onChange({...values, [key]: value});
  return (
    <>
      <TextInput label="Title" value={values.title} onChange={set('title')} isRequired />
      <TextInput label="Source" description="Where it comes from, such as a tool's report or an outside auditor." value={values.source} onChange={set('source')} isOptional />
      <TextInput label="Scope" description="What it covers: systems, sites or a period." value={values.scope} onChange={set('scope')} isOptional />
      <Selector label="Owner" options={owners.map((person) => ({value: person.id, label: person.name}))} value={values.ownerUserId} onChange={set('ownerUserId')} placeholder="Nobody yet" hasClear isOptional />
      <Selector label="Classification" options={DATA_CLASSIFICATION_OPTIONS} value={values.classification} onChange={(value) => set('classification')(value as DataClassification | null)} placeholder="Not set" hasClear isOptional />
      <MultiSelector
        label="Controls it is evidence for"
        options={controls.map((control) => ({value: control.id, label: control.label}))}
        value={values.controlIds}
        onChange={set('controlIds')}
        triggerDisplay="count"
        placeholder="None yet"
        emptyText="Publish a control pack on the Controls tab first"
        hasSearch
      />
      <MultiSelector label="Assets it covers" options={assets.map((asset) => ({value: asset.id, label: asset.label}))} value={values.assetIds} onChange={set('assetIds')} triggerDisplay="labels" placeholder="None" emptyText="Link applications on the Assets tab first" hasSearch />
    </>
  );
}

type VersionProps = {values: VersionForm; onChange: (values: VersionForm) => void; timeZone: string};

export function VersionFields({values, onChange, timeZone}: VersionProps) {
  const set =
    <K extends keyof VersionForm>(key: K) =>
    (value: VersionForm[K]) =>
      onChange({...values, [key]: value});
  return (
    <>
      <RadioList label="The evidence is" value={values.kind} onChange={(value) => set('kind')(value as EvidenceKind)}>
        <RadioListItem value={EVIDENCE_KIND.link} label="A link" description="To evidence kept in another system. Nothing is stored here." />
        <RadioListItem value={EVIDENCE_KIND.file} label="A file" description="Stored here, never opened in the browser: it is only downloaded." />
      </RadioList>
      {values.kind === EVIDENCE_KIND.file ? (
        <FileInput
          label="File"
          description={EVIDENCE_FILE_DESCRIPTION}
          accept={EVIDENCE_FILE_ACCEPT}
          maxSize={EVIDENCE_FILE_MAX_BYTES}
          value={values.file}
          onChange={(picked) => set('file')(Array.isArray(picked) ? (picked[0] ?? null) : picked)}
          mode="dropzone"
          isRequired
        />
      ) : (
        <TextInput label="Link" description="Its full address, starting https://." value={values.url} onChange={set('url')} isRequired />
      )}
      <DateInput label="Collected on" description={timeZone} value={isoDate(values.collectedOn)} onChange={(value) => set('collectedOn')(value ?? '')} isRequired />
      <DateInput label="Expires on" description="After this day it no longer counts, and its control reopens." value={isoDate(values.expiresOn)} onChange={(value) => set('expiresOn')(value ?? '')} isRequired />
    </>
  );
}
