import {describe, expect, it} from 'vitest';
import {readBunLockfile as actionRead} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readPackages} from './dependency-import';

/** A registry entry whose info slot (third item) is not an object: a shape Bun never writes, so a malformed file. */
const CORRUPT_INFO_LOCK = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "tide-planner",
      "dependencies": {
        "tide-kit": "^2.0.0",
      },
    },
  },
  "packages": {
    "tide-kit": ["tide-kit@2.0.0", "", ["left-pad"], "sha512-aaa"],
    "left-pad": ["left-pad@1.3.0", "", {}, "sha512-bbb"],
  }
}`;

describe('[134] AC5 round 2: a malformed entry is refused, never read as a partial list', () => {
  it('refuses a registry entry whose info is not an object', () => {
    expect(() => readPackages(CORRUPT_INFO_LOCK)).toThrow(/tide-kit/);
  });

  it('the deploy action refuses it too', () => {
    expect(() => actionRead(CORRUPT_INFO_LOCK)).toThrow(/tide-kit/);
  });
});
