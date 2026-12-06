import {describe, expect, it} from 'vitest';
import {parseCsv} from '@/lib/csv';
import {IGNORED_COLUMN, guessMapping, remapColumns} from './cima-assets';

/** [96] AC3: the import's column mapping, done before the dry run. */
describe('[96] asset import column mapping', () => {
  it('AC3: a column is renamed as the person maps it and a column left out is dropped, keeping every cell, a formula cell included', () => {
    const file = ['System,Owner email,Internal note,RTO', '"Shell Ledger, v2",rowan@example.test,keep out,=1+1', "Tide Drive,rowan@example.test,,'=SUM(A1)"].join('\n');
    const mapping = guessMapping(['System', 'Owner email', 'Internal note', 'RTO']);
    expect(mapping).toEqual([IGNORED_COLUMN, IGNORED_COLUMN, IGNORED_COLUMN, IGNORED_COLUMN]);
    const remapped = remapColumns(file, ['name', 'owner_email', IGNORED_COLUMN, 'rto_hours']);
    // The server reads the cells back as the original file gave them: escaped once against formulas.
    expect(parseCsv(remapped)).toEqual([
      ['name', 'owner_email', 'rto_hours'],
      ['Shell Ledger, v2', 'rowan@example.test', "'=1+1"],
      ['Tide Drive', 'rowan@example.test', "'=SUM(A1)"],
    ]);
    expect(guessMapping([' Name ', 'business_function'])).toEqual(['name', 'business_function']);
  });
});
