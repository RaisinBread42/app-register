import {
  CIMA_TAB,
  CIMA_TABS,
  ENTITY_RISK_PROFILE,
  ENTITY_RISK_PROFILES,
  ENTITY_ROLE,
  ENTITY_ROLES,
  LICENCE_TYPE,
  LICENCE_TYPES,
  REGULATED_STATUS,
  REGULATED_STATUSES,
  type CimaTab,
  type EntityRiskProfile,
  type EntityRole,
  type LicenceType,
  type RegulatedStatus,
} from '@/lib/constants';
import type {LegalEntity} from './api-client';

/** [93] Words for Governance › CIMA. They describe the records kept; they never judge an entity. */

export const LICENCE_TYPE_LABEL: Record<LicenceType, string> = {
  [LICENCE_TYPE.corporateServices]: 'Corporate services',
  [LICENCE_TYPE.banking]: 'Banking',
  [LICENCE_TYPE.mutualFund]: 'Investment fund (mutual)',
  [LICENCE_TYPE.privateFund]: 'Investment fund (private)',
  [LICENCE_TYPE.insurance]: 'Insurance',
  [LICENCE_TYPE.vasp]: 'Virtual asset service provider',
  [LICENCE_TYPE.other]: 'Other',
};

export const REGULATED_STATUS_LABEL: Record<RegulatedStatus, string> = {
  [REGULATED_STATUS.regulated]: 'Regulated',
  [REGULATED_STATUS.applying]: 'Applying',
  [REGULATED_STATUS.notRegulated]: 'Not regulated',
};

export const RISK_PROFILE_LABEL: Record<EntityRiskProfile, string> = {
  [ENTITY_RISK_PROFILE.low]: 'Low',
  [ENTITY_RISK_PROFILE.medium]: 'Medium',
  [ENTITY_RISK_PROFILE.high]: 'High',
};

export const ENTITY_ROLE_LABEL: Record<EntityRole, string> = {
  [ENTITY_ROLE.complianceOwner]: 'Compliance owner',
  [ENTITY_ROLE.contributor]: 'Contributor',
  [ENTITY_ROLE.independentReviewer]: 'Independent reviewer',
  [ENTITY_ROLE.readOnlyAuditor]: 'Read-only auditor',
};

/** What each role may do, shown where a role is given. */
export const ENTITY_ROLE_DESCRIPTION: Record<EntityRole, string> = {
  [ENTITY_ROLE.complianceOwner]: 'Keeps the profile up to date, records, approves and publishes packs.',
  [ENTITY_ROLE.contributor]: 'Records controls, evidence and incidents. Cannot approve or publish.',
  [ENTITY_ROLE.independentReviewer]: 'Reads everything and approves what others recorded. Cannot record.',
  [ENTITY_ROLE.readOnlyAuditor]: 'Reads everything. Cannot change or approve anything.',
};

/** A reporting contact who has since left People: still listed in the contacts field, so they can be removed. */
export const leftContactLabel = (name: string) => `${name} (left)`;

/** A workspace Admin holds every entity as its tenant admin, with or without a role on it. */
export const TENANT_ADMIN_LABEL = 'Tenant admin';

export const LICENCE_TYPE_OPTIONS = LICENCE_TYPES.map((value) => ({value, label: LICENCE_TYPE_LABEL[value]}));
export const REGULATED_STATUS_OPTIONS = REGULATED_STATUSES.map((value) => ({value, label: REGULATED_STATUS_LABEL[value]}));
export const RISK_PROFILE_OPTIONS = ENTITY_RISK_PROFILES.map((value) => ({value, label: RISK_PROFILE_LABEL[value]}));
export const ENTITY_ROLE_OPTIONS = ENTITY_ROLES.map((value) => ({value, label: ENTITY_ROLE_LABEL[value], description: ENTITY_ROLE_DESCRIPTION[value]}));

