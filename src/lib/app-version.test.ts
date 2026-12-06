import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {API_HEADER, APP_VERSION_PATH, HTTP_STATUS, NO_STORE} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {appVersion, buildIdFrom} from './app-version';
import {isNewVersion} from './ui/app-version';

/** [149] When a new version is deployed, open pages ask the user to reload. */

describe('[149] the running version', () => {
  it('AC1: GET /api/health/version needs no token and answers the running build id, never cached', async () => {
    const call = await callApi('', 'GET', `${APP_VERSION_PATH}?version=forged`, {key: null});
    expect({status: call.status, body: call.body, cache: call.headers.get(API_HEADER.cacheControl)}).toEqual({
      status: HTTP_STATUS.ok,
      body: {version: appVersion()},
      cache: NO_STORE,
    });
  });

  it('the version is the build id next build wrote, without its line ending', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'build-id-'));
    writeFileSync(path.join(dir, 'BUILD_ID'), 'k3Xb9-build\n');
    expect(buildIdFrom(path.join(dir, 'BUILD_ID'))).toBe('k3Xb9-build');
  });

  it('with no build there is no version, so a page never asks to reload', () => {
    expect(buildIdFrom(path.join(tmpdir(), 'no-such-build', 'BUILD_ID'))).toBe('');
    expect(isNewVersion('', 'k3Xb9-build')).toBe(false);
  });
});

describe('[149] when a page asks to reload', () => {
  it('AC2: a page loaded from one version asks once the server runs another', () => {
    expect(isNewVersion('old-build', 'new-build')).toBe(true);
  });

  it('AC4: the same version, or an answer that is not a version (an error, a redirect, an empty id), never asks', () => {
    expect(isNewVersion('old-build', 'old-build')).toBe(false);
    for (const served of [undefined, null, '', 42, {version: 'new-build'}]) {
      expect(isNewVersion('old-build', served), JSON.stringify(served)).toBe(false);
    }
  });
});
