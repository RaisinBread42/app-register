import {describe, expect, it} from 'vitest';
import {importBody} from './package-import';

describe('[133] Import package file', () => {
  it('sends one file as it is, and a yarn.lock with its package.json as one pair, whichever order they were picked in', () => {
    expect(importBody([{name: 'pnpm-lock.yaml', text: "lockfileVersion: '9.0'"}])).toBe("lockfileVersion: '9.0'");
    const pair = JSON.parse(importBody([{name: 'package.json', text: '{"dependencies":{}}'}, {name: 'yarn.lock', text: '# yarn lockfile v1'}]));
    expect(pair).toEqual({lockfile: '# yarn lockfile v1', packageJson: '{"dependencies":{}}'});
    expect(() => importBody([{name: 'yarn.lock', text: ''}, {name: 'other.lock', text: ''}])).toThrow(/a lockfile with its package\.json/);
  });

  it('[134] sends npm-shrinkwrap.json with its name, since it reads like package-lock.json', () => {
    expect(JSON.parse(importBody([{name: 'npm-shrinkwrap.json', text: '{"lockfileVersion":3}'}]))).toEqual({lockfile: '{"lockfileVersion":3}', fileName: 'npm-shrinkwrap.json'});
  });
});
