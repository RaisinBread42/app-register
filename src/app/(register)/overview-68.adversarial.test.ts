/**
 * Adversarial tests for [68] Overview redesign, rendering the real OverviewView to static markup. Fictional data only.
 * Left uncommitted on purpose: each failing test is a finding (see the report).
 */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {MATCH_STATUS, MONITORING_SOURCE_STATUS, NOTICE_SEVERITY} from '@/lib/constants';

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

type Contract = {cancellationDeadline: string; isDeadlinePassed: boolean; isOverdue: boolean; decision: null};
const app = (name: string, extra: {noticeDeadline?: string; renewalDate?: string; contract?: Contract} = {}) => ({
  id: `${name.toLowerCase().replace(/\s+/g, '-')}-id`,
  name,
  noticeDeadline: extra.noticeDeadline ?? null,
  renewalDate: extra.renewalDate ?? null,
  health: {score: 90},
  contract: extra.contract ?? null,
});

const notice = (title: string, severity: string, appName: string, status: string = MATCH_STATUS.new, category = 'security') => ({
  id: `${title}-id`,
  title,
  severity,
  category,
  dueOn: null,
  sourceName: 'OSV',
  externalId: null,
  lastSeenAt: '2026-11-28T09:00:00Z',
  matches: [
    {
      id: `${title}-match`,
      app: {id: `${appName.toLowerCase()}-id`, name: appName},
      status,
      resolvedAt: null,
      matchReason: `${appName} uses something ${title} names.`,
      firstSeenAt: '2026-11-28T09:00:00Z',
      snoozedUntil: status === MATCH_STATUS.snoozed ? '2026-12-05' : null,
      statusChangedAt: null,
    },
  ],
});

const source = (lastRefreshedAt: string) => ({id: 'osv', name: 'OSV.dev', monitors: 'Dependencies', status: MONITORING_SOURCE_STATUS.reachable, lastRefreshedAt, appNames: ['Portal'], url: 'https://osv.dev'});

/** The page's own markup: everything before the (closed) Add and Import dialogs that the view also renders. */
async function renderMain(props: {apps: unknown[]; notices: unknown[]; sources?: unknown[] | null}): Promise<string> {
  const {OverviewView} = await import('./OverviewView');
  const html = renderToStaticMarkup(
    createElement(OverviewView, {sources: [], activity: [], people: [], addKey: 'add', importKey: 'import', onboarding: null, today: TODAY, now: NOW, ...props} as never),
  );
  const dialogs = html.indexOf('data-astryx-layer-root');
  return dialogs === -1 ? html : html.slice(0, dialogs);
}

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const primaries = (html: string) => html.match(/data-variant="primary"[^>]*data-astryx-pressable/g) ?? [];

