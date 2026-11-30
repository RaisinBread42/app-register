import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/governance',
  redirect: vi.fn(),
  unstable_rethrow: vi.fn(),
}));

/** [78] The Governance Board in the states an e2e page cannot easily reach: failed to load, demo data, calm and empty. Fictional data only. */

const OWNER = {id: '00000000-0000-4000-8000-0000000000bb', name: 'Avery Owner'};
const BACKUP = {id: '00000000-0000-4000-8000-0000000000cc', name: 'Blake Backup'};
const APP = {
  id: '00000000-0000-4000-8000-0000000000aa',
  name: 'Harbour Bookings',
  kind: 'in_house',
  owner: OWNER,
  backupOwner: BACKUP,
  noticeDeadline: null,
  renewalDate: null,
  contract: null,
  health: {score: 100, status: 'ok', staleSince: null, hasFailedCheck: false, coverage: {checked: 1, total: 1}},
};

async function render(props: Record<string, unknown>) {
  const {GovernanceView} = await import('./GovernanceView');
  return renderToStaticMarkup(
    createElement(GovernanceView, {apps: [APP], activePersonIds: [OWNER.id, BACKUP.id], notices: [], sources: [], today: '2026-11-30', now: '2026-11-30T10:00:00Z', ...props} as never),
  );
}

describe('[78] Governance states', () => {
  it('failed to load: when apps, people or notices could not be read, it says so and counts nothing (no summary, no hero, no figures), and the reports stay', async () => {
    for (const missing of ['apps', 'activePersonIds', 'notices']) {
      const html = await render({[missing]: null});
      expect(html, missing).toContain('The board could not be loaded');
      expect(html, missing).not.toContain('Executive summary');
      expect(html, missing).not.toContain('need a decision');
      expect(html, missing).not.toContain('Nothing needs a decision');
      expect(html, missing).toContain('Export PDF');
    }
  });

  it('demo data: Portfolio CSV is not offered, and the page says why in words', async () => {
    const html = await render({hasDemoData: true});
    expect(html).not.toContain('Portfolio CSV</');
    expect(html).toContain('Portfolio CSV is left out while demo data is loaded.');
    expect(await render({})).toContain('Portfolio CSV');
  });

  it('calm: with owners and backups active and nothing open, the hero says nothing needs a decision, in words, and nothing is primary', async () => {
    const html = await render({});
    expect(html).toContain('Nothing needs a decision');
    expect(html).not.toContain('data-variant="primary"');
    // Control: one backup gap is a decision, and its step is the one primary.
    const gap = await render({apps: [{...APP, backupOwner: null}]});
    expect(gap).toContain('1</span> needs a decision');
    expect(gap.match(/data-variant="primary"/g)).toHaveLength(1);
  });

  it('empty (first run): no applications says there is nothing to report yet and points to Applications; no figures are shown', async () => {
    const html = await render({apps: []});
    expect(html).toContain('Nothing to report yet');
    expect(html).toContain('No applications are registered yet.');
    expect(html).not.toContain('Portfolio health');
  });
});
