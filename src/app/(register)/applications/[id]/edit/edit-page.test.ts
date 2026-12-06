/**
 * [119] The Edit application page beside its "On this page" card: every field stays labelled and in the page, and each
 * link points at its section. Renders the real server page to static markup. Fictional data only.
 */
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {APP_FORM_SECTIONS} from '@/lib/ui/forms';

vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/applications/harbour-id/edit',
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock('@/app/(register)/actions', () => ({updateAppAction: vi.fn()}));
vi.mock('@/lib/ui/api-client', () => ({
  apiClient: () => ({listPeople: async () => [{id: 'p1', name: 'Avery Fictional', email: 'avery@example.test'}]}),
}));
vi.mock('../load-app', () => ({
  loadApp: async () => ({
    id: 'harbour-id',
    name: 'Harbour Bookings',
    kind: 'in_house',
    owner: {id: 'p1', name: 'Avery Fictional'},
    backupOwner: null,
    criticality: null,
    environments: ['production'],
    repositoryUrl: null,
    websiteUrl: null,
    category: 'Bookings',
    vendor: null,
    description: null,
    renewalDate: null,
    noticeDeadline: null,
    billingCycle: null,
    costCents: null,
    runtimeLocation: null,
    dataAndKeys: null,
    whatBreaksIfStopped: null,
  }),
}));

async function renderPage(): Promise<string> {
  const {default: EditAppPage} = await import('./page');
  return renderToStaticMarkup(await EditAppPage({params: Promise.resolve({id: 'harbour-id'})}));
}

describe('[119] the edit page', () => {
  it('keeps every field labelled beside "On this page"', async () => {
    const html = await renderPage();
    for (const label of ['Application name', 'Owner', 'Website', 'Repository', 'Notice deadline', 'Renewal date', 'Cost', 'What breaks if it stops']) {
      expect(html, label).toMatch(new RegExp(`<label[^>]*>[\\s\\S]{0,200}?${label}`));
    }
    expect(html, 'each Environments checkbox has a label tied to it').toMatch(/<label for="[^"]+"[^>]*>Production<\/label>/);
    expect(html).toContain('On this page');
    expect(html).toContain('Save changes');
  });

  it('links each section from "On this page" to its heading', async () => {
    const html = await renderPage();
    for (const {id, title} of APP_FORM_SECTIONS) {
      expect(html, title).toMatch(new RegExp(`<a[^>]*href="#${id}"[^>]*>[\\s\\S]*?${title}`));
      expect(html, title).toMatch(new RegExp(`<h2[^>]*id="${id}"`));
    }
  });
});
