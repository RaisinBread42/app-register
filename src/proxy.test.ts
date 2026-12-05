import {NextRequest} from 'next/server';
import {describe, expect, it} from 'vitest';
import {ROUTES, SESSION_COOKIE} from '@/lib/constants';
import {safeNextPath} from '@/lib/ui/ui-access';
import {proxy} from './proxy';

/** [37] The UI's gate: a session cookie, or sign in first. */

function visit(path: string, cookie?: string) {
  const headers = cookie ? {cookie} : undefined;
  return proxy(new NextRequest(`http://register.test${path}`, {headers}));
}

/** A response the proxy lets through to the page carries Next's "continue" marker. */
const passedThrough = (response: Response) => response.headers.get('x-middleware-next') === '1';

describe('UI sign-in gate', () => {
  it('a UI page without a session cookie sends the browser to sign in, and back to the page afterwards', () => {
    const response = visit('/applications?kind=saas');
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get('location')!);
    expect(location.pathname).toBe(ROUTES.signIn);
    expect(location.searchParams.get('next')).toBe('/applications?kind=saas');
  });

  it('a request with a session cookie goes through; whether the session is still valid is the API’s call', () => {
    expect(passedThrough(visit('/notices', `${SESSION_COOKIE}=ars_anything`))).toBe(true);
    expect(passedThrough(visit('/notices', `${SESSION_COOKIE}=`))).toBe(false);
  });

  it('sign-in, setup, the API and static files are open without a session; a look-alike path is not', () => {
    for (const path of [ROUTES.signIn, ROUTES.setup, '/api/apps', '/api', '/_next/static/chunk.js', '/favicon.ico']) {
      expect(passedThrough(visit(path)), path).toBe(true);
    }
    for (const path of ['/apifoo', '/sign-in-now', '/setup/extra', '/']) {
      expect(passedThrough(visit(path)), path).toBe(false);
    }
  });

  it('[91] the free stack check and a shared result are public; keeping a result needs sign-in first, then comes back', () => {
    for (const path of [ROUTES.check, `${ROUTES.checkResult}/Zq3_kX-9`]) {
      expect(passedThrough(visit(path)), path).toBe(true);
    }
    for (const path of [`${ROUTES.checkResult}/a/b`, `${ROUTES.checkResult}/`, '/checkout', '/check/other']) {
      expect(passedThrough(visit(path)), path).toBe(false);
    }
    const keep = visit(`${ROUTES.checkKeep}?result=Zq3_kX-9`);
    expect(new URL(keep.headers.get('location')!).searchParams.get('next')).toBe(`${ROUTES.checkKeep}?result=Zq3_kX-9`);
  });

  it('[90] AC2: a share page opens signed out, for that path only; anything else under /share still needs sign-in', () => {
    const token = 'a'.repeat(43);
    expect(passedThrough(visit(`${ROUTES.share}/${token}`))).toBe(true);
    for (const path of [ROUTES.share, `${ROUTES.share}/`, `${ROUTES.share}/${token}/more`, `${ROUTES.share}/short`, `/sharex/${token}`, `/settings/${token}`]) {
      expect(passedThrough(visit(path)), path).toBe(false);
    }
  });

  it('sign-in only returns to a path on this site, never to another host', () => {
    expect(safeNextPath('/notices?status=open', ROUTES.home)).toBe('/notices?status=open');
    for (const value of ['https://evil.example', '//evil.example/x', '/\\evil.example', '', null, undefined]) {
      expect(safeNextPath(value, ROUTES.home), String(value)).toBe(ROUTES.home);
    }
  });
});
