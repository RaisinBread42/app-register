import {describe, expect, it} from 'vitest';
import {readBunLockfile as actionRead} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readPackages} from './dependency-import';

/**
 * Real Bun 1.2/1.3 package-entry shapes (from Bun's bun.lock writer, src/install/lockfile/bun.lock.zig, relied on from
 * knowledge): npm `[res, registry, info, integrity]`; git/github `[res, info, bunTag]`; tarball and file `[res, info]`.
 */
const GITHUB_LOCK = `{
  "lockfileVersion": 1,
  "configVersion": 1,
  "workspaces": {
    "": {
      "name": "tide-planner",
      "dependencies": {
        "tiny-thing": "github:harbor/tiny-thing#v1.0.0",
        "react": "^19.0.0",
      },
    },
  },
  "packages": {
    "react": ["react@19.1.0", "", {}, "sha512-aaa"],
    "tiny-thing": ["tiny-thing@github:harbor/tiny-thing#0a1b2c3", { "dependencies": { "react": "^19.0.0" } }, "harbor-tiny-thing-0a1b2c3"],
  }
}`;

const TARBALL_LOCK = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "tide-planner",
      "dependencies": {
        "tide-kit": "https://registry.example.test/tide-kit-2.0.0.tgz",
      },
    },
  },
  "packages": {
    "tide-kit": ["tide-kit@https://registry.example.test/tide-kit-2.0.0.tgz", { "dependencies": { "left-pad": "^1.3.0" } }],
    "left-pad": ["left-pad@1.3.0", "", {}, "sha512-bbb"],
  }
}`;

describe('[134] AC2 adversarial: bun.lock entry shapes Bun really writes', () => {
  it('reads a bun.lock with a github dependency (entry is [resolution, info, tag])', () => {
    expect(() => readPackages(GITHUB_LOCK)).not.toThrow();
  });

  it('the deploy action reads a bun.lock with a github dependency', () => {
    expect(() => actionRead(GITHUB_LOCK)).not.toThrow();
  });

  it('gives the indirect packages a remote tarball brings in (entry is [resolution, info])', () => {
    const read = readPackages(TARBALL_LOCK);
    expect(read.indirect?.map((item) => item.name)).toContain('left-pad');
  });

  it('the deploy action gives the indirect packages a remote tarball brings in', () => {
    expect(actionRead(TARBALL_LOCK).indirectPackages.map((item: {name: string}) => item.name)).toContain('left-pad');
  });
});
