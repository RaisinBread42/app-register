import {describe, expect, it} from 'vitest';
import {GENERATED_SUMMARY_MAX_CHARS, GENERATED_SUMMARY_MIN_SOURCE_CHARS} from '@/lib/constants';
import {extractSummary} from './notice-summary';

/** [46] Extractive summaries (D12): the first sentences, quoted as they are. Fictional text only. */

const SENTENCE = 'The supplier moves the Standard plan to per-seat pricing from 1 March 2027.';
const long = (start: string) => `${start} ${'Existing contracts keep their price until renewal. '.repeat(12)}`.trim();

describe('[46] extractSummary', () => {
  it('AC1: a long text gets its first whole sentences, word for word, within the limit; it is a quote of the start of the text', () => {
    const text = long(`${SENTENCE} Customers on annual plans are moved at renewal.`);
    const summary = extractSummary(text)!;
    expect(text.startsWith(summary)).toBe(true);
    expect(summary.length).toBeLessThanOrEqual(GENERATED_SUMMARY_MAX_CHARS);
    expect(summary).toMatch(/^The supplier moves .*renewal\.$/);
  });

  it('a short text gets no summary: there is nothing to shorten', () => {
    expect(extractSummary('x'.repeat(GENERATED_SUMMARY_MIN_SOURCE_CHARS - 1))).toBeNull();
    expect(extractSummary(`   ${SENTENCE}   `)).toBeNull();
  });

  it('a first sentence longer than the limit is cut at a word and ends with an ellipsis, so it is never passed off as whole', () => {
    const summary = extractSummary(`${'Lorem ipsum dolor sit amet '.repeat(30)}end.`)!;
    expect(summary.endsWith('…')).toBe(true);
    expect(summary.length).toBeLessThanOrEqual(GENERATED_SUMMARY_MAX_CHARS + 1);
    expect(summary).not.toMatch(/\s…$/);
  });

  it('a decimal or version number is not taken for the end of a sentence', () => {
    const summary = extractSummary(long('Node.js 18.20 reaches end of support on 30 April 2025. Upgrade to 22.'))!;
    expect(summary.startsWith('Node.js 18.20 reaches end of support on 30 April 2025.')).toBe(true);
  });
});
