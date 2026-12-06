import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {failureLine, MISSING_KEY} from '../../../.github/actions/deploy-report/deploy-report.mjs';

/** [153] A deploy report that fails says so where people look: the run's summary, with the likely cause of a missing key. */

const SCRIPT = fileURLToPath(new URL('../../../.github/actions/deploy-report/deploy-report.mjs', import.meta.url));
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const IN_GITHUB_ACTIONS = {GITHUB_ACTIONS: 'true'};

describe('[153] a failed deploy report', () => {
  it('AC1: in GitHub Actions it is an error annotation, so the run summary shows it though continue-on-error keeps the run green', () => {
    expect(failureLine('App Register answered 401: Unauthorized', IN_GITHUB_ACTIONS)).toBe(
      '::error title=App Register deploy report failed::App Register deploy report failed: App Register answered 401: Unauthorized',
    );
  });

  it('AC1: outside GitHub Actions it is a plain line', () => {
    expect(failureLine('App Register answered 401: Unauthorized', {})).toBe('App Register deploy report failed: App Register answered 401: Unauthorized');
  });

  it('keeps the annotation on one line when the message has a line break or a percent sign', () => {
    expect(failureLine('first\nsecond 100%', IN_GITHUB_ACTIONS)).toBe('::error title=App Register deploy report failed::App Register deploy report failed: first%0Asecond 100%25');
  });

  it('AC2: an empty key fails naming the likely cause, an environment secret the job does not name, as an annotation', () => {
    const run = spawnSync(process.execPath, [SCRIPT], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, ...IN_GITHUB_ACTIONS, APP_REGISTER_URL: 'https://register.example.test', APP_REGISTER_DEPLOY_KEY: ' ', DEPLOY_LOCKFILE: 'package-lock.json'},
    });
    expect(run.status).toBe(1);
    expect(run.stderr.trim()).toBe(`::error title=App Register deploy report failed::App Register deploy report failed: ${MISSING_KEY}`);
    expect(MISSING_KEY).toContain('`environment: <that environment>`');
    expect(MISSING_KEY).toContain('repository secret');
  });
});
