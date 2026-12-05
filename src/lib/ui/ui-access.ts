import {API_PATH_PREFIX, PUBLIC_UI_ROUTES, ROUTES, SHARE_TOKEN_PATTERN} from '@/lib/constants';

/**
 * [37] Which requests the UI's proxy lets through without a session: the API (it has its
 * own bearer tokens), signing in and first-run setup, and the static files those pages load.
 */

const NEXT_ASSETS_PREFIX = '/_next/';

/** `/api` and `/api/*` keep their own bearer auth; `/apifoo` is a UI path like any other. */
export function isApiPath(pathname: string): boolean {
  return pathname === API_PATH_PREFIX || pathname.startsWith(`${API_PATH_PREFIX}/`);
}

/** Sign-in, setup, Next's build assets and files from `public/` (a last segment with a dot, such as favicon.ico). */
export function isOpenUiPath(pathname: string): boolean {
  const last = pathname.split('/').at(-1) ?? '';
  return PUBLIC_UI_ROUTES.includes(pathname) || pathname.startsWith(NEXT_ASSETS_PREFIX) || last.includes('.');
}

/** One path segment: a share token, never a nested path. */
const TOKEN_SEGMENT = /^[A-Za-z0-9_-]+$/;

/** [91] The free stack check and a shared result (`/check/r/:token`): public pages. `/check/keep` and anything deeper are not. */
export function isPublicCheckPath(pathname: string): boolean {
  if (pathname === ROUTES.check) {
    return true;
  }
  const prefix = `${ROUTES.checkResult}/`;
  return pathname.startsWith(prefix) && TOKEN_SEGMENT.test(pathname.slice(prefix.length));
}

/**
 * [90] A read-only share page, `/share/<token>`, and nothing else under it: the token is one well-formed path segment.
 * The page itself checks the token; anything here that is not one is left to the sign-in gate.
 */
export function isSharePath(pathname: string): boolean {
  const prefix = `${ROUTES.share}/`;
  return pathname.startsWith(prefix) && SHARE_TOKEN_PATTERN.test(pathname.slice(prefix.length));
}

/** Any host: the check only asks whether a value stays on it. */
const THIS_SITE = 'http://this-site.invalid';

/**
 * Where to go after signing in: only a path on this site (never `//host` or a full URL), else home.
 * It is checked as the browser reads it (the URL parser drops tabs and newlines and reads `\\` as `/`),
 * and the path is returned as that parser wrote it.
 */
export function safeNextPath(value: string | null | undefined, home: string): string {
  if (!value?.startsWith('/')) {
    return home;
  }
  const url = new URL(value, THIS_SITE);
  const path = `${url.pathname}${url.search}${url.hash}`;
  return url.origin === THIS_SITE && !path.startsWith('//') ? path : home;
}
