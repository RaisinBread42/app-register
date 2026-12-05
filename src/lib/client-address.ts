import {isIP} from 'node:net';
import {STACK_CHECK_IPV6_PREFIX_GROUPS, STACK_CHECK_UNKNOWN_ADDRESS} from '@/lib/constants';

const IPV6 = 6;
const IPV6_GROUPS = 8;
const IPV6_GROUP_BITS = 16;
const IPV4_MAPPED = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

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

/**
 * Who the rate limit counts for an address: an IPv4 address itself, and an IPv6 address's /64 network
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
