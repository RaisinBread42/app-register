import {describe, expect, it} from 'vitest';
import {escapeFormula, parseCsv, parseCsvRecords, toCsv, unescapeFormula} from './csv';

/** [39] CSV without a library: RFC 4180 fields, and cells a spreadsheet will never run as formulas. */

describe('csv', () => {
  it('AC4: a cell starting with =, +, -, @, a tab or a carriage return gets a leading apostrophe, and reading it back removes it', () => {
    for (const value of ['=1+1', '+44 20', '-5', '@SUM(A1)', '\tTabbed', '\rReturn']) {
      expect(escapeFormula(value)).toBe(`'${value}`);
      expect(unescapeFormula(escapeFormula(value))).toBe(value);
    }
    expect(escapeFormula('Plain text')).toBe('Plain text');
    expect(unescapeFormula("'quoted on purpose")).toBe("'quoted on purpose");
  });

  it('AC5: a value that really starts with an apostrophe reads back the same, also before a formula character', () => {
    for (const value of ["'quoted on purpose", "'+44 20 7946 0000", "''double"]) {
      expect(unescapeFormula(escapeFormula(value))).toBe(value);
    }
  });

  it('writes and reads back commas, quotes, line breaks and a byte order mark exactly', () => {
    const rows = [['name', 'note'], ['Acme, "Plus"', 'line one\nline two'], ['=risky', '']];
    expect(toCsv(rows).startsWith('\uFEFF')).toBe(true);
    expect(parseCsv(toCsv(rows)).map((row) => row.map(unescapeFormula))).toEqual(rows);
    expect(() => parseCsv('a,"never closed\n')).toThrow(/never closed/);
  });

  it('each record keeps the line it starts on, after quoted line breaks, CRLF and blank lines', () => {
    const records = parseCsvRecords('name,note\r\n"Two\nlines",x\r\n\r\n,\nLast,y');
    expect(records.map(({line, cells}) => [line, cells[0]])).toEqual([
      [1, 'name'],
      [2, 'Two\nlines'],
      [6, 'Last'],
    ]);
  });
});
