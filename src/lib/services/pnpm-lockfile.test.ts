import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {DEPENDENCY_IMPORT_MAX_BYTES, MANIFEST_FILE} from '@/lib/constants';
import {chooseLockfile, readPnpmLockfile} from '../../../.github/actions/deploy-report/deploy-report.mjs';
import {readPackages} from './dependency-import';

/**
 * [132] A fictional app's pnpm-lock.yaml in pnpm 9's format: runtime, optional and dev dependencies of the root project,
 * one installed under an alias and one linked from a local folder, plus a second workspace project that is not read.
 */
const V9 = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    dependencies:
      '@harbor/shared':
        specifier: link:../shared
        version: link:../shared
      forms-old:
        specifier: npm:quill-forms@^3.9.0
        version: quill-forms@3.9.1
      next:
        specifier: ^15.5.9
        version: 15.5.9(react-dom@19.0.0(react@19.0.0))(react@19.0.0)
      nodemailer:
        specifier: ^7.0.11
        version: 7.0.13
      react:
        specifier: ^19.0.0
        version: 19.0.0
    optionalDependencies:
      native-blur:
        specifier: 1.2.0
        version: 1.2.0
    devDependencies:
      vitest:
        specifier: ^3.2.0
        version: 3.2.4

  packages/api:
    dependencies:
      express:
        specifier: ^4.21.0
        version: 4.21.2

packages:

  '@next/env@15.5.9':
    resolution: {integrity: sha512-env}

  next@15.5.9:
    resolution: {integrity: sha512-next}
    peerDependencies:
      react: ^19.0.0

snapshots:

  '@next/env@15.5.9': {}

  client-only@0.0.1: {}

  express@4.21.2: {}

  nanoid@3.3.8: {}

  nanoid@5.0.9: {}

  native-blur@1.2.0:
    optional: true

  next@15.5.9(react-dom@19.0.0(react@19.0.0))(react@19.0.0):
    dependencies:
      '@next/env': 15.5.9
      postcss: 8.4.31
      react: 19.0.0
      react-dom: 19.0.0(react@19.0.0)
      styled-jsx: 5.1.6(react@19.0.0)

  nodemailer@7.0.13: {}

  postcss@8.4.31:
    dependencies:
      nanoid: 3.3.8

  quill-forms@3.9.1:
    dependencies:
      nanoid: 5.0.9
      string-width-cjs: string-width@4.2.3

  react-dom@19.0.0(react@19.0.0):
    dependencies:
      react: 19.0.0
      scheduler: 0.25.0

  react@19.0.0: {}

  scheduler@0.25.0: {}

  string-width@4.2.3: {}

  styled-jsx@5.1.6(react@19.0.0):
    dependencies:
      client-only: 0.0.1
      react: 19.0.0

  tinypool@1.0.0: {}

  vitest@3.2.4:
    dependencies:
      nanoid: 3.3.8
      tinypool: 1.0.0
`;

/** The same app in pnpm 8's format (6.0): one project, packages keyed with a leading slash and marked dev or not. */
const V6 = `lockfileVersion: '6.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

dependencies:
  '@harbor/shared':
    specifier: file:../shared
    version: file:../shared
  forms-old:
    specifier: npm:quill-forms@^3.9.0
    version: /quill-forms@3.9.1
  next:
    specifier: ^15.5.9
    version: 15.5.9(react@19.0.0)
  react:
    specifier: ^19.0.0
    version: 19.0.0

devDependencies:
  vitest:
    specifier: ^3.2.0
    version: 3.2.4

packages:

  /nanoid@3.3.8:
    resolution: {integrity: sha512-nanoid3}
    dev: false

  /nanoid@5.0.9:
    resolution: {integrity: sha512-nanoid5}
    dev: false

  /next@15.5.9(react@19.0.0):
    resolution: {integrity: sha512-next}
    dependencies:
      postcss: 8.4.31
      react: 19.0.0
    dev: false

  /postcss@8.4.31:
    resolution: {integrity: sha512-postcss}
    dependencies:
      nanoid: 3.3.8
    dev: false

  /quill-forms@3.9.1:
    resolution: {integrity: sha512-quill}
    dependencies:
      nanoid: 5.0.9
    dev: false

  /react@19.0.0:
    resolution: {integrity: sha512-react}
    dev: false

  /tinypool@1.0.0:
    resolution: {integrity: sha512-tinypool}
    dev: true

  /vitest@3.2.4:
    resolution: {integrity: sha512-vitest}
    dependencies:
      tinypool: 1.0.0
    dev: true
