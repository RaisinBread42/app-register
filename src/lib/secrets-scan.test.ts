import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';

/**
 * [47] scripts/secrets-scan.sh, run in a throwaway git repository with planted files. Every token is built at run time
 * from pieces, so this file itself never looks like it holds one. Fictional values only.
 */

const SCRIPT = path.resolve(__dirname, '../../scripts/secrets-scan.sh');
const random43 = (seed: string) => `${seed}${'Ab3dEf9hIjKlMn0pQrStUvWxYz12345678901234567'}`.slice(0, 43);
const TOKENS: Record<string, string> = {
  'GitHub classic token': ['gh', 'p_', 'A'.repeat(36)].join(''),
  'GitHub fine-grained token': ['github', '_pat_', 'B'.repeat(70)].join(''),
  'App Register API key': ['ar', '_', random43('K')].join(''),
  'App Register session token': ['ars', '_', random43('S')].join(''),
  'database URL with a password': ['postgres', '://uat_admin:', 'Wq9-real-pass', '@db.example.net:5432/app'].join(''),
  'CREDENTIALS_KEY value': ['CREDENTIALS', '_KEY=', 'Q'.repeat(43), '='].join(''),
  'OpenAI project key': ['sk', '-proj-', 'C'.repeat(40)].join(''),
  'Anthropic key': ['sk', '-ant-api03-', 'D'.repeat(40)].join(''),
  JWT: ['ey', 'JhbGciOiJIUzI1NiJ9', '.', 'ey', 'JzdWIiOiIxMjM0NTY3ODkwIn0', '.', 'SflKxwRJSMeKKF2QT4fwpM'].join(''),
  'Azure SAS signature': ['https://store.example/c?sv=2024&', 'sig=', 'E'.repeat(40)].join(''),
  'Azure Communication Services key': ['endpoint=https://acs.example/;', 'accesskey=', 'F'.repeat(44)].join(''),
  'private key': ['-----BEGIN ', 'PRIVATE KEY-----'].join(''),
};

let repo: string;

function newRepo(files: Record<string, string | Buffer>): string {
  repo = mkdtempSync(path.join(tmpdir(), 'secrets-scan-'));
  execFileSync('git', ['init', '-q'], {cwd: repo});
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(repo, name), content);
  }
  execFileSync('git', ['add', '-A'], {cwd: repo});
  copyFileSync(SCRIPT, path.join(repo, 'scan.sh'));
  return repo;
}

function scan(cwd: string) {
  const run = spawnSync('bash', ['scan.sh'], {cwd, encoding: 'utf8'});
  return {code: run.status, out: run.stdout};
}

describe('[47] secrets scan', () => {
  afterEach(() => rmSync(repo, {recursive: true, force: true}));

  it.each(Object.entries(TOKENS))('AC4: a tracked file with a %s fails the scan, and the line itself is never printed', (_, token) => {
    const result = scan(newRepo({'config.txt': `value = "${token}"\n`}));
    expect(result).toMatchObject({code: 1, out: expect.stringContaining('config.txt: line 1 (hidden)')});
    expect(result.out).not.toContain(token);
  });

  it('placeholders, local connection strings, templates and a marked fictional token stay clean', () => {
    const files = {
      'example.txt': ['APP_REGISTER_API_KEY=', 'ar', '_replace-with-the-key-printed-by-api-key-create\n'].join(''),
      'ci.yml': ['url: ', 'postgres', '://app_register:app_register_ci@localhost:5432/app_register\n'].join(''),
      'docs.md': ['(`', 'postgres', '://user:password@host:5432/db`)\n'].join(''),
      'main.bicep': ["var url = '", 'postgres', "://${admin}:${password}@${host}:5432/app'\n"].join(''),
      'fixture.test.ts': [`const token = '`, TOKENS['GitHub classic token'], `'; // secrets-scan: allow\n`].join(''),
    };
    expect(scan(newRepo(files))).toEqual({code: 0, out: 'secrets-scan: clean\n'});
  });

  it('a token in a file whose name has accents, quotes or spaces is still found', () => {
    const result = scan(newRepo({'réglages "prod" notes.txt': TOKENS['GitHub classic token']}));
    expect(result.code).toBe(1);
  });

  it('a token in a file with a NUL byte, or in UTF-16 (as PowerShell writes), is still found', () => {
    const nul = scan(newRepo({'with-nul.txt': `\u0000${TOKENS['App Register API key']}`}));
    rmSync(repo, {recursive: true, force: true});
    const utf16 = scan(newRepo({'utf16.txt': Buffer.from(`﻿${TOKENS['GitHub classic token']}`, 'utf16le')}));
    expect({nul: nul.code, utf16: utf16.code}).toEqual({nul: 1, utf16: 1});
  });

  it('it fails closed: a tracked file it cannot read is a failure, never "clean"', () => {
    const cwd = newRepo({'locked.txt': 'nothing here\n'});
    execFileSync('chmod', ['000', path.join(cwd, 'locked.txt')]);
    const result = scan(cwd);
    execFileSync('chmod', ['644', path.join(cwd, 'locked.txt')]);
    // Running as root can read anything; then the file is simply scanned.
    expect(result.code === 2 || (result.code === 0 && process.getuid?.() === 0)).toBe(true);
  });
});
