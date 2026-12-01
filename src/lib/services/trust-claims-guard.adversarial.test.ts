import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';

/**
 * ADV41 (adversarial, [41] AC4): docs/api.md promises that a test fails if the product or the docs start to claim a
 * compliance badge. This puts plain claims of that kind in a docs page for the length of one run of the real guard
 * (personal-data.test.ts › AC4), then removes the page. The guard should fail on each; it passes.
 * Every claim word is put together at run time, so this file itself never trips the guard it probes.
 */

// The probe page lives outside docs/, so a guard run elsewhere at the same time never sees it; only the guard run
// below is pointed at it (TRUST_PROBE_DIR), and there it is read like any docs page.
const PROBE_DIR = mkdtempSync(join(tmpdir(), 'adv41-'));
const PROBE = join(PROBE_DIR, 'adv41-trust-probe.md');
const word = (...parts: string[]) => parts.join('');
const BADGE_PAST = word('cert', 'ified');
const ISO = word('IS', 'O 27', '001');
const SOC_SPACE = word('SO', 'C 2');
const SOC_HYPHEN = word('SO', 'C-2');
const CLAIMS = [
  `App Register is ${ISO} ${BADGE_PAST}: not a promise, a fact.`,
  `Our hosting is ${SOC_HYPHEN} Type II audited every year.`,
  'App Register is Cyber Essentials Plus accredited.',
];

/** Runs the real AC4 guard with one probe page beside docs/; true when the guard failed. */
function guardFailsWith(lines: string[]): boolean {
  writeFileSync(PROBE, `# Trust\n\n${lines.join('\n\n')}\n`);
  try {
    const run = spawnSync('npx', ['vitest', 'run', 'src/lib/services/personal-data.test.ts', '-t', 'AC4'], {encoding: 'utf8', timeout: 120_000, env: {...process.env, TRUST_PROBE_DIR: PROBE_DIR}});
    return run.status !== 0;
  } finally {
    rmSync(PROBE, {force: true});
  }
}

describe('ADV41 trust-claims guard', () => {
  it('ADV41-13 control: with no probe page the guard passes, and it fails on a claim it knows', () => {
    expect({clean: guardFailsWith([]), known: guardFailsWith([`App Register is ${SOC_SPACE} Type II ${BADGE_PAST}.`])}).toEqual({clean: false, known: true});
  }, 300_000);

  it('ADV41-13 the AC4 guard fails on each plain claim of a compliance badge in a docs page', () => {
    const missed = CLAIMS.filter((claim) => !guardFailsWith([claim]));
    expect(missed).toEqual([]);
  }, 400_000);
});
