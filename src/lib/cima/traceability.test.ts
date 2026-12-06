import {readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {CADENCE_POLICY, CONTROL_CADENCES, CONTROL_COVERAGE, CONTROL_COVERAGES, SPEC_FEATURE_IDS} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import {CIMA_CYBER_2023} from './packs';
import {hasSourceMetadata, hasTests} from './readiness';

/** [94] AC1, AC7: the CIMA pack is the catalog, one control per clause, and the traceability matrix covers every clause. */

const read = (file: string) => {
  const [header, ...rows] = parseCsv(readFileSync(path.join(process.cwd(), file), 'utf8')).filter((row) => row.some((cell) => cell !== ''));
  return rows.map((row) => Object.fromEntries(header.map((name, index) => [name, row[index]])));
};
const catalog = [...read('docs/research/cima/catalog-r1.csv'), ...read('docs/research/cima/catalog-r2.csv')];
const matrix = read('docs/compliance/cima/traceability.csv');
const key = (row: {source_id?: string; clause_ref?: string}) => `${row.source_id} ${row.clause_ref}`;
/** The pack as stored, before any code reads it. */
const packJson: {controlRef: string; sourceId: string; effectiveDate: string | null; clauseText: string; coverage: string}[] = JSON.parse(readFileSync(path.join(process.cwd(), 'src/lib/cima/cima-cyber-2023.controls.json'), 'utf8'));
/** Words that make a clause an obligation: such a clause is never assumed to ask for nothing. */
const OBLIGATION_WORDS = /\b(must|shall|should|required)\b/i;
const R1_CLAUSES = 46;
const R2_CLAUSES = 72;

describe('[94] CIMA pack and traceability matrix', () => {
  it('AC1: the CIMA pack has one control per clause of R1 (the current file) and R2, each with its source, exact clause, classification and blank effective date', () => {
    expect(CIMA_CYBER_2023.controls).toHaveLength(catalog.length);
    // Pinned: a catalog row lost or added changes these and must be looked at.
    expect(CIMA_CYBER_2023.controls.filter((control) => control.sourceId.startsWith('R1'))).toHaveLength(R1_CLAUSES);
    expect(CIMA_CYBER_2023.controls.filter((control) => control.sourceId.startsWith('R2'))).toHaveLength(R2_CLAUSES);
    // The effective date stays blank until confirmed, in the stored pack as well as the catalog.
    expect(packJson.filter((control) => control.effectiveDate !== null).map((control) => control.controlRef)).toEqual([]);
    expect(new Set(CIMA_CYBER_2023.controls.map((control) => control.controlRef)).size).toBe(catalog.length);
    expect(catalog.filter((row) => row.source_id.startsWith('R1')).every((row) => row.url.endsWith('_1686262615.pdf'))).toBe(true);
    catalog.forEach((row, index) => {
      const control = CIMA_CYBER_2023.controls[index];
      expect({
        sourceId: control.sourceId,
        docTitle: control.docTitle,
        docVersion: control.docVersion,
        sourceUrl: control.sourceUrl,
        retrievedOn: control.retrievedOn,
        effectiveDate: control.effectiveDate,
        clauseRef: control.clauseRef,
        clauseHeading: control.clauseHeading,
        clauseText: control.clauseText,
        classification: control.classification,
        obligationType: control.obligationType,
      }).toEqual({
        sourceId: row.source_id,
        docTitle: row.doc_title,
        docVersion: row.doc_version,
        sourceUrl: row.url,
        retrievedOn: row.retrieved_on,
        effectiveDate: row.effective_date || null,
        clauseRef: row.clause_ref,
        clauseHeading: row.clause_heading,
        clauseText: row.clause_text,
        classification: row.classification,
        obligationType: row.obligation_type,
      });
    });
    // Clauses only outside evidence can satisfy are controls too.
    expect(CIMA_CYBER_2023.controls.some((control) => control.coverage === CONTROL_COVERAGE.externalEvidence)).toBe(true);
  });

  it('AC3: no clause whose own words say must, shall, should or required is mapped as asking for nothing, so none is approved not applicable without a decision', () => {
    const autoNotApplicable = packJson.filter((control) => control.coverage === CONTROL_COVERAGE.notApplicable && OBLIGATION_WORDS.test(control.clauseText));
    expect(autoNotApplicable.map((control) => control.controlRef)).toEqual([]);
    // R1 3.3 (services to clients) and the Insurance Manager duty in R1 3.4 are obligations, with evidence asked for.
    const obligations = packJson.filter((control) => ['CIMA-R1-3.3', 'CIMA-R1-3.4'].includes(control.controlRef)).map((control) => control.coverage);
    expect(obligations).toEqual([CONTROL_COVERAGE.nativeWorkflow, CONTROL_COVERAGE.nativeWorkflow]);
  });

  it('AC7: every catalog clause is in the matrix exactly once, and the matrix names no clause the catalog lacks', () => {
    expect(matrix.map(key).sort()).toEqual(catalog.map(key).sort());
  });

  it('AC7: each matrix row maps its clause to the pack control, a feature, real test ids, evidence, a cadence with its basis and a coverage, as the pack does', () => {
    const controls = new Map(CIMA_CYBER_2023.controls.map((control) => [`${control.sourceId} ${control.clauseRef}`, control]));
    for (const row of matrix) {
      const control = controls.get(key(row))!;
      expect(row, key(row)).toEqual({
        source_id: control.sourceId,
        clause_ref: control.clauseRef,
        control_id: control.controlRef,
        feature_id: control.featureId,
        test_ids: control.testIds.join(' '),
        evidence_type: control.requiredEvidence,
        cadence: control.cadence,
        cadence_basis: control.cadenceBasis,
        coverage: control.coverage,
      });
      expect(SPEC_FEATURE_IDS).toContain(row.feature_id);
      expect(CONTROL_COVERAGES).toContain(row.coverage);
      expect(CONTROL_CADENCES).toContain(row.cadence);
      expect(row.evidence_type.trim()).not.toBe('');
      // C9: a cadence cites a verified clause or is labelled policy.
      expect(row.cadence_basis === CADENCE_POLICY || /^R[12] \d/.test(row.cadence_basis), key(row)).toBe(true);
    }
  });

  it('AC7: no control that can be published lacks source metadata or tests', () => {
    const incomplete = CIMA_CYBER_2023.controls.filter((control) => !hasSourceMetadata(control) || !hasTests(control.testIds));
    expect(incomplete.map((control) => control.controlRef)).toEqual([]);
  });

  it('edge: the checks catch a control with a blank URL, no tests or a test id the spec does not have', () => {
    const [first] = CIMA_CYBER_2023.controls;
    expect(hasSourceMetadata({...first, sourceUrl: ' '})).toBe(false);
    expect(hasSourceMetadata({...first, retrievedOn: null})).toBe(false);
    expect(hasTests([])).toBe(false);
    expect(hasTests(['T99'])).toBe(false);
    expect(hasTests(['T01', 'S02'])).toBe(true);
  });
});