export const CIMA_TAB_LABEL: Record<CimaTab, string> = {
  [CIMA_TAB.overview]: 'Overview',
  [CIMA_TAB.controls]: 'Controls',
  [CIMA_TAB.assets]: 'Assets',
  [CIMA_TAB.providers]: 'Providers',
  [CIMA_TAB.contracts]: 'Contracts',
  [CIMA_TAB.risks]: 'Risks',
  [CIMA_TAB.calendar]: 'Calendar',
  [CIMA_TAB.incidents]: 'Incidents',
  [CIMA_TAB.evidence]: 'Evidence & Findings',
  [CIMA_TAB.reports]: 'Reports',
  [CIMA_TAB.settings]: 'Settings',
};

/** The tabs that hold records: each opens on an empty state until its own issue ([94]–[107]) fills it. */
export type CimaRecordTab = Exclude<CimaTab, typeof CIMA_TAB.overview | typeof CIMA_TAB.settings>;
export const CIMA_RECORD_TABS = CIMA_TABS.filter((tab): tab is CimaRecordTab => tab !== CIMA_TAB.overview && tab !== CIMA_TAB.settings);

/** What goes in each tab, said where it is still empty. */
export const CIMA_TAB_EMPTY: Record<Exclude<CimaTab, typeof CIMA_TAB.settings>, {title: string; description: string}> = {
  [CIMA_TAB.overview]: {
    title: 'Nothing recorded for this entity yet',
    description: 'The overview will show what needs attention across its records: controls due for review, open findings and the next CIMA dates.',
  },
  [CIMA_TAB.controls]: {
    title: 'No controls yet',
    description: 'The controls this entity runs for its cybersecurity obligations, each with its owner, how often it is checked and its latest evidence.',
  },
  [CIMA_TAB.assets]: {
    title: 'No assets yet',
    description: 'The information assets this entity relies on, such as applications from the register, data stores and devices, with what each one holds.',
  },
  [CIMA_TAB.providers]: {
    title: 'No providers yet',
    description: 'The outside providers this entity depends on, such as outsourced services and cloud hosts, with how critical each one is.',
  },
  [CIMA_TAB.contracts]: {
    title: 'No contracts yet',
    description: 'The agreements with this entity’s providers: their terms, renewal dates and the rights the entity keeps under them.',
  },
  [CIMA_TAB.risks]: {
    title: 'No risks yet',
    description: 'The risks this entity has assessed, with their likelihood, impact, owner and the controls that treat them.',
  },
  [CIMA_TAB.calendar]: {
    title: 'No dates yet',
    description: 'The dates this entity owes something by, such as CIMA returns, reviews and renewals, each with who prepares it.',
  },
  [CIMA_TAB.incidents]: {
    title: 'No incidents yet',
    description: 'Incidents that affected this entity: when each was found, what was done and whether CIMA was told.',
  },
  [CIMA_TAB.evidence]: {
    title: 'No evidence or findings yet',
    description: 'Evidence recorded against controls, and findings from reviews, each with its owner and when it is due to be resolved.',
  },
  [CIMA_TAB.reports]: {
    title: 'No reports yet',
    description: 'Packs prepared for the board or for CIMA from this entity’s records, with who prepared and who reviewed each one.',
  },
};

/** The profile details nobody has recorded yet, in the order the form asks for them. A gap is shown, never filled with a default. */
export function profileGaps(entity: LegalEntity): string[] {
  const gaps: [boolean, string][] = [
    [entity.regulatedStatus === null, 'Regulated status'],
    [entity.reportingContacts.length === 0, 'Reporting contacts'],
    [entity.riskProfile === null, 'Risk profile'],
    [entity.governingBody === null, 'Governing body'],
    [entity.complianceOwners.length === 0, 'Compliance owner'],
  ];
  return gaps.filter(([isMissing]) => isMissing).map(([, label]) => label);
}

/** "2 details missing", or that the profile is filled in. */
export function profileGapsText(entity: LegalEntity): string {
  const count = profileGaps(entity).length;
  return count === 0 ? 'Profile filled in' : `${count} ${count === 1 ? 'detail' : 'details'} missing`;
}

/** The signed-in person's standing on an entity: their role, or tenant admin for a workspace Admin without one. */
export function myStandingLabel(entity: LegalEntity, isAdmin: boolean): string {
  if (entity.myRole) return ENTITY_ROLE_LABEL[entity.myRole];
  return isAdmin ? TENANT_ADMIN_LABEL : '';
}
