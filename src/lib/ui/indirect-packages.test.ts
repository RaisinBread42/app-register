import {describe, expect, it} from 'vitest';
import {DEPENDENCY_CHECK_ERROR} from '@/lib/constants';
import type {IndirectSummary} from './api-client';
import {indirectLine, noAdvisoriesWords} from './indirect-packages';

/** [130] The words of the Indirect section when OSV has not answered: unknown never reads as a pass. Fictional data only. */

const NOW = new Date('2026-11-30T12:00:00.000Z');
const summary = (counts: Partial<IndirectSummary>): IndirectSummary => ({readAt: '2026-11-28T12:00:00.000Z', count: 312, atRisk: 0, notChecked: 0, failed: 0, withAdvisories: [], ...counts});

describe('[130] indirect package words', () => {
  it('edge: the header names the indirect packages not checked yet and those whose check failed, and says neither when OSV answered for all', () => {
    expect(indirectLine(summary({atRisk: 1, notChecked: 4, failed: 3}), NOW)).toBe(
      '312 indirect packages read from the lockfile · read 2 days ago · 1 at risk · 4 not checked yet · check failed for 3; will retry',
    );
    expect(indirectLine(summary({}), NOW)).toBe('312 indirect packages read from the lockfile · read 2 days ago');
  });

  it('edge: a package with no advisory listed says "No advisories" only once OSV answered for it; otherwise that its check failed or that it is not checked yet', () => {
    expect(noAdvisoriesWords({checkedAt: '2026-11-29T08:00:00.000Z', checkError: null})).toBe('No advisories');
    expect(noAdvisoriesWords({checkedAt: '2026-11-29T08:00:00.000Z', checkError: DEPENDENCY_CHECK_ERROR.unavailable})).toBe('Check failed; will retry');
    expect(noAdvisoriesWords({checkedAt: null, checkError: DEPENDENCY_CHECK_ERROR.unavailable})).toBe('Check failed; will retry');
    expect(noAdvisoriesWords({checkedAt: null, checkError: null})).toBe('Not checked yet');
  });
});
