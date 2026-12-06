import {describe, expect, it} from 'vitest';
import {INDIRECT_NESTING_MAX} from '@/lib/constants';
import {indirectFromLockfile} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readPackages} from './dependency-import';

/**
 * [130] A fictional app's lockfile (npm 7+, v3): three direct runtime dependencies (one installed under an alias),
 * one optional and one dev dependency, and the packages they bring in, some nested under the folder that needs them.
 */
const LOCKFILE = {
  name: 'harbor-portal',
  lockfileVersion: 3,
  packages: {
    '': {
      name: 'harbor-portal',
      dependencies: {express: '^4.21.0', 'forms-old': 'npm:quill-forms@^3.9.0', '@harbor/ui-kit': '^3.1.0', qs: '^6.13.0'},
      devDependencies: {vitest: '^3.2.0'},
    },
    'node_modules/express': {version: '4.21.2', dependencies: {'body-parser': '1.20.3', debug: '2.6.9', qs: '6.13.0'}},
    'node_modules/body-parser': {version: '1.20.3', dependencies: {debug: '2.6.9', qs: '6.13.0'}},
    'node_modules/debug': {version: '2.6.9', dependencies: {ms: '2.0.0'}},
    'node_modules/ms': {version: '2.0.0'},
    'node_modules/qs': {version: '6.13.0', dependencies: {'side-channel': '^1.0.6'}},
    'node_modules/side-channel': {version: '1.0.6'},
    'node_modules/forms-old': {name: 'quill-forms', version: '3.9.0', dependencies: {debug: '^4.3.0'}},
    'node_modules/forms-old/node_modules/debug': {version: '4.3.7', dependencies: {ms: '^2.1.3'}},
    'node_modules/forms-old/node_modules/ms': {version: '2.1.3'},
    'node_modules/@harbor/ui-kit': {version: '3.4.2', dependencies: {'tiny-colors': '1.0.0', ms: '2.0.0', qs: '^6.11.0'}, optionalDependencies: {'native-blur': '1.2.0'}},
    'node_modules/@harbor/ui-kit/node_modules/ms': {version: '2.0.0'},
    'node_modules/@harbor/ui-kit/node_modules/qs': {version: '6.11.0'},
    'node_modules/native-blur': {version: '1.2.0', optional: true},
    'node_modules/tiny-colors': {version: '1.0.0'},
    'node_modules/vitest': {version: '3.2.4', dev: true, dependencies: {tinypool: '1.0.0', 'tiny-colors': '1.0.0'}},
    'node_modules/tinypool': {version: '1.0.0', dev: true},
    'node_modules/fsevents': {version: '2.3.3', devOptional: true},
  },
};

/** ajv is listed only in devDependencies, but the runtime package mcp-kit needs it, so npm does not mark it dev: it runs in production. */
const DEV_LISTED_RUNTIME = {
  lockfileVersion: 3,
  packages: {
    '': {name: 'harbor-portal', dependencies: {'mcp-kit': '^1.0.0'}, devDependencies: {ajv: '^8.0.0'}},
    'node_modules/mcp-kit': {version: '1.0.0', dependencies: {ajv: '^8.0.0'}},
    'node_modules/ajv': {version: '8.18.0', dependencies: {'fast-uri': '^3.0.1'}},
    'node_modules/fast-uri': {version: '3.1.0'},
  },
};

/** A chain of `depth` packages nested under each other, every root needing its head; the deepest needs `needs` names installed nowhere. */
function deepChain(depth: number, needs: number, roots: number) {
  const packages: Record<string, {version: string; dependencies: Record<string, string>}> = {'': {version: '', dependencies: {}}};
  let path = 'node_modules/c0';
  for (let d = 0; d < depth; d++) {
    path = d === 0 ? path : `${path}/node_modules/c${d}`;
    packages[path] = {version: '1.0.0', dependencies: d === depth - 1 ? {} : {[`c${d + 1}`]: '1.0.0'}};
  }
  packages[path].dependencies = Object.fromEntries(Array.from({length: needs}, (_, n) => [`gone-${n}`, '1.0.0']));
  for (let r = 0; r < roots; r++) {
    packages[''].dependencies[`root-${r}`] = '1.0.0';
    packages[`node_modules/root-${r}`] = {version: '1.0.0', dependencies: {c0: '1.0.0'}};
  }
  return {lockfileVersion: 3, packages};
}

