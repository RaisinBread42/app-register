/**
 * [39] CSV (RFC 4180) without a library: fields separated by commas, quoted with double quotes when they
 * hold a comma, a quote or a line break, and a quote inside a quoted field doubled. Lines end with CRLF or LF.
 * Nothing read is ever run: every field is plain text.
 */

const QUOTE = '"';
const SEPARATOR = ',';
const LINE_FEED = '\n';
const CARRIAGE_RETURN = '\r';
const BYTE_ORDER_MARK = '﻿';

/** Characters a spreadsheet would read as the start of a formula; such a cell is exported with a leading quote. */
const FORMULA_START = ['=', '+', '-', '@', '\t', '\r'];
const FORMULA_ESCAPE = "'";

/** One record of a CSV text and the line of the file it starts on (a quoted field may span several lines). */
export type CsvLine = {line: number; cells: string[]};

/** The records of a CSV text, each with the line it starts on; blank lines are dropped. A field left open is an error. */
export function parseCsvRecords(text: string): CsvLine[] {
  const source = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
  const records: CsvLine[] = [];
  let row: string[] = [];
  let field = '';
  let isQuoted = false;
  let line = 1;
  let start = 1;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === LINE_FEED) {
      line++;
    }
    if (isQuoted) {
      if (char === QUOTE && source[index + 1] === QUOTE) {
        field += QUOTE;
        index++;
      } else if (char === QUOTE) {
        isQuoted = false;
      } else {
        field += char;
      }
    } else if (char === QUOTE && field === '') {
      isQuoted = true;
    } else if (char === SEPARATOR) {
      row.push(field);
      field = '';
    } else if (char === LINE_FEED || char === CARRIAGE_RETURN) {
      if (char === CARRIAGE_RETURN && source[index + 1] === LINE_FEED) {
        index++;
        line++;
      } else if (char === CARRIAGE_RETURN) {
        line++;
      }
      row.push(field);
      records.push({line: start, cells: row});
      row = [];
      field = '';
      start = line;
    } else {
      field += char;
    }
  }
  if (isQuoted) {
    throw new Error('A quoted field is never closed');
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    records.push({line: start, cells: row});
  }
  return records.filter((record) => record.cells.some((cell) => cell.trim() !== ''));
}

/** The rows of a CSV text: a list of fields per record; blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  return parseCsvRecords(text).map((record) => record.cells);
}

/**
 * A cell a spreadsheet will show as text, never run as a formula (spec §9). A value that already starts with an
 * apostrophe gets one more, so reading it back gives the same value.
 */
export function escapeFormula(value: string): string {
  return value.startsWith(FORMULA_ESCAPE) || FORMULA_START.some((start) => value.startsWith(start)) ? `${FORMULA_ESCAPE}${value}` : value;
}

/** The reverse of escapeFormula: a leading apostrophe before a formula character or another apostrophe is removed. */
export function unescapeFormula(value: string): string {
  const next = value.slice(FORMULA_ESCAPE.length, FORMULA_ESCAPE.length + 1);
  return value.startsWith(FORMULA_ESCAPE) && (next === FORMULA_ESCAPE || FORMULA_START.includes(next)) ? value.slice(FORMULA_ESCAPE.length) : value;
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `${QUOTE}${value.replaceAll(QUOTE, QUOTE + QUOTE)}${QUOTE}` : value;
}

/**
 * One CSV record with a trailing CRLF; every cell escaped against formulas, then quoted when it needs to be.
 * [55] Used when streaming rows into a file a batch at a time (no BOM — call `csvBom` once at the start).
 */
export function toCsvRow(cells: string[]): string {
  return cells.map((cell) => quote(escapeFormula(cell))).join(SEPARATOR) + '\r\n';
}

/** UTF-8 byte order mark so a spreadsheet opens a streamed CSV as UTF-8 (parseCsv drops it again). */
export function csvBom(): string {
  return BYTE_ORDER_MARK;
}

/**
 * Rows as CSV text with CRLF line ends; every cell escaped against formulas, then quoted when it needs to be. It
 * starts with a byte order mark, so a spreadsheet opens it as UTF-8 (parseCsv drops it again).
 */
export function toCsv(rows: string[][]): string {
  return BYTE_ORDER_MARK + rows.map((row) => row.map((cell) => quote(escapeFormula(cell))).join(SEPARATOR)).join('\r\n') + '\r\n';
}
