import {NextResponse, type NextRequest} from 'next/server';
import {ROUTES, SESSION_COOKIE, UI_QUERY} from '@/lib/constants';
import {isApiPath, isOpenUiPath, isPublicCheckPath, isSharePath} from '@/lib/ui/ui-access';

/**
 * [37] Every UI route needs a signed-in session: without the session cookie, the browser
 * is sent to sign in and comes back afterwards. Whether the session is still valid is
 * checked by the API on the first call the page makes; an ended one lands on sign-in too.
 * `/api/*` is left alone: it has its own bearer tokens. [90] A share page (`/share/<token>`) opens signed out: it shows
 * only the read-only summary its token allows.
 * [91] The free stack check (`/check`) and its shared results (`/check/r/:token`) are public pages; keeping a result
 * (`/check/keep`) is not, so a visitor signs in (or up) first and comes back to it.
 */
export function proxy(request: NextRequest): NextResponse {
  const {pathname, search} = request.nextUrl;
  const isPublic = isApiPath(pathname) || isOpenUiPath(pathname) || isSharePath(pathname) || isPublicCheckPath(pathname);
  if (isPublic || request.cookies.get(SESSION_COOKIE)?.value) {
    return NextResponse.next();
  }
  const signIn = new URL(ROUTES.signIn, request.url);
  signIn.searchParams.set(UI_QUERY.next, `${pathname}${search}`);
  return NextResponse.redirect(signIn);
}