const read = (lockfile: object = LOCKFILE) => readPackages(JSON.stringify(lockfile)).indirect ?? [];
const found = (lockfile?: object) => read(lockfile).map(({name, version}) => `${name}@${version}`);
const via = (name: string, version: string) => read().find((item) => item.name === name && item.version === version)?.via;

describe('[130] indirect packages from a lockfile', () => {
  it('a v2 or v3 lockfile gives each indirect package once per version, by name and the exact version installed', () => {
    const expected = ['body-parser@1.20.3', 'debug@2.6.9', 'debug@4.3.7', 'ms@2.0.0', 'ms@2.1.3', 'native-blur@1.2.0', 'qs@6.11.0', 'side-channel@1.0.6', 'tiny-colors@1.0.0'];
    expect(found()).toEqual(expected);
    // ms 2.0.0 is installed twice (at the top and under @harbor/ui-kit): one package.
    expect(read().filter((item) => item.name === 'ms')).toHaveLength(2);
    // npm 7 and 8 write v2: the same packages section, plus the old dependencies tree, which is not read.
    expect(found({...LOCKFILE, lockfileVersion: 2, dependencies: {express: {version: '4.21.2'}}})).toEqual(expected);
  });

  it('AC2: runtime only: dev and devOptional packages are left out, an optional runtime package is kept', () => {
    expect(found()).not.toContain('tinypool@1.0.0');
    expect(found()).not.toContain('fsevents@2.3.3');
    expect(found()).not.toContain('vitest@3.2.4');
    expect(found()).toContain('native-blur@1.2.0');
  });

  it('AC3: each indirect package records the direct runtime dependencies that bring it in, from the tree', () => {
    expect(via('body-parser', '1.20.3')).toEqual(['express']);
    expect(via('ms', '2.0.0')).toEqual(['@harbor/ui-kit', 'express']);
    expect(via('native-blur', '1.2.0')).toEqual(['@harbor/ui-kit']);
    // express needs qs, itself a direct dependency: what qs needs, qs brings in.
    expect(via('side-channel', '1.0.6')).toEqual(['qs']);
    expect(read().every((item) => item.viaCount === item.via.length)).toBe(true);
  });

  it('edge: a package nested under node_modules/a/node_modules/b is found from the folder that needs it, then each enclosing one', () => {
    // quill-forms needs debug ^4: its own copy, not the top-level 2.6.9; that debug's ms is one folder up, not the top one.
    expect(via('debug', '4.3.7')).toEqual(['quill-forms']);
    expect(via('ms', '2.1.3')).toEqual(['quill-forms']);
    expect(via('debug', '2.6.9')).toEqual(['express']);
  });

  it('edge: a package installed under an npm alias is recorded, and brings others in, under its real name', () => {
    const {packages} = readPackages(JSON.stringify(LOCKFILE));
    expect(packages.map((item) => item.name)).toContain('quill-forms');
    expect(read().flatMap((item) => item.via)).not.toContain('forms-old');
    expect(found()).not.toContain('forms-old@3.9.0');
  });

  it('edge: a package dev tools need that a runtime package needs too is kept, brought in by the runtime one only', () => {
    expect(via('tiny-colors', '1.0.0')).toEqual(['@harbor/ui-kit']);
  });

  it('edge: a package that is both direct and indirect at the same version is counted once, as direct; at another version it is indirect too', () => {
    expect(found()).not.toContain('qs@6.13.0');
    expect(found()).toContain('qs@6.11.0');
    expect(found()).not.toContain('express@4.21.2');
  });

  it('edge: a v1 lockfile (npm 6) is refused, and a package.json gives no indirect packages, so what was read before stays', () => {
    expect(() => readPackages(JSON.stringify({lockfileVersion: 1, dependencies: {express: {version: '4.21.2'}}}))).toThrow(/npm 7 or newer/);
    expect(readPackages(JSON.stringify({name: 'harbor-portal', dependencies: {express: '^4.21.0'}})).indirect).toBeNull();
  });

  it('security: a crafted lockfile whose tree is too wide to walk is still read quickly, with no "brought in by" rather than a part of it', () => {
    const leaves = Object.fromEntries(Array.from({length: 4000}, (_, n) => [`leaf-${n}`, '1.0.0']));
    const packages: Record<string, unknown> = {'': {dependencies: {}}, 'node_modules/hub': {version: '1.0.0', dependencies: leaves}};
    Object.keys(leaves).forEach((name) => (packages[`node_modules/${name}`] = {version: '1.0.0'}));
    for (let r = 0; r < 300; r++) {
      (packages[''] as {dependencies: Record<string, string>}).dependencies[`root-${r}`] = '1.0.0';
      packages[`node_modules/root-${r}`] = {version: '1.0.0', dependencies: {hub: '1.0.0'}};
    }
    const started = performance.now();
    const indirect = read({lockfileVersion: 3, packages});
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(indirect).toHaveLength(4001);
    expect(indirect.every((item) => item.via.length === 0 && item.viaCount === 0)).toBe(true);
    // The deploy action gives up the same way.
    expect(indirectFromLockfile(JSON.stringify({lockfileVersion: 3, packages})).every((item: {via: string[]}) => item.via.length === 0)).toBe(true);
  });

  it('security: a small crafted lockfile nested a hundred deep is read quickly; past INDIRECT_NESTING_MAX a package has no "brought in by" and what it needs is not followed', () => {
    const lockfile = deepChain(100, 2000, 20);
    expect(JSON.stringify(lockfile).length).toBeLessThan(200_000);
    const started = performance.now();
    const indirect = read(lockfile);
    expect(performance.now() - started).toBeLessThan(5_000);
    const viaOf = (depth: number) => indirect.find((item) => item.name === `c${depth}`)?.via;
    expect(viaOf(INDIRECT_NESTING_MAX - 1)).toHaveLength(20);
    expect(viaOf(INDIRECT_NESTING_MAX)).toEqual([]);
    expect(indirect).toHaveLength(100);
    const action = performance.now();
    expect(indirectFromLockfile(JSON.stringify(lockfile))).toEqual(indirect.map((item) => ({ecosystem: 'npm', ...item})));
    expect(performance.now() - action).toBeLessThan(5_000);
  });

  it('edge: a package listed only in devDependencies that a runtime package needs runs, so it is an indirect package brought in by that runtime package, and so is what it needs; the deploy action sends it too', () => {
    const indirect = read(DEV_LISTED_RUNTIME);
    expect(indirect.map(({name, version, via}) => ({name, version, via}))).toEqual([
      {name: 'ajv', version: '8.18.0', via: ['mcp-kit']},
      {name: 'fast-uri', version: '3.1.0', via: ['mcp-kit']},
    ]);
    expect(indirectFromLockfile(JSON.stringify(DEV_LISTED_RUNTIME))).toEqual(indirect.map((item) => ({ecosystem: 'npm', ...item})));
  });

  it('the deploy action reads the same indirect packages, with the same "brought in by", as App Register does', () => {
    const text = JSON.stringify(LOCKFILE);
    expect(indirectFromLockfile(text)).toEqual(read().map((item) => ({ecosystem: 'npm', ...item})));
  });
});
