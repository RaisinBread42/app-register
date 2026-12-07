import {describe, expect, it} from 'vitest';
import {readYarnLockfile as actionReadYarn} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readPnpmLockfile} from './pnpm-lockfile';
import {isLocalVersion} from './package-versions';
import {readYarnLockfile} from './yarn-lockfile';

/**
 * Adversarial: [133] yarn.lock. Two direct runtime dependencies, `alpha` and `beta`; beta needs alpha too, but asks for it
 * with another range ("1.x"), so yarn files it under a second descriptor of the same entry. alpha needs `gamma`.
 * lockfile-graph.ts: "A walk stops at another direct runtime dependency: what that one needs, it brings in itself."
 * So gamma is brought in by alpha only.
 */
const PACKAGE_JSON = JSON.stringify({name: 'demo', dependencies: {alpha: '^1.0.0', beta: '^2.0.0'}});

const CLASSIC = `# yarn lockfile v1


alpha@1.x, alpha@^1.0.0:
  version "1.2.0"
  dependencies:
    gamma "^3.0.0"

beta@^2.0.0:
  version "2.0.0"
  dependencies:
    alpha "1.x"

gamma@^3.0.0:
  version "3.1.0"
`;

const BERRY = `__metadata:
  version: 8
  cacheKey: 10c0

"alpha@npm:1.x, alpha@npm:^1.0.0":
  version: 1.2.0
  resolution: "alpha@npm:1.2.0"
  dependencies:
    gamma: "npm:^3.0.0"
  languageName: node
  linkType: hard

"beta@npm:^2.0.0":
  version: 2.0.0
  resolution: "beta@npm:2.0.0"
  dependencies:
    alpha: "npm:1.x"
  languageName: node
  linkType: hard

"demo@workspace:.":
  version: 0.0.0-use.local
  resolution: "demo@workspace:."
  dependencies:
    alpha: "npm:^1.0.0"
    beta: "npm:^2.0.0"
  languageName: unknown
  linkType: soft

"gamma@npm:^3.0.0":
  version: 3.1.0
  resolution: "gamma@npm:3.1.0"
  languageName: node
  linkType: hard
`;

/** The same project as pnpm 9 writes it: pnpm keys by name@version, so the walk stops at alpha. */
const PNPM = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      alpha:
        specifier: ^1.0.0
        version: 1.2.0
      beta:
        specifier: ^2.0.0
        version: 2.0.0

packages:

  alpha@1.2.0:
    resolution: {integrity: sha512-a}

  beta@2.0.0:
    resolution: {integrity: sha512-b}

  gamma@3.1.0:
    resolution: {integrity: sha512-g}

snapshots:

  alpha@1.2.0:
    dependencies:
      gamma: 3.1.0

  beta@2.0.0:
    dependencies:
      alpha: 1.2.0

  gamma@3.1.0: {}
`;

describe('[133] adversarial: "brought in by" when a direct dependency is reached under another descriptor', () => {
  it('pnpm (baseline): gamma is brought in by alpha only, the walk stops at the direct dependency alpha', () => {
    expect(readPnpmLockfile(PNPM).indirect).toEqual([{name: 'gamma', version: '3.1.0', via: ['alpha'], viaCount: 1, sourceHost: null}]);
  });

  it('classic yarn.lock: gamma is brought in by alpha only', () => {
    expect(readYarnLockfile(CLASSIC, PACKAGE_JSON).indirect).toEqual([{name: 'gamma', version: '3.1.0', via: ['alpha'], viaCount: 1, sourceHost: null}]);
  });

  it('Berry yarn.lock: gamma is brought in by alpha only', () => {
    expect(readYarnLockfile(BERRY, PACKAGE_JSON).indirect).toEqual([{name: 'gamma', version: '3.1.0', via: ['alpha'], viaCount: 1, sourceHost: null}]);
  });

  it('deploy action, classic yarn.lock: gamma is brought in by alpha only', () => {
    expect(actionReadYarn(CLASSIC, PACKAGE_JSON).indirectPackages).toEqual([{ecosystem: 'npm', name: 'gamma', version: '3.1.0', via: ['alpha'], viaCount: 1, sourceHost: null}]);
  });
});

describe('[133] adversarial AC5: a malformed Berry entry is refused, never read in part', () => {
  const broken = BERRY.replace('  dependencies:\n    gamma: "npm:^3.0.0"\n', '  dependencies: gamma\n');

  it('an entry whose dependencies are not a map is refused (it is not a shape yarn writes)', () => {
    expect(() => readYarnLockfile(broken, PACKAGE_JSON)).toThrow(/yarn\.lock/);
  });
});

/**
 * Berry with transparent workspaces (yarn's default): the root asks for a workspace package by a plain range, and yarn
 * files that range beside the `workspace:` descriptor of the same entry, version 0.0.0-use.local (shape from knowledge
 * of the format). AC4: other workspaces are not read; the module's doc: a workspace dependency shows as not checkable.
 */
describe('[133] adversarial AC4: a Berry workspace package asked for by a plain range', () => {
  const pj = JSON.stringify({name: 'demo', workspaces: ['packages/*'], dependencies: {'@demo/ui': '*'}});
  const berry = `__metadata:
  version: 8
  cacheKey: 10c0

"@demo/ui@*, @demo/ui@workspace:packages/ui":
  version: 0.0.0-use.local
  resolution: "@demo/ui@workspace:packages/ui"
  languageName: unknown
  linkType: soft

"demo@workspace:.":
  version: 0.0.0-use.local
  resolution: "demo@workspace:."
  dependencies:
    "@demo/ui": "npm:*"
  languageName: unknown
  linkType: soft
`;

  it('is not a checkable registry package (its version is not 0.0.0-use.local)', () => {
    const [ui] = readYarnLockfile(berry, pj).packages;
    expect(isLocalVersion(ui.currentVersion)).toBe(true);
  });
});
