import {describe, expect, it} from 'vitest';
import {readYarnLockfile as actionReadYarn} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readYarnLockfile} from './yarn-lockfile';

/**
 * Round 2 of [133]: graph keys are one per entry (its first descriptor). Classic refuses a descriptor listed twice
 * ("lists X twice"); AC5 says a malformed file is refused, never read in part.
 */
const PACKAGE_JSON = JSON.stringify({name: 'demo', dependencies: {alpha: '^1.0.0', beta: '^2.0.0'}});

/** Two Berry entries both claim `alpha@npm:^1.0.0`: the second silently takes it over from the first. */
const BERRY_DUPLICATE = `__metadata:
  version: 8
  cacheKey: 10c0

"alpha@npm:^1.0.0, alpha@npm:1.x":
  version: 1.2.0
  resolution: "alpha@npm:1.2.0"
  dependencies:
    gamma: "npm:^3.0.0"
  languageName: node
  linkType: hard

"alpha@npm:2.0.0, alpha@npm:^1.0.0":
  version: 2.0.0
  resolution: "alpha@npm:2.0.0"
  languageName: node
  linkType: hard

"beta@npm:^2.0.0":
  version: 2.0.0
  resolution: "beta@npm:2.0.0"
  dependencies:
    alpha: "npm:1.x"
  languageName: node
  linkType: hard

"gamma@npm:^3.0.0":
  version: 3.1.0
  resolution: "gamma@npm:3.1.0"
  languageName: node
  linkType: hard
`;

/** A classic block whose header has no descriptor (":"): its lines belong to no package. */
const CLASSIC_EMPTY_DESCRIPTOR = `# yarn lockfile v1


alpha@^1.0.0:
  version "1.2.0"

:
  version "9.9.9"

beta@^2.0.0:
  version "2.0.0"
`;

describe('[133] round 2 adversarial: a descriptor two entries claim', () => {
  it('Berry: a descriptor listed under two entries is refused, as classic refuses it', () => {
    expect(() => readYarnLockfile(BERRY_DUPLICATE, PACKAGE_JSON)).toThrow(/yarn\.lock/);
  });

  it('deploy action, Berry: the same file is refused', () => {
    expect(() => actionReadYarn(BERRY_DUPLICATE, PACKAGE_JSON)).toThrow(/yarn\.lock/);
  });
});

describe('[133] round 2 adversarial: the empty-descriptor edge', () => {
  it('classic: a package line with no descriptor is refused, not skipped', () => {
    expect(() => readYarnLockfile(CLASSIC_EMPTY_DESCRIPTOR, PACKAGE_JSON)).toThrow(/yarn\.lock/);
  });
});
