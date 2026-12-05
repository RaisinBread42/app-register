'use client';

import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {DEFAULT_ENTITY_TIME_ZONE, type EntityRiskProfile, type LicenceType, type RegulatedStatus} from '@/lib/constants';
import {timeZones} from '@/lib/contract-dates';
import type {LegalEntity, LegalEntityInput, PersonRef} from '@/lib/ui/api-client';
import {LICENCE_TYPE_OPTIONS, REGULATED_STATUS_OPTIONS, RISK_PROFILE_OPTIONS} from '@/lib/ui/cima';

const TIME_ZONE_OPTIONS = [DEFAULT_ENTITY_TIME_ZONE, ...timeZones().filter((zone) => zone !== DEFAULT_ENTITY_TIME_ZONE)];

/** The form's values: the licence type is chosen by the person, never picked for them. */
export type ProfileForm = Omit<LegalEntityInput, 'licenceType'> & {licenceType: LicenceType | null};

export const EMPTY_PROFILE: ProfileForm = {
  legalName: '',
  licenceType: null,
  regulatedStatus: null,
  timeZone: DEFAULT_ENTITY_TIME_ZONE,
  riskProfile: null,
  governingBody: null,
  reportingContactIds: [],
  complianceOwnerUserId: null,
};

/** What the API is sent, once the form has a legal name and a licence type; null until then (Save stays off). */
export function profileToInput({licenceType, ...rest}: ProfileForm): LegalEntityInput | null {
  return licenceType && rest.legalName.trim() ? {...rest, licenceType} : null;
}

/** The form's values for an entity's profile, from the entity as it is now. */
export function profileForm(entity: LegalEntity): ProfileForm {
  return {
    legalName: entity.legalName,
    licenceType: entity.licenceType,
    regulatedStatus: entity.regulatedStatus,
    timeZone: entity.timeZone,
    riskProfile: entity.riskProfile,
    governingBody: entity.governingBody,
    reportingContactIds: entity.reportingContacts.map((person) => person.id),
  };
}

/**
 * [93] A legal entity's profile fields, for adding one and for changing it. A detail left empty stays a gap: nothing is
 * filled in for the entity because of where it is.
 */
export function EntityProfileFields({values, onChange, people}: {values: ProfileForm; onChange: (values: ProfileForm) => void; people: PersonRef[]}) {
  const set = <K extends keyof ProfileForm>(key: K) => (value: ProfileForm[K]) => onChange({...values, [key]: value});
  return (
    <>
      <TextInput label="Legal name" value={values.legalName} onChange={set('legalName')} isRequired />
      <Selector label="Licence type" options={LICENCE_TYPE_OPTIONS} value={values.licenceType ?? undefined} onChange={(value) => set('licenceType')(value as LicenceType)} placeholder="Choose the licence" isRequired />
      <Selector
        label="Regulated status"
        options={REGULATED_STATUS_OPTIONS}
        value={values.regulatedStatus}
        onChange={(value) => set('regulatedStatus')(value as RegulatedStatus | null)}
        placeholder="Not recorded yet"
        hasClear
        isOptional
      />
      <MultiSelector
        label="Reporting contacts"
        description="People who report to CIMA for this entity, from People."
        options={people.map((person) => ({value: person.id, label: person.name}))}
        value={values.reportingContactIds}
        onChange={set('reportingContactIds')}
        triggerDisplay="labels"
        placeholder="None yet"
        emptyText="Add people in Settings › People first"
        hasSearch
        isOptional
      />
      <Selector label="Time zone" options={TIME_ZONE_OPTIONS} value={values.timeZone} onChange={(value) => set('timeZone')(value ?? DEFAULT_ENTITY_TIME_ZONE)} hasSearch />
      <Selector
        label="Risk profile"
        options={RISK_PROFILE_OPTIONS}
        value={values.riskProfile}
        onChange={(value) => set('riskProfile')(value as EntityRiskProfile | null)}
        placeholder="Not assessed yet"
        hasClear
        isOptional
      />
      <TextInput
        label="Governing body"
        description="Who governs the entity, such as its board of directors."
        value={values.governingBody ?? ''}
        onChange={(value) => set('governingBody')(value === '' ? null : value)}
        isOptional
      />
    </>
  );
}
