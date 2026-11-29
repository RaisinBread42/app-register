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

/**
 * [39] Adversarial: spec §5 Journey E step 17 ("First-run & empty state: ... offer manual add or CSV import") and
 * AC5 ("importing into an empty workspace"). The Applications page of an empty workspace must offer Import CSV.
 */
describe('[39] adversarial: CSV import on an empty register', () => {
  const render = async (hasApps: boolean) => {
    const {ApplicationsView} = await import('./ApplicationsView');
    const app = {
      id: '00000000-0000-4000-8000-0000000000aa',
      name: 'Northwind Portal',
      kind: 'saas',
      owner: {id: '00000000-0000-4000-8000-0000000000bb', name: 'Avery Owner'},
      backupOwner: null,
      environments: [],
      health: {score: 100, status: 'healthy', coverage: {}, findings: []},
      contract: null,
    };
    return renderToStaticMarkup(
      createElement(ApplicationsView, {
        apps: hasApps ? [app] : [],
        issues: {},
        archivedApps: [],
        unarchiveKeys: {},
        people: [],
        addKey: 'add-key',
        importKey: 'import-key',
        initialView: DEFAULT_APP_LIST_VIEW,
        isAddOpen: false,
        today: '2026-11-29',
      } as never),
    );
  };

  it('control: a register with applications offers Import CSV', async () => {
    expect(await render(true)).toContain('Import CSV');
  });

  it('an empty workspace offers Import CSV, as the first-run journey and the round trip need', async () => {
    const html = await render(false);
    expect(html).toContain('Add application');
    expect(html).toContain('Import CSV');
  });
});
