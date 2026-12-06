import {existsSync, readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {
  CADENCE_POLICY,
  CONTROL_CADENCES,
  CONTROL_COVERAGE,
  CONTROL_COVERAGES,
  PROPOSAL_CONTROL_REF_PREFIX,
  PROPOSAL_TITLE_PREFIX,
  SPEC_FEATURE_IDS,
  SPEC_TEST_IDS,
  SPEC_TEST_STATUS,
  SPEC_TEST_STATUSES,
} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import {CIMA_CYBER_2023} from './packs';
import {PROPOSAL_2026_CONTROLS, VASP_PROPOSAL_2026_CONTROLS} from './proposals-2026';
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

/**
 * [107] AC4: every clause of every catalog in docs/research/cima is mapped to the feature and the tests that cover it, or
 * to the current clause that replaced it; every spec test names the test files that run it, or is a known gap with why.
 */

const CATALOG_FOLDER = 'docs/research/cima';
const CATALOG_FILE = /^catalog-.+\.csv$/;
const allCatalogs = readdirSync(path.join(process.cwd(), CATALOG_FOLDER))
  .filter((file) => CATALOG_FILE.test(file))
  .flatMap((file) => read(`${CATALOG_FOLDER}/${file}`).map((row): Record<string, string> => ({...row, file})));
const supersession = read('docs/compliance/cima/r1-supersession.csv');
const specTests = read('docs/compliance/cima/spec-tests.csv');
/** [105] The preview packs' controls: drafts, so they have their own matrix and never sit beside a clause in force. */
const proposalMatrix = read('docs/compliance/cima/traceability-proposals.csv');
const paths = (cell: string) => cell.split(' ').filter((file) => file !== '');
const namesWord = (text: string, word: string) => new RegExp(`(\\b${word}\\b|\\[${word}\\])`).test(text);
const sourceOf = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
const mentions = (file: string, words: string[]) => words.some((word) => namesWord(sourceOf(file), word));
/** The title of each it( or test( call in a test file's source. */
const TEST_TITLE = /\b(?:it|test)(?:\.\w+)*\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g;
/** Whether a test's own title names the spec test: a mention in a comment or elsewhere does not count. */
const namesInTitle = (source: string, testId: string) => [...source.matchAll(TEST_TITLE)].some(([, , title]) => namesWord(title, testId));

/** The catalog clauses that neither the matrix maps nor a mapped clause replaced. */
function unmappedClauses(clauses: Record<string, string>[], matrixKeys: Set<string>, replacedBy: Record<string, string>[]): string[] {
  const current = new Map(replacedBy.map((row) => [key(row), `${row.current_source_id} ${row.current_clause_ref}`]));
  return clauses.map(key).filter((clause) => !matrixKeys.has(clause) && !matrixKeys.has(current.get(clause) ?? ''));
}

describe('[107] CIMA traceability: every catalog clause and spec test', () => {
  it('AC4: every clause of every catalog in docs/research/cima is mapped to its feature and tests, directly or through the current clause that replaced it', () => {
    expect(new Set(allCatalogs.map((row) => row.file)).size).toBeGreaterThanOrEqual(3);
    expect(unmappedClauses(allCatalogs, new Set(matrix.map(key)), supersession)).toEqual([]);
    // The superseded upload's clauses each point at one current clause, once.
    expect(supersession.map(key).sort()).toEqual(allCatalogs.filter((row) => row.source_id === 'R1').map(key).sort());
  });

  it('AC4: every spec test the matrix cites names test files that exist and name it (a unit test in its own title), or is a known gap with its reason', () => {
    expect(specTests.map((row) => row.test_id)).toEqual(SPEC_TEST_IDS);
    expect(new Set(matrix.flatMap((row) => row.test_ids.split(' '))).size).toBeGreaterThan(0);
    for (const row of specTests) {
      const issues = paths(row.mvp_issues);
      expect(SPEC_TEST_STATUSES, row.test_id).toContain(row.status);
      expect(row.feature_id === '' || SPEC_FEATURE_IDS.includes(row.feature_id), row.test_id).toBe(true);
      for (const file of [...paths(row.unit_tests), ...paths(row.e2e_tests), ...paths(row.on_demand)]) {
        expect(existsSync(path.join(process.cwd(), file)), `${row.test_id} ${file}`).toBe(true);
      }
      for (const file of paths(row.unit_tests)) {
        expect(namesInTitle(sourceOf(file), row.test_id), `${row.test_id} ${file}`).toBe(true);
      }
      for (const file of paths(row.on_demand)) {
        expect(mentions(file, [row.test_id]), `${row.test_id} ${file}`).toBe(true);
      }
      for (const file of paths(row.e2e_tests)) {
        expect(mentions(file, [row.test_id, ...issues]), `${row.test_id} ${file}`).toBe(true);
      }
      if (row.status === SPEC_TEST_STATUS.covered) {
        expect(paths(row.unit_tests).length + paths(row.on_demand).length, row.test_id).toBeGreaterThan(0);
      } else {
        expect(row.note.trim(), row.test_id).not.toBe('');
      }
    }
  });

  it('AC4, T13: every [105] preview control is in the proposals matrix, marked "proposal, not in force", and none is in the matrix of clauses in force', () => {
    const previews = [...PROPOSAL_2026_CONTROLS, ...VASP_PROPOSAL_2026_CONTROLS];
    expect(proposalMatrix.map((row) => row.control_id)).toEqual(previews.map((control) => control.controlRef));
    previews.forEach((control, index) => {
      expect(control.controlRef.startsWith(PROPOSAL_CONTROL_REF_PREFIX), control.controlRef).toBe(true);
      expect(proposalMatrix[index]).toEqual({
        source_id: control.sourceId,
        clause_ref: control.clauseRef,
        control_id: control.controlRef,
        clause_heading: control.clauseHeading,
        feature_id: control.featureId,
        test_ids: control.testIds.join(' '),
        evidence_type: control.requiredEvidence,
        coverage: control.coverage,
        status: PROPOSAL_TITLE_PREFIX,
      });
    });
    expect(matrix.filter((row) => row.control_id.startsWith(PROPOSAL_CONTROL_REF_PREFIX))).toEqual([]);
  });

  it('edge: the check catches a new clause nobody mapped, and a superseded clause whose replacement is not mapped', () => {
    const matrixKeys = new Set(matrix.map(key));
    const draft = {source_id: 'R4', clause_ref: '18.1'};
    expect(unmappedClauses([...allCatalogs, draft], matrixKeys, supersession)).toEqual(['R4 18.1']);
    const lost = [...supersession.filter((row) => row.clause_ref !== '6'), {source_id: 'R1', clause_ref: '6', current_source_id: 'R1v2', current_clause_ref: '99.9'}];
    expect(unmappedClauses(allCatalogs, matrixKeys, lost)).toEqual(['R1 6']);
  });

  it('edge: a unit test file names its spec test only in an it( or test( title, never by a mention in a comment or another string', () => {
    expect(namesInTitle(`// T06: covered here\nit('a schedule recurs', () => {});`, 'T06')).toBe(false);
    expect(namesInTitle(`const note = 'T06';\nit('a schedule recurs', () => {});`, 'T06')).toBe(false);
    expect(namesInTitle(`it('T06, T11: a schedule recurs', () => {});`, 'T06')).toBe(true);
    expect(namesInTitle(`test.skip("edge, [T06]: the leap day", () => {});`, 'T06')).toBe(true);
  });
});
