import {describe, expect, it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {readPnpmLockfile as actionRead} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readPackages} from './dependency-import';

/** [132] Adversarial cases for the pnpm-lock.yaml reading (server and deploy action). Fictional packages only. */

/** foo (runtime) needs typescript at run time; the root also lists typescript as a dev dependency, same version. */
const V9_DEV_SHARED = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      foo:
        specifier: ^1.0.0
        version: 1.0.0
    devDependencies:
      typescript:
        specifier: ^5.0.0
        version: 5.0.0

packages:

  foo@1.0.0:
    resolution: {integrity: sha512-foo}

  typescript@5.0.0:
    resolution: {integrity: sha512-ts}

snapshots:

  foo@1.0.0:
    dependencies:
      typescript: 5.0.0

  typescript@5.0.0: {}
`;

/** The same project as npm writes it: package-lock.json v3. */
const NPM_DEV_SHARED = JSON.stringify({
  name: 'app',
  lockfileVersion: 3,
  packages: {
    '': {name: 'app', dependencies: {foo: '^1.0.0'}, devDependencies: {typescript: '^5.0.0'}},
    'node_modules/foo': {version: '1.0.0', dependencies: {typescript: '^5.0.0'}},
    'node_modules/typescript': {version: '5.0.0'},
  },
});

/** A direct dependency installed from a tarball whose URL holds a scoped path, as pnpm 9 keys it: name@url. */
const V9_TARBALL = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      '@acme/widgets':
        specifier: https://registry.example.com/@acme/widgets/-/widgets-1.0.0.tgz
        version: https://registry.example.com/@acme/widgets/-/widgets-1.0.0.tgz
      react:
        specifier: ^19.0.0
        version: 19.0.0

packages:

  '@acme/widgets@https://registry.example.com/@acme/widgets/-/widgets-1.0.0.tgz':
    resolution: {tarball: https://registry.example.com/@acme/widgets/-/widgets-1.0.0.tgz}
    version: 1.0.0

  react@19.0.0:
    resolution: {integrity: sha512-react}

snapshots:

  '@acme/widgets@https://registry.example.com/@acme/widgets/-/widgets-1.0.0.tgz': {}

  react@19.0.0: {}
`;

/** A direct dependency from a private git host over ssh, as pnpm 9 keys it: name@git+ssh://git@host/...#sha. */
const V9_GIT_SSH = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      internal-ui:
        specifier: git+ssh://git@github.com/acme/internal-ui.git
        version: git+ssh://git@github.com/acme/internal-ui.git#0123456789abcdef0123456789abcdef01234567
      react:
        specifier: ^19.0.0
        version: 19.0.0

packages:

  internal-ui@git+ssh://git@github.com/acme/internal-ui.git#0123456789abcdef0123456789abcdef01234567:
    resolution: {commit: 0123456789abcdef0123456789abcdef01234567, repo: git@github.com:acme/internal-ui.git, type: git}
    version: 1.4.0

  react@19.0.0:
    resolution: {integrity: sha512-react}

snapshots:

  internal-ui@git+ssh://git@github.com/acme/internal-ui.git#0123456789abcdef0123456789abcdef01234567: {}

  react@19.0.0: {}
`;

/** A malformed file: its "dependencies" list is not a mapping; the optional one is fine. */
const V9_BROKEN_SECTION = `lockfileVersion: '9.0'

importers:

  .:
    dependencies: broken
    optionalDependencies:
      native-blur:
        specifier: 1.2.0
        version: 1.2.0

packages:

  native-blur@1.2.0:
    resolution: {integrity: sha512-blur}

snapshots:

  native-blur@1.2.0:
    optional: true
`;

describe('[132] pnpm-lock.yaml, adversarial', () => {
  it('AC1 (as [130] does for npm): a package a runtime dependency needs is an indirect runtime package even when the root also lists it as a dev dependency', () => {
    const npm = readPackages(NPM_DEV_SHARED).indirect!.map(({name, version}) => `${name}@${version}`);
    const pnpm = readPackages(V9_DEV_SHARED).indirect!.map(({name, version}) => `${name}@${version}`);
    // [130]'s own contract (lockfile-tree.ts): "a package listed in devDependencies that a runtime package needs ... is an indirect package".
    expect(npm).toEqual(['typescript@5.0.0']);
    expect(pnpm).toEqual(npm);
  });

  it('a direct dependency from a tarball URL with a scoped path is read, not refused as undescribed', () => {
    const names = readPackages(V9_TARBALL).packages.map((item) => item.name);
    expect(names).toContain('react');
    expect(names).toContain('@acme/widgets');
  });

  it('a direct dependency from a git+ssh URL (git@host) is read, not refused as undescribed', () => {
    const names = readPackages(V9_GIT_SSH).packages.map((item) => item.name);
    expect(names).toContain('react');
    expect(names).toContain('internal-ui');
  });

  it('AC5: the deploy action refuses a malformed dependencies list whole, as App Register does, never sending a partial list', () => {
    expect(() => readPackages(V9_BROKEN_SECTION)).toThrow(/pnpm-lock\.yaml \(format 9\.0\)/);
    expect(() => actionRead(V9_BROKEN_SECTION)).toThrow(/pnpm-lock\.yaml/);
  });

  // Decided ([132], under the handover's authority to settle review findings): in a shallow checkout git cannot tell which
  // lockfile changed last, and a production report from the wrong one would rewrite the register, so the action stops
  // and says what to set rather than guess.
  it('AC2: in a default CI checkout (shallow, one commit), the deploy action cannot tell which lockfile changed last, so it stops and says what to set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pnpm-choice-'));
    const origin = join(dir, 'origin');
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, {cwd, stdio: 'pipe', encoding: 'utf8'});
    execFileSync('mkdir', [origin]);
    git(origin, 'init', '-q');
    git(origin, 'config', 'user.email', 'ci@example.com');
    git(origin, 'config', 'user.name', 'CI');
    writeFileSync(join(origin, 'package.json'), '{"name":"app"}');
    writeFileSync(join(origin, 'package-lock.json'), '{}');
    git(origin, 'add', '.');
    git(origin, 'commit', '-q', '-m', 'npm', '--date', '2026-01-01T00:00:00Z');
    writeFileSync(join(origin, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    git(origin, 'add', '.');
    execFileSync('git', ['commit', '-q', '-m', 'pnpm'], {cwd: origin, env: {...process.env, GIT_COMMITTER_DATE: '2026-06-01T00:00:00Z'}});
    // actions/checkout and Azure Pipelines fetch one commit by default.
    git(dir, 'clone', '-q', '--depth', '1', `file://${origin}`, 'checkout');
    const action = resolve('.github/actions/deploy-report/deploy-report.mjs');
    const script = `import {chooseLockfile} from ${JSON.stringify(action)}; try { console.log(chooseLockfile()); } catch (e) { console.log('THREW: ' + e.message); }`;
    const chosen = execFileSync('node', ['--input-type=module', '-e', script], {cwd: join(dir, 'checkout'), encoding: 'utf8'}).trim();
    expect(chosen).toMatch(/^THREW: .*shallow checkout.*"packageManager" in package\.json, the action's lockfile input, or fetch-depth: 0/);
  });
});
