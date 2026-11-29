import {describe, expect, it} from 'vitest';
import {GENERATED_SUMMARY_MAX_CHARS, GENERATED_SUMMARY_MIN_SOURCE_CHARS} from '@/lib/constants';
import {extractSummary} from './notice-summary';

/**
 * ADV46 attacks on extractSummary. The contract under test is the code's own: docs/api.md says "its first whole
 * sentences ... A first sentence longer than that is cut at a word and ends with '…'", and the change's own test is
 * named "a first sentence longer than the limit is cut at a word and ends with an ellipsis, so it is never passed off
 * as whole". Fictional text only.
 */

const FILLER = ' Annual contracts keep their price until renewal, then move to the new list price.'.repeat(6);

describe('ADV46 extractSummary: sentence ends', () => {
  it('ADV46-1: "U.S." inside a long first sentence is not its end: the summary must not be the fragment "There is no change for accounts billed in the U.S."', () => {
    const first =
      'There is no change for accounts billed in the U.S. or the EU unless they renew after 1 March 2027, when the Standard plan moves to per-seat pricing and every seat costs 12 EUR a month instead of the flat site fee that is charged today for each office.';
    expect(first.length).toBeGreaterThan(GENERATED_SUMMARY_MAX_CHARS);
    const text = `${first}${FILLER}`;
    expect(text.length).toBeGreaterThanOrEqual(GENERATED_SUMMARY_MIN_SOURCE_CHARS);
    const summary = extractSummary(text)!;
    // The first whole sentence is longer than the limit, so by the contract the summary is a cut that ends with "…".
    expect(summary).not.toBe('There is no change for accounts billed in the U.S.');
    expect(summary.endsWith('…')).toBe(true);
  });

  it.each([
    ['a company suffix', 'Contoso Ltd. moves every Standard plan customer'],
    ['"e.g."', 'Some add-ons, e.g. the archive and the audit export, move'],
    ['"i.e."', 'Legacy seats, i.e. the ones bought before 2024, move'],
    ['a numbered list', 'Changes from 1 March 2027:\n1. Every Standard plan customer moves'],
    ['"No."', 'Price list No. 7 replaces the current list, and every customer moves'],
    ['an ellipsis', 'Prices rise... and every Standard plan customer moves'],
  ])('ADV46-2: %s inside a long first sentence is not taken for its end (the summary is a cut ending with "…", not a fragment passed off as whole)', (_, start) => {
    const first = `${start} to per-seat pricing at renewal, and the price per seat is set by the number of named users in the account on the renewal date, counted across every site, every department and every country the account covers, including the users who are suspended.`;
    expect(first.length).toBeGreaterThan(GENERATED_SUMMARY_MAX_CHARS);
    const summary = extractSummary(`${first}${FILLER}`)!;
    expect(summary.endsWith('…')).toBe(true);
  });

  it('ADV46-2b: a whole first sentence, then "U.S." inside a second one that ends past the limit: the summary is the first sentence alone, not "… Customers billed in the U.S."', () => {
    const first = 'Prices rise 8% on 1 March 2027.';
    const second =
      'Customers billed in the U.S. keep the old price until their next renewal, and every other customer moves to the new list price on the first invoice after 1 March 2027, including customers on monthly plans and customers who pay by invoice.';
    expect(first.length + 1 + second.length).toBeGreaterThan(GENERATED_SUMMARY_MAX_CHARS);
    expect(extractSummary(`${first} ${second}${FILLER}`)).toBe(first);
  });

  it('ADV46-2c: a German ordinal date ("Ab 1. März 2027") is not the end of the first sentence', () => {
    const first =
      'Ab 1. März 2027 wird der Standard-Tarif pro Nutzer statt pro Standort abgerechnet, und der Preis pro Nutzer richtet sich nach der Zahl der benannten Nutzer im Konto am Tag der Verlängerung, gezählt über alle Standorte, Abteilungen und Länder des Kontos.';
    expect(first.length).toBeGreaterThan(GENERATED_SUMMARY_MAX_CHARS);
    const summary = extractSummary(`${first} ${'Bestehende Jahresverträge behalten ihren Preis bis zur Verlängerung. '.repeat(5)}`)!;
    expect(summary).not.toBe('Ab 1.');
    expect(summary.endsWith('…')).toBe(true);
  });
});

describe('ADV46 extractSummary: the cut', () => {
  it('ADV46-3: text without spaces is never cut inside a character: the quote holds no half of a surrogate pair', () => {
    // 239 letters, then an emoji (two UTF-16 code units at 239 and 240), then more text with no spaces.
    const text = `${'a'.repeat(GENERATED_SUMMARY_MAX_CHARS - 1)}😀${'b'.repeat(300)}`;
    const summary = extractSummary(text)!;
    expect(summary.isWellFormed()).toBe(true);
  });

  it('ADV46-4: a notice of exactly the minimum length gets a summary; one character less gets none (the boundary the docs state)', () => {
    const at = `${'Word '.repeat(GENERATED_SUMMARY_MIN_SOURCE_CHARS / 5 - 1)}Last.`;
    expect(at.length).toBe(GENERATED_SUMMARY_MIN_SOURCE_CHARS);
    expect(extractSummary(at)).not.toBeNull();
    expect(extractSummary(at.slice(1))).toBeNull();
  });

  it('ADV46-5: a long text quoted with CRLF line ends keeps the sentence and is a verbatim prefix of the text', () => {
    const text = `Prices change on 1 March 2027.\r\n${FILLER.trim()}\r\n${FILLER.trim()}`;
    const summary = extractSummary(text)!;
    expect(text.startsWith(summary)).toBe(true);
    expect(summary.length).toBeLessThanOrEqual(GENERATED_SUMMARY_MAX_CHARS);
  });

  it('ADV46-6: markup in the text stays as it is (quoted, not interpreted): the quote is a prefix of the text', () => {
    const text = `<b>Prices</b> change on 1 March 2027 for **every** plan.${FILLER}`;
    const summary = extractSummary(text)!;
    expect(summary).toBe('<b>Prices</b> change on 1 March 2027 for **every** plan. Annual contracts keep their price until renewal, then move to the new list price. Annual contracts keep their price until renewal, then move to the new list price.');
  });
});
