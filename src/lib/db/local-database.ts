import {LOCAL_DATABASE_HOSTS} from '@/lib/constants';

/** [107] Whether a database URL points at this machine: the scripts that write fictional data refuse any other host. */
export function isLocalDatabaseUrl(url: string): boolean {
  return LOCAL_DATABASE_HOSTS.includes(new URL(url).hostname.replace(/^\[|\]$/g, ''));
}
