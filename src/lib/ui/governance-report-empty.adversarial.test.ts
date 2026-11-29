import {describe, expect, it} from 'vitest';
import {SCORING_VERSION} from '@/lib/constants';
import {createTestDb} from '@/lib/db/test-db';
import {governanceHistory} from '@/lib/services/governance-history';
import type {HistoryPage} from './api-client';
import {governanceReport} from './governance-report';

/** ADV38 AC4 ("an empty inventory never shows a healthy state") on the board-ready report. Fictional data only. */

describe('ADV38 the Governance report of an empty inventory', () => {
  it('ADV38-9 AC4: an empty inventory is never described in all-clear terms', async () => {
    const t = await createTestDb();
    const history = JSON.parse(JSON.stringify(await governanceHistory(t.db, t.workspaceId, {}, '2026-11-29'))) as HistoryPage;
    const report = governanceReport({
      workspaceName: 'Northwind',
      apps: [],
      activePersonIds: [],
      notices: [],
      sources: [],
      history,
      scoringVersion: SCORING_VERSION.v1,
      today: '2026-11-29',
      generatedAt: '2026-11-29T09:00:00.000Z',
    });
    const said = report.sections.flatMap((section) => section.blocks.flatMap((block) => ('empty' in block && block.empty ? [block.empty] : [])));
    // "Every application has an active backup owner" is true of nothing: it reads as an all-clear on an empty register.
    expect(said.filter((line) => /^Every |^Nothing has passed/.test(line))).toEqual([]);
  }, 60_000);
});
