import {GENERATED_SUMMARY_MAX_CHARS, GENERATED_SUMMARY_MIN_SOURCE_CHARS} from '@/lib/constants';

const SENTENCE_MARK = /[.!?](?=\s|$)/g;
const ELLIPSIS = '…';
/** Words that end with a period without ending a sentence ("Contoso Ltd. moves", "Price list No. 7"). Compared without case. */
const ABBREVIATIONS = new Set(['ltd', 'inc', 'co', 'corp', 'no', 'nr', 'nos', 'mr', 'mrs', 'ms', 'dr', 'st', 'vs', 'etc', 'approx', 'incl', 'excl', 'ca', 'bzw', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec']);
/** A list number or an ordinal ("1. Every", "Ab 1. März"): one or two digits before the period. Years and amounts end sentences. */
const SHORT_NUMBER = /^\d{1,2}$/;
/** What may start the next sentence: a capital letter, a digit, or an opening quote or bracket. */
const SENTENCE_START = /^[\p{Lu}\p{N}"'“‘(\[]/u;

/** Whether the mark at `index` ends a sentence, and not an abbreviation, an initial, a list number or an ellipsis. */
function isSentenceEnd(text: string, index: number): boolean {
  const next = text.slice(index + 1).trimStart();
  if (next !== '' && !SENTENCE_START.test(next)) {
    return false;
  }
  if (text[index] !== '.') {
    return true;
  }
  if (text[index - 1] === '.') {
    return false;
  }
  const word = text.slice(0, index).split(/\s/).at(-1) ?? '';
  return word.length > 1 && !word.includes('.') && !ABBREVIATIONS.has(word.toLowerCase()) && !SHORT_NUMBER.test(word);
}

/** A cut never splits a character made of two code units (an emoji, say). */
function safeCut(text: string, at: number): number {
  const code = text.charCodeAt(at - 1);
  return code >= 0xd800 && code <= 0xdbff ? at - 1 : at;
}

/**
 * [46] A short summary of a long notice, extractive only (D12): the first whole sentences of its source text, quoted
 * exactly as they are, so a person can check it against the text it comes from. Nothing is sent anywhere, and nothing
 * else is read. A notice shorter than GENERATED_SUMMARY_MIN_SOURCE_CHARS gets none (null). When the first whole sentence
 * is longer than the limit, it is cut at a word and ends with an ellipsis, so a fragment is never passed off as whole.
 */
export function extractSummary(sourceText: string): string | null {
  const text = sourceText.trim();
  if (text.length < GENERATED_SUMMARY_MIN_SOURCE_CHARS) {
    return null;
  }
  let end = 0;
  for (const match of text.matchAll(SENTENCE_MARK)) {
    const after = match.index + match[0].length;
    if (after > GENERATED_SUMMARY_MAX_CHARS) {
      break;
    }
    if (isSentenceEnd(text, match.index)) {
      end = after;
    }
  }
  if (end > 0) {
    return text.slice(0, end);
  }
  const space = text.lastIndexOf(' ', GENERATED_SUMMARY_MAX_CHARS);
  return `${text.slice(0, space > 0 ? space : safeCut(text, GENERATED_SUMMARY_MAX_CHARS))}${ELLIPSIS}`;
}
