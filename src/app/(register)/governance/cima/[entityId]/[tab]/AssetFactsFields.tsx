'use client';

import {DateInput} from '@astryxdesign/core/DateInput';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import type {AssetLifecycle, DataClassification} from '@/lib/constants';
import type {AssetFactsInput, EntityAsset} from '@/lib/ui/api-client';
import {ASSET_LIFECYCLE_OPTIONS, DATA_CLASSIFICATION_OPTIONS} from '@/lib/ui/cima-assets';
import {isoDate} from '../../../../_components/iso-date';

/** [96] The CIMA facts of one asset, as a form holds them: null is a gap nobody has recorded yet. */
export const EMPTY_FACTS: AssetFactsInput = {
  businessFunction: null,
  lifecycle: null,
  dataClassification: null,
  rtoHours: null,
  rpoHours: null,
  lastReviewedOn: null,
  inventorySystem: null,
  inventoryRef: null,
  inventoryUrl: null,
};

export function factsOf(asset: EntityAsset): AssetFactsInput {
  const {businessFunction, lifecycle, dataClassification, rtoHours, rpoHours, lastReviewedOn, inventorySystem, inventoryRef, inventoryUrl} = asset;
  return {businessFunction, lifecycle, dataClassification, rtoHours, rpoHours, lastReviewedOn, inventorySystem, inventoryRef, inventoryUrl};
}

const textOrNull = (value: string) => (value.trim() === '' ? null : value);
const hoursOrNull = (value: number | null) => (value !== null && Number.isFinite(value) ? value : null);

/** The facts an entity records about an asset. Owner, criticality, environments and hosting are the register's, and are not here. */
export function AssetFactsFields({values, onChange}: {values: AssetFactsInput; onChange: (values: AssetFactsInput) => void}) {
  const set = <K extends keyof AssetFactsInput>(key: K) => (value: AssetFactsInput[K]) => onChange({...values, [key]: value});
  return (
    <>
      <TextInput label="Business function" description="What the business uses it for, such as fund accounting." value={values.businessFunction ?? ''} onChange={(value) => set('businessFunction')(textOrNull(value))} isOptional />
      <Selector label="Lifecycle" options={ASSET_LIFECYCLE_OPTIONS} value={values.lifecycle} onChange={(value) => set('lifecycle')(value as AssetLifecycle | null)} placeholder="Not recorded yet" hasClear isOptional />
      <Selector
        label="Data classification"
        options={DATA_CLASSIFICATION_OPTIONS}
        value={values.dataClassification}
        onChange={(value) => set('dataClassification')(value as DataClassification | null)}
        placeholder="Not recorded yet"
        hasClear
        isOptional
      />
      <NumberInput label="Recovery time objective (hours)" value={values.rtoHours ?? undefined} onChange={(value) => set('rtoHours')(hoursOrNull(value))} min={0} step={1} hasClear />
      <NumberInput label="Recovery point objective (hours)" value={values.rpoHours ?? undefined} onChange={(value) => set('rpoHours')(hoursOrNull(value))} min={0} step={1} hasClear />
      <DateInput label="Last reviewed" value={isoDate(values.lastReviewedOn ?? '')} onChange={(value) => set('lastReviewedOn')(value || null)} hasClear width="100%" />
      <TextInput label="Outside inventory" description="Another system that lists it, such as a CMDB." value={values.inventorySystem ?? ''} onChange={(value) => set('inventorySystem')(textOrNull(value))} isOptional />
      <TextInput label="Id in that inventory" value={values.inventoryRef ?? ''} onChange={(value) => set('inventoryRef')(textOrNull(value))} isOptional />
      <TextInput label="Link to it there" value={values.inventoryUrl ?? ''} onChange={(value) => set('inventoryUrl')(textOrNull(value))} isOptional />
    </>
  );
}
