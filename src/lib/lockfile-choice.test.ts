import {describe, expect, it} from 'vitest';
import {BUN_BINARY_LOCKFILE, GITHUB_API_URL, MANIFEST_FILE} from '@/lib/constants';
import {readAzureRepository} from './azure-devops';
import {readRepository} from './github';

/**
 * [132] Which package file a repository read takes when there are several: package.json's packageManager decides,
 * else the only lockfile, else the one changed most recently (and the others are named for the tab's warning).
 */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const PNPM_LOCK = "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      next:\n        specifier: ^15.5.9\n        version: 15.5.9\nsnapshots:\n  next@15.5.9: {}\n";
const NPM_LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {next: '^15.5.7'}}, 'node_modules/next': {version: '15.5.7'}}});

type Repo = {files: Partial<Record<string, string>>; changed?: Partial<Record<string, string>>};

/** A fake GitHub holding `files` at the root of main, each last changed at `changed`; it records the paths asked for. */
function github({files, changed = {}}: Repo) {
  const asked: string[] = [];
  const send = (async (input: string | URL) => {
    const path = String(input).replace(GITHUB_API_URL, '');
    asked.push(path);
    if (path === '/repos/octo-org/portal') return Response.json({default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z', archived: false});
    const content = /^\/repos\/octo-org\/portal\/contents\/([^?]+)\?ref=main$/.exec(path);
    if (content && files[content[1]] !== undefined) return new Response(files[content[1]]);
    const commits = /^\/repos\/octo-org\/portal\/commits\?path=([^&]+)&sha=main&per_page=1$/.exec(path);
    if (commits && changed[commits[1]]) return Response.json([{commit: {committer: {date: changed[commits[1]]}}}]);
    return Response.json({message: 'Not Found'}, {status: 404});
  }) as typeof fetch;
  return {send, asked};
}

const read = async (repo: Repo) => (await readRepository('octo-org', 'portal', TOKEN, github(repo).send)).manifest;

describe('[132] choosing a lockfile when a repository has several', () => {
  it('AC2: packageManager decides; with no field the only lockfile is read; with both, the most recently changed, naming the other', async () => {
    const both = {[MANIFEST_FILE.npmLockfile]: NPM_LOCK, [MANIFEST_FILE.pnpmLockfile]: PNPM_LOCK};
    const pnpmProject = JSON.stringify({packageManager: 'pnpm@9.15.0+sha512.abc'});
    const npmProject = JSON.stringify({packageManager: 'npm@10.9.0'});

    expect(await read({files: {...both, [MANIFEST_FILE.packageJson]: pnpmProject}})).toMatchObject({file: MANIFEST_FILE.pnpmLockfile, otherLockfiles: []});
    expect(await read({files: {...both, [MANIFEST_FILE.packageJson]: npmProject}})).toMatchObject({file: MANIFEST_FILE.npmLockfile, otherLockfiles: []});
    expect(await read({files: {[MANIFEST_FILE.pnpmLockfile]: PNPM_LOCK, [MANIFEST_FILE.packageJson]: '{}'}})).toMatchObject({file: MANIFEST_FILE.pnpmLockfile, otherLockfiles: []});

    // FutureMe's case: an old package-lock.json left behind, pnpm-lock.yaml changed since.
    const stale = {files: both, changed: {[MANIFEST_FILE.npmLockfile]: '2026-03-02T09:00:00Z', [MANIFEST_FILE.pnpmLockfile]: '2026-12-04T16:20:00Z'}};
    expect(await read(stale)).toMatchObject({file: MANIFEST_FILE.pnpmLockfile, text: PNPM_LOCK, otherLockfiles: [MANIFEST_FILE.npmLockfile]});
  });

  it('[133] AC3: packageManager yarn@… reads yarn.lock with package.json beside it; with two lockfiles and no field, the newer one', async () => {
    const yarn = '# yarn lockfile v1\n';
    const packageJson = JSON.stringify({packageManager: 'yarn@4.5.3'});
    expect(await read({files: {[MANIFEST_FILE.npmLockfile]: NPM_LOCK, [MANIFEST_FILE.yarnLockfile]: yarn, [MANIFEST_FILE.packageJson]: packageJson}})).toEqual({
      file: MANIFEST_FILE.yarnLockfile,
      text: yarn,
      otherLockfiles: [],
      packageJson,
      hasBinaryLockfile: false,
    });
    const stale = {files: {[MANIFEST_FILE.npmLockfile]: NPM_LOCK, [MANIFEST_FILE.yarnLockfile]: yarn}, changed: {[MANIFEST_FILE.npmLockfile]: '2026-11-30T09:00:00Z', [MANIFEST_FILE.yarnLockfile]: '2026-12-05T09:00:00Z'}};
    expect(await read(stale)).toMatchObject({file: MANIFEST_FILE.yarnLockfile, otherLockfiles: [MANIFEST_FILE.npmLockfile]});
  });

  it('[134] AC1 and AC3: npm-shrinkwrap.json wins over package-lock.json, as npm does; bun@… reads bun.lock; a bun.lockb is noticed, never read', async () => {
    const shrinkwrap = NPM_LOCK.replace('15.5.7', '15.5.9');
    expect(await read({files: {[MANIFEST_FILE.npmLockfile]: NPM_LOCK, [MANIFEST_FILE.npmShrinkwrap]: shrinkwrap}})).toMatchObject({file: MANIFEST_FILE.npmShrinkwrap, text: shrinkwrap, otherLockfiles: []});
    const npmProject = JSON.stringify({packageManager: 'npm@10.9.0'});
    expect(await read({files: {[MANIFEST_FILE.npmLockfile]: NPM_LOCK, [MANIFEST_FILE.npmShrinkwrap]: shrinkwrap, [MANIFEST_FILE.packageJson]: npmProject}})).toMatchObject({file: MANIFEST_FILE.npmShrinkwrap});
    const bun = '{\n  "lockfileVersion": 1,\n  "workspaces": {"": {}},\n}';
    const bunProject = JSON.stringify({packageManager: 'bun@1.2.20'});
    expect(await read({files: {[MANIFEST_FILE.npmLockfile]: NPM_LOCK, [MANIFEST_FILE.bunLockfile]: bun, [MANIFEST_FILE.packageJson]: bunProject}})).toMatchObject({file: MANIFEST_FILE.bunLockfile, otherLockfiles: []});
    const binaryOnly = await read({files: {[BUN_BINARY_LOCKFILE]: '#!/usr/bin/env bun', [MANIFEST_FILE.packageJson]: '{"dependencies":{}}'}});
    expect(binaryOnly).toMatchObject({file: MANIFEST_FILE.packageJson, hasBinaryLockfile: true});
    expect(binaryOnly?.text).not.toContain('#!/usr/bin/env bun');
    // Beside a stale package-lock.json, the bun.lockb still gets its advice.
    expect(await read({files: {[BUN_BINARY_LOCKFILE]: '#!/usr/bin/env bun', [MANIFEST_FILE.npmLockfile]: NPM_LOCK}})).toMatchObject({file: MANIFEST_FILE.npmLockfile, hasBinaryLockfile: true});
  });

  it('edge: commit dates only are asked for when there are several lockfiles and no packageManager', async () => {
    const fake = github({files: {[MANIFEST_FILE.pnpmLockfile]: PNPM_LOCK, [MANIFEST_FILE.packageJson]: '{"name":"portal"}'}});
    await readRepository('octo-org', 'portal', TOKEN, fake.send);
    expect(fake.asked.some((path) => path.includes('/commits?'))).toBe(false);
  });

  it('AC1: an Azure DevOps repository with only pnpm-lock.yaml is read from it', async () => {
    const send = (async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/_apis/git/repositories/portal-web')) return Response.json({defaultBranch: 'refs/heads/main', isDisabled: false});
      if (url.pathname.endsWith('/pushes')) return Response.json({value: [{date: '2026-12-01T10:00:00Z'}]});
      if (url.pathname.endsWith('/items') && url.searchParams.get('path') === `/${MANIFEST_FILE.pnpmLockfile}`) return new Response(PNPM_LOCK);
      return Response.json({message: 'Not found'}, {status: 404});
    }) as typeof fetch;
    const {manifest} = await readAzureRepository('contoso', 'Portal', 'portal-web', 'fictional-pat', send);
    expect(manifest).toMatchObject({file: MANIFEST_FILE.pnpmLockfile, text: PNPM_LOCK, otherLockfiles: []});
  });
});
