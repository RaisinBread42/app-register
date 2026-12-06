import {NO_APP_VERSION} from '@/lib/constants';

/**
 * [149] Whether the server runs a newer version than the page was loaded with. Only a real, different version counts:
 * a page loaded without a version (no build) never asks, and an answer that is not a version (an error page, a
 * sign-in redirect, an empty build id) is ignored.
 */
export function isNewVersion(loaded: string, served: unknown): boolean {
  return loaded !== NO_APP_VERSION && typeof served === 'string' && served !== NO_APP_VERSION && served !== loaded;
}
