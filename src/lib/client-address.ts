import {isIP} from 'node:net';
import {STACK_CHECK_UNKNOWN_ADDRESS} from '@/lib/constants';

/**
 * [91] The visitor's address, for the free stack check's rate limit only (it is never stored, only a salted hash of
 * it). It is the last entry of X-Forwarded-For: the one the platform's proxy appended, which the visitor cannot choose
 * (entries before it are whatever the request already carried). The UI server forwards that one entry when it calls the
 * API. A port is dropped; anything that is not an IP address counts as STACK_CHECK_UNKNOWN_ADDRESS.
 */
export function clientAddress(forwardedFor: string | null): string {
  const last = (forwardedFor ?? '').split(',').at(-1)?.trim() ?? '';
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(last);
  const withPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(last);
  const address = bracketed?.[1] ?? withPort?.[1] ?? last;
  return isIP(address) ? address.toLowerCase() : STACK_CHECK_UNKNOWN_ADDRESS;
}
