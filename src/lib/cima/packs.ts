import {
  LICENCE_TYPE,
  LICENCE_TYPES,
  PACK_KEY,
  PROPOSAL_TITLE_PREFIX,
  type ControlCadence,
  type ControlCoverage,
  type LicenceType,
  type ObligationType,
  type PackKey,
  type SourceClassification,
} from '@/lib/constants';
import cimaCyber2023Controls from './cima-cyber-2023.controls.json';
import {PROPOSAL_2026_CONTROLS, VASP_PROPOSAL_2026_CONTROLS} from './proposals-2026';

/**
 * [94] The control packs App Register can load for a legal entity, each a numbered version of its source clauses.
 * The CIMA cybersecurity pack has one control per clause of the Rule (R1, the file CIMA's sector pages link to now, C3)
 * and the Statement of Guidance (R2), from docs/research/cima/catalog-r1.csv and catalog-r2.csv. Its mapping (feature,
 * cadence, evidence, coverage, tests) is docs/compliance/cima/traceability.csv; `traceability.test.ts` fails if the
 * three drift apart. The mapping was made by the AI build: every loaded version starts unreviewed (C4).
 */

export type PackControlDefinition = {
  controlRef: string;
  sourceId: string;
  docTitle: string;
  docVersion: string;
  sourceUrl: string;
  retrievedOn: string;
  /** Blank until someone confirms it: neither 2023 instrument states one. */
  effectiveDate: string | null;
  clauseRef: string;
  clauseHeading: string;
  clauseText: string;
  classification: SourceClassification;
  obligationType: ObligationType;
  featureId: string;
  cadence: ControlCadence;
  /** The clause a cadence comes from, or "policy" when no clause sets it (C9). */
  cadenceBasis: string;
  requiredEvidence: string;
  coverage: ControlCoverage;
  testIds: string[];
};

export type PackDefinition = {
  key: PackKey;
  version: number;
  title: string;
  /** T13: a proposal not in force. Never counted in readiness, never published as an active version. */
  isPreview: boolean;
  /** Licences the instruments themselves exclude: such an entity never takes the pack on. */
  excludedLicenceTypes: readonly LicenceType[];
  exclusionNote: string;
  controls: PackControlDefinition[];
};

export const CIMA_CYBER_2023: PackDefinition = {
  key: PACK_KEY.cimaCyber2023,
  version: 1,
  title: 'CIMA cybersecurity: Rule and Statement of Guidance (April 2023)',
  isPreview: false,
  excludedLicenceTypes: [LICENCE_TYPE.mutualFund, LICENCE_TYPE.privateFund],
  exclusionNote: 'The Rule and the Statement of Guidance exclude regulated mutual funds and private funds from their scope (R1 3.1 and R2 3.1, footnote 1). Their other obligations are not excluded.',
  controls: cimaCyber2023Controls as PackControlDefinition[],
};

/** [105] F13, C3: the 7 October 2026 consultation on Cybersecurity and Incident Reporting, a preview only (T13). */
export const CIMA_CYBER_PROPOSAL_2026: PackDefinition = {
  key: PACK_KEY.cimaCyberProposal2026,
  version: 1,
  title: `${PROPOSAL_TITLE_PREFIX}: Cybersecurity and Incident Reporting (October 2026 consultation)`,
  isPreview: true,
  excludedLicenceTypes: [LICENCE_TYPE.mutualFund, LICENCE_TYPE.privateFund],
  exclusionNote: 'The draft keeps the exclusion of regulated mutual funds and private funds from its scope (Appendix I).',
  controls: PROPOSAL_2026_CONTROLS,
};

/** [105] The VASP profile: the 7 October 2026 consultation on Cybersecurity for VASPs, for VASPs only, a preview only (T13). */
export const CIMA_VASP_PROPOSAL_2026: PackDefinition = {
  key: PACK_KEY.cimaVaspProposal2026,
  version: 1,
  title: `${PROPOSAL_TITLE_PREFIX}: VASP profile, Cybersecurity for VASPs (October 2026 consultation)`,
  isPreview: true,
  excludedLicenceTypes: LICENCE_TYPES.filter((type) => type !== LICENCE_TYPE.vasp),
  exclusionNote: 'The draft is for virtual asset service providers only.',
  controls: VASP_PROPOSAL_2026_CONTROLS,
};

/** The latest version of each pack: the in-force pack first, then the previews. */
export const PACKS: Record<PackKey, PackDefinition> = {
  [PACK_KEY.cimaCyber2023]: CIMA_CYBER_2023,
  [PACK_KEY.cimaCyberProposal2026]: CIMA_CYBER_PROPOSAL_2026,
  [PACK_KEY.cimaVaspProposal2026]: CIMA_VASP_PROPOSAL_2026,
};
