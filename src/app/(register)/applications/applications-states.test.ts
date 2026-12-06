import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {DEFAULT_APP_LIST_VIEW} from '@/lib/ui/catalog';

vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/applications',
  redirect: vi.fn(),
  unstable_rethrow: vi.fn(),
}));
vi.mock('../actions', () => ({unarchiveAppAction: vi.fn(), dryRunAppImportAction: vi.fn(), importAppsAction: vi.fn(), createAppAction: vi.fn()}));

/** [77] The Applications header and view switch in the states a test page cannot easily reach. Fictional data only. */

const APP = {
  id: '00000000-0000-4000-8000-0000000000aa',
  name: 'Harbour Bookings',
  kind: 'in_house',
  category: 'Bookings',
  vendor: null,
  criticality: null,
  owner: {id: '00000000-0000-4000-8000-0000000000bb', name: 'Avery Owner'},
  noticeDeadline: null,
  renewalDate: null,
  contract: null,
  health: {score: 86, status: 'attention', staleSince: null, hasFailedCheck: false, coverage: {checked: 1, total: 1}},
};

async function render(props: Record<string, unknown>) {
  const {ApplicationsView} = await import('./ApplicationsView');
  return renderToStaticMarkup(
    createElement(ApplicationsView, {
      apps: [APP],
      issues: {},
      archivedApps: [],
      unarchiveKeys: {},
      people: [],
      addKey: 'add-key',
      importKey: 'import-key',
      initialView: DEFAULT_APP_LIST_VIEW,
      isAddOpen: false,
      today: '2026-11-30',
      checked: 'checked 4 min ago',
      ...props,
    } as never),
  );
}

describe('[77] Applications header and view switch', () => {
  it('the header counts the active apps and those that need attention, then says when a source last answered', async () => {
    const html = await render({});
    expect(html).toContain('1 active · ');
    expect(html).toContain('1 needs attention');
    expect(html).toContain('checked 4 min ago');
    expect(html).toContain('Needs attention 1');
  });

  it('when the notices could not be read, nothing is counted as needing attention (or calm): the header and the switch leave the count out and a banner says why', async () => {
    const html = await render({issues: null, checked: 'last check unknown'});
    expect(html).toContain('Notices could not be loaded');
    expect(html).not.toMatch(/needs? attention ·|nothing needs attention/);
    expect(html).toMatch(/>Needs attention</);
    expect(html).toContain('last check unknown');
  });
});

describe('[117] Applications flat inventory row', () => {
  it('an owner who is no longer active here is flagged "Left organisation"; an active owner is not', async () => {
    expect(await render({people: []})).toContain('Left organisation');
    expect(await render({people: [{value: APP.owner.id, label: APP.owner.name}]})).not.toContain('Left organisation');
  });

  it('with no open notice, a score that needs attention says so in the status and is never called calm', async () => {
    const html = await render({people: [{value: APP.owner.id, label: APP.owner.name}]});
    expect(html).toMatch(/>Needs attention</);
    expect(html).not.toContain('No active issues');
  });
});