`;

const direct = (text: string) => readPackages(text).packages.map(({name, currentVersion, isDev}) => `${name}@${currentVersion}${isDev ? ' (dev)' : ''}`);
const indirect = (text: string) => (readPackages(text).indirect ?? []).map(({name, version, via}) => `${name}@${version} via ${via.join(', ')}`);

describe('[132] reading pnpm-lock.yaml', () => {
  it('AC1: formats 6 and 9 give the exact installed direct versions, and the indirect runtime packages with the direct ones that bring them in', () => {
    expect(direct(V9)).toEqual(['vitest@3.2.4 (dev)', 'native-blur@1.2.0', '@harbor/shared@link:../shared', 'quill-forms@3.9.1', 'next@15.5.9', 'nodemailer@7.0.13', 'react@19.0.0']);
    expect(indirect(V9)).toEqual([
      '@next/env@15.5.9 via next',
      'client-only@0.0.1 via next',
      'nanoid@3.3.8 via next',
      'nanoid@5.0.9 via quill-forms',
      'postcss@8.4.31 via next',
      'react-dom@19.0.0 via next',
      'scheduler@0.25.0 via next',
      'string-width@4.2.3 via quill-forms',
      'styled-jsx@5.1.6 via next',
    ]);
    expect(direct(V6)).toEqual(['vitest@3.2.4 (dev)', '@harbor/shared@file:../shared', 'quill-forms@3.9.1', 'next@15.5.9', 'react@19.0.0']);
    expect(indirect(V6)).toEqual(['nanoid@3.3.8 via next', 'nanoid@5.0.9 via quill-forms', 'postcss@8.4.31 via next']);
    expect(readPackages(V9).file).toBe(MANIFEST_FILE.pnpmLockfile);
  });

  it('AC1: dev-only packages are left out of the indirect packages; a package dev tools share with a runtime one is kept', () => {
    expect(indirect(V9).join()).not.toContain('tinypool');
    expect(indirect(V6).join()).not.toContain('tinypool');
    expect(indirect(V9)).toContain('nanoid@3.3.8 via next');
  });

  it('AC4: a pnpm workspace reads the root project only and lists the other projects as not read', () => {
    const read = readPackages(V9);
    expect(read.unreadImporters).toEqual(['packages/api']);
    expect(direct(V9).join()).not.toContain('express');
    expect(indirect(V9).join()).not.toContain('express');
    expect(readPackages(V6).unreadImporters).toEqual([]);
  });

  it('AC5: a malformed or unsupported pnpm-lock.yaml is refused, naming the file and its format version, never read in part', () => {
    expect(() => readPackages("lockfileVersion: '5.4'\ndependencies: {}\n")).toThrow(/pnpm-lock\.yaml.*format 5\.4.*not supported/);
    expect(() => readPackages("lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies: [oops\n")).toThrow(/pnpm-lock\.yaml/);
    // A direct dependency whose installed package is missing from snapshots: the file is inconsistent, so nothing is read.
    const missing = V9.replace(/ {2}postcss@8\.4\.31:\n {4}dependencies:\n {6}nanoid: 3\.3\.8\n/, '');
    expect(() => readPackages(missing)).toThrow(/pnpm-lock\.yaml \(format 9\.0\).*postcss@8\.4\.31/);
    expect(() => readPackages("lockfileVersion: '9.0'\nsnapshots: {}\n")).toThrow(/pnpm-lock\.yaml \(format 9\.0\) has no root project/);
  });

  it('edge: a peer-dependency suffix is not part of the version, and an alias is recorded under its real name', () => {
    expect(direct(V9)).toContain('next@15.5.9');
    expect(direct(V9)).toContain('quill-forms@3.9.1');
    expect(direct(V9).join()).not.toContain('forms-old');
    // An alias inside the tree (string-width-cjs → string-width) is the real package too.
    expect(indirect(V9)).toContain('string-width@4.2.3 via quill-forms');
  });

  it('edge: the same package at two versions is two indirect packages', () => {
    expect(indirect(V9).filter((line) => line.startsWith('nanoid@'))).toEqual(['nanoid@3.3.8 via next', 'nanoid@5.0.9 via quill-forms']);
  });

  it('AC1: the deploy action reads the same runtime packages, indirect packages and "brought in by" as App Register, in both formats', () => {
    for (const text of [V9, V6]) {
      const server = readPackages(text);
      const action = readPnpmLockfile(text);
      const runtime = server.packages.filter((item) => !item.isDev && !item.currentVersion.includes(':'));
      expect(action.packages).toEqual(runtime.map(({name, currentVersion, sourceHost}) => ({ecosystem: 'npm', name, version: currentVersion, sourceHost})));
      expect(action.indirectPackages).toEqual((server.indirect ?? []).map((item) => ({ecosystem: 'npm', ...item})));
      expect(action.unreadImporters).toEqual(server.unreadImporters);
    }
    expect(() => readPnpmLockfile("lockfileVersion: '5.4'\n")).toThrow(/pnpm-lock\.yaml format 5\.4 is not supported/);
  });

  it('AC2: the deploy action chooses its lockfile as App Register does, and refuses to guess when git cannot tell', () => {
    const repo = (files: Record<string, string>, changed: Record<string, number | null> = {}) => ({
      exists: (file: string) => file in files,
      readText: (file: string) => files[file],
      lastChanged: (file: string) => changed[file] ?? null,
    });
    const both = {'package-lock.json': '{}', 'pnpm-lock.yaml': ''};
    expect(chooseLockfile({...repo(both), explicit: 'web/pnpm-lock.yaml'})).toBe('web/pnpm-lock.yaml');
    expect(chooseLockfile(repo({...both, 'package.json': '{"packageManager":"pnpm@9.15.0"}'}))).toBe('pnpm-lock.yaml');
    expect(chooseLockfile(repo({'pnpm-lock.yaml': '', 'package.json': '{}'}))).toBe('pnpm-lock.yaml');
    expect(chooseLockfile(repo(both, {'package-lock.json': 1_741_000_000, 'pnpm-lock.yaml': 1_764_000_000}))).toBe('pnpm-lock.yaml');
    expect(() => chooseLockfile(repo(both))).toThrow(/set "packageManager" in package\.json, the action's lockfile input, or fetch-depth: 0/);
  });
});

describe('[132] security: a crafted pnpm-lock.yaml', () => {
  it('a small file whose YAML aliases make a huge graph is refused quickly, never walked for long', () => {
    // pnpm never writes anchors or aliases; here 3,000 packages each "need" the same 3,000 names through one alias.
    const names = Array.from({length: 3000}, (_, n) => `p${n}`);
    const needs = names.map((name) => `    ${name}: 1.0.0`).join('\n');
    const snapshots = names.map((name, n) => (n === 0 ? `  ${name}@1.0.0:\n    dependencies: &all\n${needs.replace(/^ {4}/gm, '      ')}` : `  ${name}@1.0.0:\n    dependencies: *all`)).join('\n');
    const text = `lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      p0:\n        specifier: 1.0.0\n        version: 1.0.0\nsnapshots:\n${snapshots}\n`;
    expect(text.length).toBeLessThan(DEPENDENCY_IMPORT_MAX_BYTES);
    const started = performance.now();
    expect(() => readPackages(text)).toThrow(/pnpm-lock\.yaml \(format 9\.0\) is too large to read/);
    expect(() => readPnpmLockfile(text)).toThrow(/is too large to read/);
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it('the deploy action carries js-yaml exactly as published, with its licence', () => {
    const vendored = readFileSync('.github/actions/deploy-report/vendor/js-yaml.mjs', 'utf8');
    const published = readFileSync('node_modules/js-yaml/dist/js-yaml.mjs', 'utf8').replace(/\n\/\/# sourceMappingURL=.*\n?$/, '\n');
    expect(vendored.endsWith(published)).toBe(true);
    expect(vendored).toContain('Copyright (C) 2011-2015 by Vitaly Puzrin');
  });
});