describe('[68] adversarial: the Overview hero', () => {
  it('ADV68-R1 AC2: a deadline passed with no decision (its notice snoozed) is not the calm state: the hero names it instead of "Nothing needs you today"', async () => {
    // The [34] Deadline notice for Payroll Cloud was snoozed for a week; the contract still has no decision.
    // Decided in [68]: overdue is the loudest state (brand.md), so the page is not calm and its red badge stays.
    const apps = [app('Payroll Cloud', {noticeDeadline: '2026-11-20', contract: {cancellationDeadline: '2026-11-20', isDeadlinePassed: true, isOverdue: true, decision: null}})];
    const notices = [notice('Payroll Cloud: the cancellation deadline passed on 2026-11-20 with no decision', NOTICE_SEVERITY.high, 'Payroll Cloud', MATCH_STATUS.snoozed, 'deadline')];
    const text = textOf(await renderMain({apps, notices, sources: [source('2026-11-28T08:00:00.000Z')]}));
    expect(text).toContain('1 notice deadline passed with no decision');
    expect(text).not.toContain('Nothing needs you today');
  });

  it('ADV68-R1b AC2: with nothing open, nothing overdue and a source that answered today, the calm state shows and nothing on the page is red', async () => {
    const apps = [app('Payroll Cloud', {renewalDate: '2026-12-20'})];
    const html = await renderMain({apps, notices: [], sources: [source('2026-11-28T08:00:00.000Z')]});
    expect(textOf(html)).toContain('Nothing needs you today');
    expect(html.match(/data-variant="(error|red)"[^>]*>/g) ?? [], 'AC2: nothing on the calm page is red').toEqual([]);
  });

  it('ADV68-R2 AC1: with open notices and a source out of date, the count and the queue are still the first content of the page', async () => {
    const apps = [app('Portal')];
    const notices = [notice('Request smuggling', NOTICE_SEVERITY.critical, 'Portal'), notice('Prototype pollution', NOTICE_SEVERITY.high, 'Portal')];
    // Last answered three days ago: older than the 36-hour freshness window, so one source is out of date.
    const text = textOf(await renderMain({apps, notices, sources: [source('2026-11-25T08:00:00.000Z')]}));
    const afterTitle = text.slice(text.indexOf('Overview Checked'));
    const count = afterTitle.indexOf('2 need you today');
    const banner = afterTitle.indexOf('1 source is out of date');
    expect(count, 'precondition: the count shows').toBeGreaterThan(-1);
    expect(banner, 'precondition: the stale-source banner shows').toBeGreaterThan(-1);
    // screens.md puts source freshness 3rd and quiet; AC1 puts the count and the queue first.
    expect(count, 'AC1: the count comes before the stale-source banner').toBeLessThan(banner);
  });

  it('ADV68-R3 with an open notice the Overview has exactly one primary action; calm, it has none and links to the Notices inbox', async () => {
    const withQueue = await renderMain({apps: [app('Portal')], notices: [notice('Request smuggling', NOTICE_SEVERITY.critical, 'Portal')]});
    expect(primaries(withQueue), 'with an open notice there is exactly one primary').toHaveLength(1);
    // Decided in [68]: calm by default (brand.md); with nothing to act on no button is primary, and the way on is a link.
    const calm = await renderMain({apps: [app('Portal')], notices: []});
    expect(primaries(calm), 'nothing to act on, nothing primary').toHaveLength(0);
    expect(calm).toMatch(/href="\/notices"/);
  });

  it('ADV68-R4 each queue row\'s "Review notice" is described by its own row\'s title line, so a screen reader can tell the five apart (WCAG 2.4.4)', async () => {
    const titles = ['Request smuggling', 'Prototype pollution', 'Certificate expires'];
    const html = await renderMain({apps: [app('Portal')], notices: titles.map((title) => notice(title, NOTICE_SEVERITY.high, 'Portal'))});
    const reviews = [...html.matchAll(/<a [^>]*>(?:(?!<\/a>).)*Review notice(?:(?!<\/a>).)*<\/a>/g)].map(([tag]) => /aria-describedby="([^"]+)"/.exec(tag)?.[1]);
    expect(reviews, 'precondition: one "Review notice" per row').toHaveLength(3);
    // [77] The title line is "Title · Application", the application a link inside it.
    const described = reviews.map((id) => (id ? textOf(new RegExp(`id="${id}"[^>]*>(.*?</a>)`).exec(html)?.[1] ?? '').trim() : undefined));
    expect(described).toEqual(titles.map((title) => `${title} · Portal`));
  });

  it('ADV68-R5 (reasoned) with only snoozed notices, the calm Overview still counts them and links to them, as it did before [68]', async () => {
    const html = await renderMain({apps: [app('Portal')], notices: [notice('Request smuggling', NOTICE_SEVERITY.critical, 'Portal', MATCH_STATUS.snoozed)]});
    expect(textOf(html), 'precondition: the snoozed count is on the calm hero').toContain('1 snoozed');
    expect(html, 'a link to the snoozed notices (status=snoozed)').toMatch(/href="\/notices\?[^"]*status=snoozed/);
  });
});
