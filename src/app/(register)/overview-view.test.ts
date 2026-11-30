/**
 * [77] The Overview's states the mockup leaves out, rendering the real OverviewView to static markup: data that could
 * not be read, a deadline that needs you today, and open notices that are not urgent. Fictional data only.
 */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {MATCH_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';

vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/',
  redirect: vi.fn(),
  unstable_rethrow: vi.fn(),
}));
vi.mock('./actions', () => ({loadDemoDataAction: vi.fn(), dismissChecklistAction: vi.fn(), createAppAction: vi.fn(), dryRunAppImportAction: vi.fn(), importAppsAction: vi.fn()}));

const TODAY = '2026-11-28';
const NOW = '2026-11-28T12:00:00.000Z';

const app = (name: string) => ({id: `${name}-id`, name, noticeDeadline: null, renewalDate: null, health: {score: null, hasFailedCheck: false}, contract: null});

const notice = (title: string, severity: string, appName: string, extra: {category?: string; dueOn?: string} = {}) => ({
  id: `${title}-id`,
  title,
  severity,
  category: extra.category ?? NOTICE_CATEGORY.security,
  dueOn: extra.dueOn ?? null,
  sourceName: 'OSV',
  externalId: 'GHSA-xxxx',
  lastSeenAt: '2026-11-28T09:00:00Z',
  matches: [
    {
      id: `${title}-match`,
      app: {id: `${appName}-id`, name: appName},
      status: MATCH_STATUS.new,
      resolvedAt: null,
      matchReason: `${appName} uses something ${title} names.`,
      firstSeenAt: '2026-11-28T11:40:00Z',
      snoozedUntil: null,
      statusChangedAt: null,
    },
  ],
});

/** The page's own markup, before the (closed) Add and Import dialogs, as text. */
async function renderText(props: {apps: unknown[]; notices: unknown[]; sources?: unknown[] | null; activity?: unknown[] | null}): Promise<{html: string; text: string}> {
  const {OverviewView} = await import('./OverviewView');
  const page = renderToStaticMarkup(
    createElement(OverviewView, {sources: [], activity: [], people: [], addKey: 'add', importKey: 'import', onboarding: null, today: TODAY, now: NOW, ...props} as never),
  );
  const dialogs = page.indexOf('data-astryx-layer-root');
  const html = dialogs === -1 ? page : page.slice(0, dialogs);
  return {html, text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')};
}

describe('[77] Overview states', () => {
  it('sources and history that could not be read: the header says so, linked to Settings › Sources, the hero is not calm, and Recently says it could not load', async () => {
    const {html, text} = await renderText({apps: [app('Portal')], notices: [], sources: null, activity: null});
    expect(html).toMatch(/<a [^>]*href="\/settings\?section=sources"[^>]*>(<[^>]+>)*Could not read the sources just now/);
    expect(text).toContain('Nothing needs you today, but some data is out of date');
    expect(text).toContain('Activity could not be loaded');
  });

  it('a deadline that needs you today shows how soon it is and "Record decision" on the application\'s Licences tab, never "Review notice"', async () => {
    const {html, text} = await renderText({apps: [app('Payroll Cloud')], notices: [notice('Payroll Cloud: cancellation deadline on 2026-12-04', NOTICE_SEVERITY.medium, 'Payroll Cloud', {category: NOTICE_CATEGORY.deadline, dueOn: '2026-12-04'})]});
    expect(text).toContain('1 needs you today');
    expect(text).toContain('Due in 6 days');
    expect(text).toContain('Decide on renewal · Payroll Cloud');
    expect(html).toMatch(/href="\/applications\/Payroll%20Cloud-id\?tab=licence"[^>]*>(<[^>]+>)*Record decision/);
    expect(text).not.toContain('Review notice');
  });

  it('open notices that are not urgent leave the hero calm, counted as notices to look at; a security row says its advisory, source and how long ago it was found', async () => {
    const calm = await renderText({apps: [app('Portal')], notices: [notice('Minor header', NOTICE_SEVERITY.low, 'Portal'), notice('Old cookie flag', NOTICE_SEVERITY.medium, 'Portal')]});
    expect(calm.text).toContain('Nothing needs you today');
    expect(calm.text).toContain('2 open notices to look at');
    expect(calm.text).not.toMatch(/\d+ needs? you today/);

    const urgent = await renderText({apps: [app('Portal')], notices: [notice('Request smuggling', NOTICE_SEVERITY.critical, 'Portal')]});
    expect(urgent.text).toContain('GHSA-xxxx · OSV · found 20 min ago');
  });
});
