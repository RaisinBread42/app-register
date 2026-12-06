import {
  APPLICABILITY,
  CADENCE_NOT_MAPPED,
  CIMA_SOURCE,
  CIMA_TAB,
  CIMA_TABS,
  CONTROL_CADENCE,
  CONTROL_COVERAGE,
  CONTROL_STATUS,
  ENTITY_RISK_PROFILE,
  ENTITY_RISK_PROFILES,
  ENTITY_ROLE,
  ENTITY_ROLES,
  LICENCE_TYPE,
  LICENCE_TYPES,
  PACK_CHANGE,
  PACK_STATUS,
  REGULATED_STATUS,
  REGULATED_STATUSES,
  type Applicability,
  type CimaTab,
  type ControlCadence,
  type ControlCoverage,
  type ControlStatus,
  type EntityRiskProfile,
  type EntityRole,
  type LicenceType,
  type PackChange,
  type PackStatus,
  type RegulatedStatus,
} from '@/lib/constants';
import type {ControlPack, ControlReadiness, EntityControl, LegalEntity} from './api-client';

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
  [CIMA_TAB.continuity]: 'Continuity',
  [CIMA_TAB.evidence]: 'Evidence & Findings',
  [CIMA_TAB.assessment]: 'Assessment & board',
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
    description: 'The dates this entity owes something by, read from its registers: the annual assessment, provider reviews, contract notice deadlines, security testing, board reporting and remediation.',
  },
  [CIMA_TAB.incidents]: {
    title: 'No incidents yet',
    description: 'Incidents that affected this entity: when each was found, what was done and whether CIMA was told.',
  },
  [CIMA_TAB.continuity]: {
    title: 'No continuity plans yet',
    description: 'How this entity keeps its critical apps and providers running: its plans, recovery tests and exit steps.',
  },
  [CIMA_TAB.evidence]: {
    title: 'No evidence or findings yet',
    description: 'Evidence recorded against controls, and findings from reviews, each with its owner and when it is due to be resolved.',
  },
  [CIMA_TAB.assessment]: {
    title: 'No assessment yet',
    description: 'The annual cybersecurity self-assessment, each control attested, and the board’s decisions and the actions that follow them.',
  },
  [CIMA_TAB.reports]: {
    title: 'No snapshots yet',
    description: 'Generate one to freeze the nine reports for the board or an inspection. Someone other than who generated it approves it.',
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

/** [94] A control's status, in words. */
export const CONTROL_STATUS_LABEL: Record<ControlStatus, string> = {
  [CONTROL_STATUS.notApplicable]: 'Not applicable',
  [CONTROL_STATUS.pendingApplicability]: 'Applicability pending',
  [CONTROL_STATUS.failed]: 'Failed',
  [CONTROL_STATUS.overdue]: 'Overdue',
  [CONTROL_STATUS.missingEvidence]: 'Missing evidence',
  [CONTROL_STATUS.staleEvidence]: 'Stale evidence',
  [CONTROL_STATUS.pendingReview]: 'Pending review',
  [CONTROL_STATUS.verified]: 'Verified',
};

/** [94] Colour means state: red for failed or overdue, amber for a gap or an open decision, green only for verified. */
export const CONTROL_STATUS_TONE: Record<ControlStatus, 'success' | 'warning' | 'error' | 'accent' | 'neutral'> = {
  [CONTROL_STATUS.notApplicable]: 'neutral',
  [CONTROL_STATUS.pendingApplicability]: 'warning',
  [CONTROL_STATUS.failed]: 'error',
  [CONTROL_STATUS.overdue]: 'error',
  [CONTROL_STATUS.missingEvidence]: 'warning',
  [CONTROL_STATUS.staleEvidence]: 'warning',
  [CONTROL_STATUS.pendingReview]: 'accent',
  [CONTROL_STATUS.verified]: 'success',
};

export const APPLICABILITY_LABEL: Record<Applicability, string> = {
  [APPLICABILITY.applicable]: 'Applies',
  [APPLICABILITY.notApplicable]: 'Does not apply',
  [APPLICABILITY.pending]: 'Not decided',
};
export const APPLICABILITY_OPTIONS = [APPLICABILITY.applicable, APPLICABILITY.notApplicable, APPLICABILITY.pending].map((value) => ({value, label: APPLICABILITY_LABEL[value]}));

export const COVERAGE_LABEL: Record<ControlCoverage, string> = {
  [CONTROL_COVERAGE.nativeWorkflow]: 'Recorded in App Register',
  [CONTROL_COVERAGE.externalEvidence]: 'Evidence from outside App Register',
  [CONTROL_COVERAGE.notApplicable]: 'Asks for nothing',
  [CONTROL_COVERAGE.pending]: 'Not mapped yet',
};

export const CADENCE_LABEL: Record<ControlCadence, string> = {
  [CONTROL_CADENCE.annual]: 'Every year',
  [CONTROL_CADENCE.perEvent]: 'Each time it happens',
  [CONTROL_CADENCE.none]: 'None',
};

export const PACK_STATUS_LABEL: Record<PackStatus, string> = {
  [PACK_STATUS.unreviewed]: 'Source mapping not reviewed',
  [PACK_STATUS.reviewed]: 'Reviewed, not published',
  [PACK_STATUS.active]: 'Active',
  [PACK_STATUS.superseded]: 'Superseded',
};

export const CIMA_SOURCE_LABEL: Record<(typeof CIMA_SOURCE)[keyof typeof CIMA_SOURCE], string> = {[CIMA_SOURCE.rule]: 'Rule', [CIMA_SOURCE.guidance]: 'Guidance', [CIMA_SOURCE.proposal]: 'Proposal'};

/** "Rule 6.5.1" or "Proposal 18.1": the instrument and clause a control comes from; "Proposal" alone where no clause is mapped. */
export function clauseLabel(control: Pick<EntityControl, 'sourceId' | 'clauseRef'>): string {
  const source = Object.values(CIMA_SOURCE).find((value) => control.sourceId.startsWith(value)) ?? CIMA_SOURCE.guidance;
  return [CIMA_SOURCE_LABEL[source], control.clauseRef].filter(Boolean).join(' ');
}

/** [105] AC3: the draft watermark every screen showing a preview pack or one of its controls carries. */
export const DRAFT_WATERMARK = {
  title: 'Draft: proposal, not in force',
  description: 'Shown for planning only. It is left out of readiness and sets no deadline. Triggers, deadlines, retention and approvals are not mapped until the final text and its commencement are verified.',
};

/** "Every year (R2 5.3)", or for a preview control that no cadence is mapped yet (AC3). */
export function cadenceLine(control: Pick<EntityControl, 'cadence' | 'cadenceBasis'>): string {
  return control.cadenceBasis === CADENCE_NOT_MAPPED ? 'Not mapped until the final text and its commencement are verified' : `${CADENCE_LABEL[control.cadence]} (${control.cadenceBasis})`;
}

export const PACK_CHANGE_LABEL: Record<PackChange, string> = {[PACK_CHANGE.added]: 'Added', [PACK_CHANGE.changed]: 'Changed', [PACK_CHANGE.removed]: 'Removed'};

/** [105] T13: what publishing a version did to the entity's decision on a control in its change report. */
export function migrationLine(change: Pick<ControlPack['changes'][number], 'change' | 'applicability' | 'isApprovalCleared'>): string {
  if (change.isApprovalCleared) {
    return 'Not applicable: the clause changed, so its rationale must be approved again';
  }
  if (change.applicability === null) {
    return change.change === PACK_CHANGE.removed ? 'No decision' : 'To decide whether it applies';
  }
  const decision = APPLICABILITY_LABEL[change.applicability];
  return change.change === PACK_CHANGE.removed ? `${decision}: kept, no longer counted` : `${decision}: carried over`;
}

/** The readiness figure: a percentage, or N/A with no applicable control. It describes records kept, never the entity. */
export function readinessFigure(readiness: ControlReadiness): string {
  return readiness.percent === null ? 'N/A' : `${readiness.percent}%`;
}

/** "19 of 25 applicable controls verified", and what still holds a "fully ready" label back. */
export function readinessLine(readiness: ControlReadiness): string {
  if (readiness.percent === null) {
    return 'No applicable control yet: publish a reviewed pack and decide which controls apply.';
  }
  const verified = `${readiness.verified} of ${readiness.applicable} applicable controls verified`;
  if (readiness.pendingApplicability > 0) {
    return `${verified}. ${readiness.pendingApplicability} still to decide whether they apply.`;
  }
  return readiness.isFullyReady ? `${verified}: every applicable control has reviewed, current evidence.` : `${verified}.`;
}

/** The statuses the Overview breaks the gaps into, worst first, as the readiness concept lists them. */
export const READINESS_BREAKDOWN: ControlStatus[] = [
  CONTROL_STATUS.failed,
  CONTROL_STATUS.overdue,
  CONTROL_STATUS.missingEvidence,
  CONTROL_STATUS.staleEvidence,
  CONTROL_STATUS.pendingReview,
  CONTROL_STATUS.verified,
  CONTROL_STATUS.pendingApplicability,
  CONTROL_STATUS.notApplicable,
];
