import {describe, expect, it} from 'vitest';
import {MANIFEST_FILE} from '@/lib/constants';
import {BUN_BINARY_ADVICE} from '@/lib/ui/copy';
import {chooseLockfile, readBunLockfile} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readPackages} from './dependency-import';

/**
 * [134] A fictional app's bun.lock (Bun 1.2, text, trailing commas): runtime, optional and dev dependencies of the root
 * workspace, one under an alias, one linked and one from another workspace; a copy of postcss nested under next; and a
 * second workspace that is not read.
 */
const BUN_LOCK = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "tide-planner",
      "dependencies": {
        "@harbor/api": "workspace:*",
        "@harbor/shared": "link:@harbor/shared",
        "forms-old": "npm:quill-forms@^3.9.0",
        "next": "^15.5.9",
        "react": "^19.0.0",
      },
      "devDependencies": {
        "vitest": "^3.2.0",
      },
      "optionalDependencies": {
        "native-blur": "1.2.0",
      },
    },
    "packages/api": {
      "name": "@harbor/api",
      "dependencies": {
        "express": "^4.21.0",
      },
    },
  },
  "packages": {
    "@harbor/api": ["@harbor/api@workspace:packages/api"],

    "@harbor/shared": ["@harbor/shared@link:@harbor/shared", {}],

    "@next/env": ["@next/env@15.5.9", "", {}, "sha512-env"],

    "express": ["express@4.21.2", "", {}, "sha512-express"],

    "forms-old": ["quill-forms@3.9.1", "", { "dependencies": { "nanoid": "^5.0.0" } }, "sha512-quill"],

    "forms-old/nanoid": ["nanoid@5.0.9", "", {}, "sha512-nanoid5"],

    "nanoid": ["nanoid@3.3.8", "", {}, "sha512-nanoid3"],

    "native-blur": ["native-blur@1.2.0", "", {}, "sha512-blur"],

    "next": ["next@15.5.9", "", { "dependencies": { "@next/env": "15.5.9", "postcss": "8.4.31" }, "optionalDependencies": { "@next/swc-linux-x64-gnu": "15.5.9" }, "peerDependencies": { "react": "^19.0.0" } }, "sha512-next"],

    "next/postcss": ["postcss@8.4.31", "", { "dependencies": { "nanoid": "^3.3.6" } }, "sha512-postcss"],

    "postcss": ["postcss@8.5.6", "", {}, "sha512-postcss8"],

    "react": ["react@19.0.0", "", {}, "sha512-react"],

    "tinypool": ["tinypool@1.0.0", "", {}, "sha512-tinypool"],

    "vitest": ["vitest@3.2.4", "", { "dependencies": { "tinypool": "^1.0.0" } }, "sha512-vitest"],
  }
}
`;

const NPM_LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {next: '^15.5.9'}}, 'node_modules/next': {version: '15.5.9'}}});
const direct = (body: string) => readPackages(body).packages.map(({name, currentVersion, isDev}) => `${name}@${currentVersion}${isDev ? ' (dev)' : ''}`);
const indirect = (body: string) => (readPackages(body).indirect ?? []).map(({name, version, via}) => `${name}@${version} via ${via.join(', ')}`);

describe('[134] reading bun.lock and npm-shrinkwrap.json', () => {
  it('AC1: npm-shrinkwrap.json is read like package-lock.json, and named as itself', () => {
    const asShrinkwrap = readPackages(JSON.stringify({lockfile: NPM_LOCK, fileName: MANIFEST_FILE.npmShrinkwrap}));
    expect(asShrinkwrap.file).toBe(MANIFEST_FILE.npmShrinkwrap);
    expect(asShrinkwrap.packages).toEqual(readPackages(NPM_LOCK).packages);
    expect(readPackages(NPM_LOCK).file).toBe(MANIFEST_FILE.npmLockfile);
  });

  it('AC2: bun.lock gives the exact direct versions and the indirect runtime packages with what brings them in; bun.lockb is refused with how to make bun.lock', () => {
    expect(readPackages(BUN_LOCK).file).toBe(MANIFEST_FILE.bunLockfile);
    expect(direct(BUN_LOCK)).toEqual(['vitest@3.2.4 (dev)', 'native-blur@1.2.0', '@harbor/api@workspace:packages/api', '@harbor/shared@link:@harbor/shared', 'quill-forms@3.9.1', 'next@15.5.9', 'react@19.0.0']);
    // next's own postcss (nested under it) is the one it gets, not the top-level 8.5.6, which nothing at runtime needs.
    expect(indirect(BUN_LOCK)).toEqual(['@next/env@15.5.9 via next', 'nanoid@3.3.8 via next', 'nanoid@5.0.9 via quill-forms', 'postcss@8.4.31 via next']);
    expect(indirect(BUN_LOCK).join()).not.toContain('tinypool');
    expect(() => readPackages('#!/usr/bin/env bun\nbun-lockfile-format-v0\n\u0000\u0001')).toThrow(BUN_BINARY_ADVICE);
  });

  it('AC4: workspaces read the root; others are listed as not read; link:, file: and workspace: are kept as written (not checkable)', () => {
    expect(readPackages(BUN_LOCK).unreadImporters).toEqual(['packages/api']);
    expect(direct(BUN_LOCK)).toContain('@harbor/api@workspace:packages/api');
    expect(direct(BUN_LOCK)).toContain('@harbor/shared@link:@harbor/shared');
    expect(direct(BUN_LOCK).join()).not.toContain('express');
  });

  it('AC5: a malformed bun.lock is refused clearly, naming the file and format, never read in part', () => {
    expect(() => readPackages(BUN_LOCK.replace('"react": ["react@19.0.0", "", {}, "sha512-react"],', '"react": ["react@19.0.0", "", {}, "sha512-react"'))).toThrow(/bun\.lock \(format 1\) could not be read/);
    expect(() => readPackages(BUN_LOCK.replace('    "react": ["react@19.0.0", "", {}, "sha512-react"],\n', ''))).toThrow(/bun\.lock \(format 1\) does not list react/);
    expect(() => readPackages(BUN_LOCK.replace('    "next/postcss": ["postcss@8.4.31", "", { "dependencies": { "nanoid": "^3.3.6" } }, "sha512-postcss"],\n', '').replace('    "nanoid": ["nanoid@3.3.8", "", {}, "sha512-nanoid3"],\n', '').replace('"postcss": ["postcss@8.5.6", "", {}, "sha512-postcss8"],', '"postcss": ["postcss@8.5.6", "", { "dependencies": { "nanoid": "^3" } }, "sha512-postcss8"],'))).toThrow(/bun\.lock \(format 1\) lists nanoid@ but does not describe it/);
    expect(() => readPackages(BUN_LOCK.replace('"forms-old": ["quill-forms@3.9.1", "", { "dependencies": { "nanoid": "^5.0.0" } }, "sha512-quill"]', '"forms-old": "quill-forms@3.9.1"'))).toThrow(/bun\.lock \(format 1\) describes forms-old in a shape it cannot read/);
  });

  it('edge: a string holding a comma before a bracket, and a comment, do not change what is read', () => {
    const tricky = BUN_LOCK.replace('"name": "tide-planner",', '"name": "tide, ]planner", // the app').replace('"react": "^19.0.0",', '"react": "^19.0.0", /* pinned by the design system */');
    expect(direct(tricky)).toEqual(direct(BUN_LOCK));
  });

  it('AC2: the deploy action reads the same runtime packages, indirect packages and "brought in by" from bun.lock as App Register', () => {
    const server = readPackages(BUN_LOCK);
    const action = readBunLockfile(BUN_LOCK);
    const runtime = server.packages.filter((item) => !item.isDev && !item.currentVersion.includes(':'));
    expect(action.packages).toEqual(runtime.map(({name, currentVersion}) => ({ecosystem: 'npm', name, version: currentVersion})));
    expect(action.indirectPackages).toEqual((server.indirect ?? []).map((item) => ({ecosystem: 'npm', ...item})));
    expect(action.unreadImporters).toEqual(server.unreadImporters);
  });

  it('AC1 and AC3: the deploy action reads npm-shrinkwrap.json over package-lock.json, bun.lock for bun@…, and gives bun.lockb advice', () => {
    const repo = (files: Record<string, string>) => ({exists: (file: string) => file in files, readText: (file: string) => files[file], lastChanged: () => null});
    expect(chooseLockfile(repo({'package-lock.json': '{}', 'npm-shrinkwrap.json': '{}'}))).toBe('npm-shrinkwrap.json');
    expect(chooseLockfile(repo({'package-lock.json': '{}', 'bun.lock': '{}', 'package.json': '{"packageManager":"bun@1.2.20"}'}))).toBe('bun.lock');
    expect(() => chooseLockfile(repo({'bun.lockb': '', 'package.json': '{}'}))).toThrow(BUN_BINARY_ADVICE);
  });
});
