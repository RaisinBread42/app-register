import {HTTPS_PROTOCOL} from '@/lib/constants';
import {isIsoDateOnly} from '@/lib/notice-alerts';
import {ValidationError} from './errors';

/** Optional text from a JSON body: trimmed, empty becomes null, non-strings are a 400. */
export function optionalText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  // Postgres text cannot hold a NUL character; refuse it here rather than fail in the DB.
  if (typeof value !== 'string' || value.includes('\u0000')) {
    throw new ValidationError(`Invalid ${label}`);
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function requiredText(value: unknown, label: string): string {
  const text = optionalText(value, label);
  if (!text) {
    throw new ValidationError(`${label[0].toUpperCase()}${label.slice(1)} is required`);
  }
  return text;
}

/** The text, or a 400 when it is longer than `max` characters. */
export function atMost(text: string, max: number, label: string): string {
  if (text.length > max) {
    throw new ValidationError(`${label[0].toUpperCase()}${label.slice(1)} is longer than ${max} characters`);
  }
  return text;
}

/** Optional calendar date as YYYY-MM-DD. */
export function optionalDate(value: unknown, label: string): string | null {
  const text = optionalText(value, label);
  if (text && !isIsoDateOnly(text)) {
    throw new ValidationError(`Invalid ${label}: ${text}`);
  }
  return text;
}

/** True for a JSON object: not null, not a list. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A query parameter that usually carries a secret (access_token, api_key, sig, password, …): such a link would show it on the page. */
const SECRET_PARAMETER = /token|secret|passw|signature|^sig$|key|auth|credential/i;

/**
 * An optional https URL, stored exactly as typed (trimmed): it is shown as a link, so no other
 * scheme gets through, and a user name or token in it is refused rather than shown on the page.
 */
export function optionalHttpsUrl(value: unknown, label: string, max: number): string | null {
  const text = optionalText(value, label);
  if (text === null) {
    return null;
  }
  const name = `${label[0].toUpperCase()}${label.slice(1)}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ValidationError(`${name} must be a full https:// address`);
  }
  if (url.protocol !== HTTPS_PROTOCOL || text.length > max) {
    throw new ValidationError(`${name} must be an https:// address of at most ${max} characters`);
  }
  if (url.username || url.password || [...url.searchParams.keys()].some((key) => SECRET_PARAMETER.test(key))) {
    throw new ValidationError(`${name} must not contain a user name, password or token`);
  }
  return text;
}
