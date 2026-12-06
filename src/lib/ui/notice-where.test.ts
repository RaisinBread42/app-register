import {describe, expect, it} from 'vitest';
import {MATCH_CONFIDENCE, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_ORIGIN, NOTICE_SEVERITY, NOTICE_SOURCE, REPOSITORY_FIX, type RepositoryFix} from '@/lib/constants';
import type {Notice, NoticeMatch, WhereItRuns} from './api-client';
import {fixInstructions} from './fix-instructions';
import {whereItRunsLine} from './notice-where';

/** [150] The words of a notice's "where it runs" line, and the copied fix instructions that carry it. Fictional data only. */

const NOW = new Date('2026-12-06T21:00:00Z');
const DEPLOYED = '2026-12-06T13:00:00Z';
const COMMIT = '859c8970aa1b2c3d4e5f60718293a4b5c6d7e8f9';

const where = (fix: RepositoryFix | null, versions: string[] = ['7.1.2'], deploy: Partial<NonNullable<WhereItRuns['deploy']>> = {}): WhereItRuns => ({
  deploy: {environment: 'production', branch: 'release', commit: COMMIT, deployedAt: DEPLOYED, ...deploy},
  repository: fix === null ? null : {branch: 'develop', readAt: DEPLOYED, versions, fix},
});

describe('[150] where it runs', () => {
  it('AC3/AC4: names the production deploy, then that the repository already has the fix and what clears it', () => {
    expect(whereItRunsLine(where(REPOSITORY_FIX.fixed), 'cross-spawn', NOW)).toBe(
      'In production (release branch, commit 859c897), deployed 8 h ago. develop already has cross-spawn 7.1.2: release develop to production to clear this.',
    );
  });

  it('AC4: the repository has it too, no longer has it, or has a version not known to fix it', () => {
    const repository = (fix: RepositoryFix, versions?: string[]) => whereItRunsLine({...where(fix, versions), deploy: null}, 'cross-spawn', NOW);
    expect(repository(REPOSITORY_FIX.same, ['7.0.6'])).toBe('develop has it too: fix it there.');
    expect(repository(REPOSITORY_FIX.gone, [])).toBe('develop no longer has cross-spawn: release develop to production to clear this.');
    expect(repository(REPOSITORY_FIX.other, ['0.20.4'])).toBe('develop has cross-spawn 0.20.4; App Register cannot confirm it fixes this: check before releasing.');
  });

  it('with no branch or a commit that is not a git commit, names neither; with nothing known, there is no line', () => {
    expect(whereItRunsLine(where(null, [], {branch: null}), 'xlsx', NOW)).toBe('In production (commit 859c897), deployed 8 h ago.');
    expect(whereItRunsLine(where(null, [], {branch: null, commit: 'build of Friday'}), 'xlsx', NOW)).toBe('In production, deployed 8 h ago.');
    expect(whereItRunsLine({deploy: null, repository: {branch: null, readAt: DEPLOYED, versions: ['7.1.2'], fix: REPOSITORY_FIX.fixed}}, 'cross-spawn', NOW)).toBe(
      'The repository already has cross-spawn 7.1.2: release it to production to clear this.',
    );
    expect(whereItRunsLine({deploy: null, repository: null}, 'xlsx', NOW)).toBeNull();
    expect(whereItRunsLine(null, 'xlsx', NOW)).toBeNull();
  });

  it('AC5: the copied fix instructions say where each package runs, per notice when the repository fixes some advisories and not others, and to release the branch rather than change code when it fixes them all', () => {
    const row = (id: string, whereItRuns: WhereItRuns) => {
      const match: NoticeMatch = {
        id: `m-${id}`,
        app: {id: 'a1', name: 'Harbour Lets'},
        component: 'tar',
        version: '7.5.22',
        region: null,
        matchReason: 'Harbour Lets uses tar 7.5.22.',
        confidence: MATCH_CONFIDENCE.high,
        firstSeenAt: DEPLOYED,
        lastSeenAt: DEPLOYED,
        resolvedAt: null,
        status: MATCH_STATUS.new,
        statusNote: null,
        snoozedUntil: null,
        statusChangedAt: null,
        assignee: null,
        whereItRuns,
      };
      const notice = {id, category: NOTICE_CATEGORY.security, severity: NOTICE_SEVERITY.high, title: `Advisory ${id}`, summary: '', source: NOTICE_SOURCE.osv, sourceName: 'OSV', sourceUrl: null, externalId: id, origin: NOTICE_ORIGIN.external, publishedAt: null, dueOn: null, firstSeenAt: DEPLOYED, lastSeenAt: DEPLOYED, resolvedUpstreamAt: null, generatedSummary: null, matches: [match]} satisfies Notice;
      return {notice, match};
    };
    const app = {name: 'Harbour Lets', repositoryUrl: 'https://github.com/octo-org/portal'};
    const same = fixInstructions({app, rows: [row('GHSA-1', where(REPOSITORY_FIX.fixed, ['8.1.3'])), row('GHSA-2', where(REPOSITORY_FIX.fixed, ['8.1.3']))], now: NOW});
    expect(same).toContain('- Where: In production (release branch, commit 859c897), deployed 8 h ago. develop already has tar 8.1.3: release develop to production to clear this.');
    expect(same.match(/Where:/g)).toHaveLength(1);
    // The fix is confirmed waiting on develop for every advisory: no code change, release develop instead.
    expect(same).toContain('1. Do not change the code: develop already has a version at or above every fix the advisory feed lists for these advisories.');
    expect(same).toContain('2. Release develop to production instead.');
    expect(same).not.toContain('Open a pull request');
    const mixed = fixInstructions({app, rows: [row('GHSA-1', where(REPOSITORY_FIX.fixed, ['7.5.24'])), row('GHSA-2', where(REPOSITORY_FIX.other, ['7.5.24']))], now: NOW});
    expect(mixed).toContain('  - Where: In production (release branch, commit 859c897), deployed 8 h ago. develop already has tar 7.5.24: release develop to production to clear this.');
    expect(mixed).toContain('  - Where: In production (release branch, commit 859c897), deployed 8 h ago. develop has tar 7.5.24; App Register cannot confirm it fixes this: check before releasing.');
    // Not confirmed for every advisory: the usual code-change steps.
    expect(mixed).toContain('Open a pull request that changes nothing unrelated.');
    expect(mixed).not.toContain('Do not change the code');
  });
});
