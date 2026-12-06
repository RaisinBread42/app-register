import {unstable_isUnrecognizedActionError} from 'next/navigation';

/**
 * [148] A page left open across a deploy still names the save it was built with; the new version no longer has it, so
 * the save fails before it reaches the API and nothing is saved. Reloading the page is the only fix, so that is what is said.
 */
export const STALE_VERSION_COPY = {
  title: 'App Register was updated',
  message: 'App Register was updated while this page was open. Reload the page, then try again.',
  reload: 'Reload the page',
} as const;

/** True when the page is from an older version of App Register than the server's. */
export function isFromOlderVersion(error: unknown): boolean {
  return unstable_isUnrecognizedActionError(error);
}

/** What a form shows when its save fails because the page is out of date. Any other failure is thrown on, as before. */
export function staleVersionMessageOrThrow(error: unknown): string {
  if (isFromOlderVersion(error)) {
    return STALE_VERSION_COPY.message;
  }
  throw error;
}
