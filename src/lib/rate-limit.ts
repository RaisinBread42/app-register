import {isIP} from 'node:net';
import {STACK_CHECK_IPV6_PREFIX_GROUPS} from '@/lib/constants';

/**
 * [90] A fixed-window request counter per key (a visitor's address), kept in this server's memory: at most `limit`
 * requests per key in each `windowMs`. It resets when the server restarts, which is fine for slowing down guessing.
 */

/** At most this many keys are held; when full, the key whose window started longest ago is dropped first. */
export const RATE_LIMIT_MAX_KEYS = 10_000;
const MS_PER_SECOND = 1000;
const IPV6 = 6;
const IPV6_GROUPS = 8;
const IPV6_GROUP_BITS = 16;
const IPV4_MAPPED = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

export type RateLimiter = (key: string, now?: number) => {isAllowed: boolean; retryAfterSeconds: number};

export function createRateLimiter(limit: number, windowMs: number, maxKeys = RATE_LIMIT_MAX_KEYS): RateLimiter {
  // A Map keeps insertion order, and a key is re-inserted when its window starts: the first key is always the oldest.
  const windows = new Map<string, {startedAt: number; count: number}>();
  return (key, now = Date.now()) => {
    let window = windows.get(key);
    if (!window || now - window.startedAt >= windowMs) {
      windows.delete(key);
      if (windows.size >= maxKeys) {
        windows.delete(windows.keys().next().value as string);
      }
      window = {startedAt: now, count: 0};
      windows.set(key, window);
    }
    window.count += 1;
    const retryAfterSeconds = Math.max(1, Math.ceil((window.startedAt + windowMs - now) / MS_PER_SECOND));
    return {isAllowed: window.count <= limit, retryAfterSeconds};
  };
}

/**
 * [90] The visitor's address from X-Forwarded-For: the LAST entry, which the platform's ingress appends. Earlier entries
 * are whatever the client sent, so they are never trusted. Null when the header is missing or empty.
 */
export function visitorAddress(forwardedFor: string | null | undefined): string | null {
  return forwardedFor?.split(',').at(-1)?.trim() || null;
}

/**
 * [91] Who a daily rate limit counts for an address: an IPv4 address itself, and an IPv6 address's /64 network
 * (`2001:db8:1:1::/64`), since one home or server is usually given a whole /64 and can pick any address in it. An
 * IPv4-mapped IPv6 address counts as its IPv4 address.
 */
export function rateLimitKey(address: string): string {
  if (isIP(address) !== IPV6) {
    return address;
  }
  const mapped = IPV4_MAPPED.exec(address);
  if (mapped) {
    return mapped[1];
  }
  const [head, tail] = address.toLowerCase().split('::');
  const groups = (part: string | undefined) => (part ? part.split(':') : []);
  const tailGroups = groups(tail).flatMap((group) => (group.includes('.') ? [group, group] : [group]));
  const zeros = Array<string>(Math.max(0, IPV6_GROUPS - groups(head).length - tailGroups.length)).fill('0');
  const network = [...groups(head), ...zeros, ...tailGroups].slice(0, STACK_CHECK_IPV6_PREFIX_GROUPS);
  return `${network.map((group) => parseInt(group, 16).toString(16)).join(':')}::/${STACK_CHECK_IPV6_PREFIX_GROUPS * IPV6_GROUP_BITS}`;
}
