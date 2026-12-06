import {readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {CADENCE_NOT_MAPPED, CONTROL_CADENCE, LICENCE_TYPE, LICENCE_TYPES, PROPOSAL_CONTROL_REF_PREFIX, PROPOSAL_TITLE_PREFIX, SOURCE_CLASSIFICATION} from '@/lib/constants';
import {CIMA_CYBER_PROPOSAL_2026, CIMA_VASP_PROPOSAL_2026, PACKS} from './packs';

/** [105] F13, AC1, AC3: the preview packs say only what the verified sources record about the October 2026 consultations. */

/** Whitespace collapsed, as the catalogs collapse it. */
const flat = (text: string) => text.replace(/\s+/g, ' ');
const sources = flat(readFileSync(path.join(process.cwd(), 'docs/research/cima/sources.md'), 'utf8'));
/** The consultations' part of the sources (§5): a draft clause is cited only where this part quotes it. */
const consultations = sources.slice(sources.indexOf('## 5. R4 consultations'), sources.indexOf('## 6.'));
const PREVIEWS = [CIMA_CYBER_PROPOSAL_2026, CIMA_VASP_PROPOSAL_2026];
const controls = PREVIEWS.flatMap((pack) => pack.controls);
const headings = (pack: typeof CIMA_CYBER_PROPOSAL_2026) => pack.controls.map((control) => control.clauseHeading);

describe('[105] October 2026 preview packs', () => {
  it('AC1: the preview pack comes from the 7 Oct 2026 consultations, is marked "Proposal, not in force", and has the six workflows; the VASP profile adds independent audit and smart-contract review evidence', () => {
    for (const pack of PREVIEWS) {
      expect(pack.isPreview).toBe(true);
      expect(pack.title.startsWith(PROPOSAL_TITLE_PREFIX)).toBe(true);
      expect(pack.controls.every((control) => control.docVersion.includes('7 October 2026') && control.docVersion.includes('not in force'))).toBe(true);
    }
    expect(headings(CIMA_CYBER_PROPOSAL_2026)).toEqual(
      expect.arrayContaining(['Change notification', 'Annual independent audit', 'Testing schedule', 'Secure development evidence', 'Incident record retention', 'Insurance assessment']),
    );
    expect(headings(CIMA_VASP_PROPOSAL_2026)).toEqual(expect.arrayContaining(['Independent audit evidence', 'Smart-contract review evidence']));
    // The VASP profile is for VASPs only; the draft for all entities keeps the funds exclusion (sources §2).
    expect(LICENCE_TYPES.filter((type) => !CIMA_VASP_PROPOSAL_2026.excludedLicenceTypes.includes(type))).toEqual([LICENCE_TYPE.vasp]);
    expect(CIMA_CYBER_PROPOSAL_2026.excludedLicenceTypes).toEqual([LICENCE_TYPE.mutualFund, LICENCE_TYPE.privateFund]);
    expect(Object.values(PACKS)).toEqual(expect.arrayContaining(PREVIEWS));
  });

  it('AC3: no trigger, deadline, retention or effective date is mapped: every preview control is a proposal with no cadence', () => {
    for (const control of controls) {
      expect({ref: control.controlRef, classification: control.classification, cadence: control.cadence, basis: control.cadenceBasis, effective: control.effectiveDate}).toEqual({
        ref: control.controlRef,
        classification: SOURCE_CLASSIFICATION.proposal,
        cadence: CONTROL_CADENCE.none,
        basis: CADENCE_NOT_MAPPED,
        effective: null,
      });
    }
  });

  it('AC3: a draft clause is cited only where the sources quote it, with the words they quote, from a document they list', () => {
    for (const control of controls) {
      expect(sources, control.controlRef).toContain(control.sourceUrl.split('/').pop());
      if (control.clauseRef === '') {
        expect(control.clauseText, control.controlRef).toBe('');
        continue;
      }
      expect(consultations, control.controlRef).toContain(`§${control.clauseRef}`);
      expect(consultations, control.controlRef).toContain(control.clauseText);
    }
  });

  it('T13: an in-force pack never reuses a preview reference: decisions are kept by control reference, so none made on a proposal carries over to an in-force control', () => {
    const packs = Object.values(PACKS);
    const preview = packs.filter((pack) => pack.isPreview).flatMap((pack) => pack.controls.map((control) => control.controlRef));
    const inForce = packs.filter((pack) => !pack.isPreview).flatMap((pack) => pack.controls.map((control) => control.controlRef));
    expect(inForce.filter((ref) => preview.includes(ref))).toEqual([]);
    expect(new Set(preview).size).toBe(preview.length);
    // The findings report and the workspace export's README tell a proposal's reference by its prefix.
    expect(preview.filter((ref) => !ref.startsWith(PROPOSAL_CONTROL_REF_PREFIX))).toEqual([]);
    expect(inForce.filter((ref) => ref.startsWith(PROPOSAL_CONTROL_REF_PREFIX))).toEqual([]);
  });
});
