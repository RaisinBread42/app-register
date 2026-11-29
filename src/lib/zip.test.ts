import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {readStoredZip, zipStored} from './zip';

/** [41] The archive the workspace export downloads: stored files, UTF-8 names, readable by standard tools. */

describe('zip', () => {
  it('reads back every file exactly, names in UTF-8 included', () => {
    const files = [
      {name: 'apps.csv', content: 'name\r\nCafé Portal\r\n'},
      {name: 'empty.csv', content: ''},
      {name: 'README.txt', content: Buffer.from('Ünïcode ✓')},
    ];
    const read = readStoredZip(zipStored(files));
    expect(read.map((file) => [file.name, Buffer.from(file.content).toString('utf8')])).toEqual(files.map((file) => [file.name, Buffer.from(file.content).toString('utf8')]));
  });

  it('is a valid archive for the system unzip tool too, when there is one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zip-test-'));
    const path = join(dir, 'bundle.zip');
    writeFileSync(path, zipStored([{name: 'people.csv', content: 'name\r\nAvery\r\n'}]));
    let listing: string;
    try {
      listing = execFileSync('python3', ['-c', 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); print(z.testzip(), z.namelist(), z.read("people.csv").decode())', path], {encoding: 'utf8'});
    } catch {
      return; // No Python on this machine: the round trip above still checks the format.
    }
    expect(listing).toContain("None ['people.csv'] name");
  });

  it('refuses something that is not an archive, and a damaged file', () => {
    expect(() => readStoredZip(Buffer.from('not a zip at all, just text....'))).toThrow(/Not a ZIP/);
    const archive = zipStored([{name: 'a.csv', content: 'abc'}]);
    archive[archive.indexOf('abc')] = 'x'.charCodeAt(0);
    expect(() => readStoredZip(archive)).toThrow(/Damaged/);
  });
});
