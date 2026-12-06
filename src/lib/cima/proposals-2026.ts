import {CADENCE_NOT_MAPPED, CIMA_SOURCE, CONTROL_CADENCE, CONTROL_COVERAGE, OBLIGATION_TYPE, SOURCE_CLASSIFICATION, type ControlCoverage, type ObligationType} from '@/lib/constants';
import type {PackControlDefinition} from './packs';

/**
 * [105] The preview packs' controls (spec F13, T13; C3): the two consultations of 7 October 2026, as
 * docs/research/cima/sources.md §5 records them. Neither has final text or a commencement date, so:
 * - a clause is cited only where the sources quote it (draft §18.1, VASP draft §4.2 and §16.1), with the words they quote;
 * - every other control is a candidate workflow the handoff names (F13), with no clause, no cadence and no date: its
 *   trigger, deadline, retention and approvals stay unmapped until the final text and its commencement are verified;
 * - nothing here is in force: the packs are previews, never counted in readiness and never published.
 * `proposals-2026.test.ts` fails if a control cites a clause or quotes words the sources do not hold.
 */

const RETRIEVED_ON = '2026-12-05';
const DOC_VERSION = 'Consultation of 7 October 2026: proposal, not in force';
const BASE_URL = 'https://www.cima.ky/upimages/priorconsultation/';
const TEST_IDS = ['T13'];
/** The independent audit both drafts are named for: yearly for every entity, its evidence for a VASP. */
const INDEPENDENT_AUDIT = 'INDEPENDENT-AUDIT';

type Draft = {sourceId: string; docTitle: string; sourceUrl: string};

/** A: the draft Rule and Statement of Guidance on Cybersecurity and Incident Reporting, for every regulated entity. */
const ALL_ENTITIES: Draft = {
  sourceId: `${CIMA_SOURCE.proposal}A`,
  docTitle: 'Rule and Statement of Guidance – Cybersecurity and Incident Reporting for Regulated Entities (draft, Appendix I)',
  sourceUrl: `${BASE_URL}AppendixI-RuleandStatementofGuidance-CybersecurityandIncidentReportingforRegulatedEntities_1794338014.pdf`,
};

/** B: the draft Rule and Statement of Guidance on Cybersecurity for VASPs, which supplements A. */
const VASPS: Draft = {
  sourceId: `${CIMA_SOURCE.proposal}B`,
  docTitle: 'Rule and Statement of Guidance – Cybersecurity for Virtual Asset Service Providers (draft, Appendix I)',
  sourceUrl: `${BASE_URL}AppI-RuleandStatementofGuidanceforCybersecurityforVASPs_1794338187.pdf`,
};

const shared = (draft: Draft) => ({
  sourceId: draft.sourceId,
  docTitle: draft.docTitle,
  docVersion: DOC_VERSION,
  sourceUrl: draft.sourceUrl,
  retrievedOn: RETRIEVED_ON,
  effectiveDate: null,
  classification: SOURCE_CLASSIFICATION.proposal,
  featureId: 'F13',
  cadence: CONTROL_CADENCE.none,
  cadenceBasis: CADENCE_NOT_MAPPED,
  testIds: TEST_IDS,
});

/** A clause the sources quote: it asks for nothing of its own, so it is shown for what it says about the draft. */
function quoted(draft: Draft, clauseRef: string, clauseHeading: string, clauseText: string, obligationType: ObligationType, requiredEvidence: string): PackControlDefinition {
  return {...shared(draft), controlRef: `CIMA-${draft.sourceId}-${clauseRef}`, clauseRef, clauseHeading, clauseText, obligationType, requiredEvidence, coverage: CONTROL_COVERAGE.notApplicable};
}

/** A candidate workflow (F13): no clause is cited or quoted, and how it would be covered is not mapped yet. */
function candidate(draft: Draft, slug: string, clauseHeading: string, requiredEvidence: string, coverage: ControlCoverage = CONTROL_COVERAGE.pending): PackControlDefinition {
  return {...shared(draft), controlRef: `CIMA-${draft.sourceId}-${slug}`, clauseRef: '', clauseHeading, clauseText: '', obligationType: OBLIGATION_TYPE.obligation, requiredEvidence, coverage};
}

const NOT_IN_FORCE = 'No final text or Gazette publication is recorded, so nothing in this pack is in force.';

export const PROPOSAL_2026_CONTROLS: PackControlDefinition[] = [
  quoted(
    ALL_ENTITIES,
    '18.1',
    'Commencement',
    'This RSOG will come into effect within three (3) months of the date that it is published in the Gazette.',
    OBLIGATION_TYPE.administrative,
    `None: the clause says when the draft would come into effect. ${NOT_IN_FORCE}`,
  ),
  candidate(ALL_ENTITIES, 'CHANGE-NOTIFICATION', 'Change notification', 'Candidate workflow: a record of each change notified to the Authority. What triggers a notification and its deadline are not mapped.'),
  candidate(ALL_ENTITIES, INDEPENDENT_AUDIT, 'Annual independent audit', 'Candidate workflow: a task for each independent audit, its scope and its report. Its cadence, who may audit and who approves are not mapped.'),
  candidate(ALL_ENTITIES, 'TESTING-SCHEDULE', 'Testing schedule', 'Candidate workflow: a schedule of security tests and their results, as Security testing records them today. Which tests and how often are not mapped.'),
  candidate(ALL_ENTITIES, 'SECURE-DEVELOPMENT', 'Secure development evidence', 'Candidate workflow: evidence of secure development practice, as the secure development area of Security testing records it today. What is required is not mapped.'),
  candidate(ALL_ENTITIES, 'INCIDENT-RETENTION', 'Incident record retention', 'Candidate workflow: how long incident records and their evidence are kept. No retention period is mapped or assumed.'),
  candidate(ALL_ENTITIES, 'INSURANCE-ASSESSMENT', 'Insurance assessment', 'Candidate workflow: an assessment of cyber insurance cover and its record. What it covers and how often are not mapped.'),
];

export const VASP_PROPOSAL_2026_CONTROLS: PackControlDefinition[] = [
  quoted(
    VASPS,
    '4.2',
    'Supplements the draft for all regulated entities (extract)',
    'The provisions of the RSOG supplement the existing requirements and guidelines set out in the Rule and Statement of Guidance on Cybersecurity and Incident Reporting for Regulated Entities',
    OBLIGATION_TYPE.scope,
    `None: the clause places this draft beside the draft for all regulated entities. ${NOT_IN_FORCE}`,
  ),
  quoted(
    VASPS,
    '16.1',
    'Commencement (extract)',
    'within three (3) months of the date that it is published in the Gazette.',
    OBLIGATION_TYPE.administrative,
    `None: the clause says when the draft would come into effect. ${NOT_IN_FORCE}`,
  ),
  candidate(VASPS, INDEPENDENT_AUDIT, 'Independent audit evidence', "Candidate workflow: evidence of an independent audit of the VASP's cybersecurity. Its scope, how often and who approves are not mapped."),
  candidate(VASPS, 'SMART-CONTRACT-REVIEW', 'Smart-contract review evidence', 'Candidate workflow: evidence that the smart contracts the VASP uses were reviewed. What triggers a review and who may review are not mapped.'),
];
