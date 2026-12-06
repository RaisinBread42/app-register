import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {APP_LIST_SORT} from '@/lib/constants';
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

const ACTIVE = [{value: APP.owner.id, label: APP.owner.name}];
const NOT_SCORED = {score: null, status: 'na', staleSince: null, hasFailedCheck: false, scoringVersion: 'v1', coverage: {checked: 0, total: 0}, dimensions: {}};
const HEALTHY = {score: 100, status: 'ok', coverage: {checked: 2, total: 2}};
/** APP with this health (unscored unless said) and any other fields changed. */
const appWith = (health: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({...APP, health: {...NOT_SCORED, ...health}, ...extra});
/** An open notice a person entered, of this severity: the app's most severe one. */
const noticeOf = (severity: string) => ({[APP.id]: {matchId: '00000000-0000-4000-8000-0000000000cc', severity, title: 'Support fee rises', category: 'pricing', dueOn: null}});
/** A cancellation deadline that passed with no decision (its notice snoozed, so not open). */
const PASSED_DEADLINE = {
  noticeDeadline: '2026-11-01',
  contract: {cancellationDeadline: '2026-11-01', isDeadlineManual: false, isDeadlinePassed: true, isOverdue: true, decision: null, renewalDate: '2026-12-01', noticePeriodDays: 30, isAutoRenew: true, timeZone: 'UTC'},
};

/** The app's table row (markup), found by its name; group header rows have no app name. */
function rowHtml(html: string): string {
  const row = html.slice(html.indexOf('<tbody')).split('<tr').find((part) => part.includes(`>${APP.name}<`));
  expect(row, 'the app has a row').toBeDefined();
  return row!;
}
/** One cell of the app's row, by column: 1 Status, 2 Highest issue, 3 Health. */
const cellHtml = (html: string, column: number) => `<td${rowHtml(html).split('<td').slice(1)[column]}`;
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const STATUS = 1;
const HEALTH = 3;

describe('[117] Applications flat inventory row', () => {
  it('an owner who is no longer active here is flagged "Left organisation"; an active owner is not', async () => {
    expect(await render({people: []})).toContain('Left organisation');
    expect(await render({people: ACTIVE})).not.toContain('Left organisation');
  });

  it('with no open notice, the Status of a score that needs attention says so in amber and is never called calm', async () => {
    const status = cellHtml(await render({people: ACTIVE}), STATUS);
    expect(textOf(status)).toBe('Needs attention');
    expect(status).toContain('data-variant="warning"');
    expect(status).toContain('var(--color-text-warning)');
  });

  it('[31] an unscored app whose check failed says "Check failed" in its Status and Health, louder than a low notice', async () => {
    const html = await render({apps: [appWith({hasFailedCheck: true, coverage: {checked: 0, total: 1}})], issues: noticeOf('low'), people: ACTIVE});
    expect(textOf(cellHtml(html, STATUS))).toBe('Check failed');
    expect(cellHtml(html, STATUS), 'in amber').toContain('var(--color-text-warning)');
    expect(textOf(cellHtml(html, HEALTH))).toBe('— Check failed 0 of 1 checked');
  });

  it('[23] an app whose check failed never reads "No checks": it is monitored, just not checked', async () => {
    const html = await render({apps: [appWith({hasFailedCheck: true})], people: ACTIVE});
    expect(textOf(rowHtml(html))).not.toContain('No checks');
    expect(textOf(cellHtml(html, HEALTH))).toBe('— Check failed');
  });

  it('spec §8: an app with too little checked says "Insufficient data", also when it has an open notice; "No checks" only when nothing can be checked', async () => {
    const insufficient = await render({apps: [appWith({scoringVersion: 'v2', coverage: {checked: 0, total: 2}})], issues: noticeOf('low'), people: ACTIVE});
    expect(textOf(cellHtml(insufficient, HEALTH))).toBe('— Insufficient data 0 of 2 checked');
    const unchecked = await render({apps: [appWith({})], people: ACTIVE});
    expect(textOf(cellHtml(unchecked, HEALTH))).toBe('— Not monitored No checks');
  });

  it('when the notices could not be read, no row is shown as calm: its Status reads "Notices not loaded" in grey, with no green dot', async () => {
    const html = await render({apps: [appWith(HEALTHY)], issues: null, people: ACTIVE});
    expect(html, 'precondition: the page says the notices are missing').toContain('Notices could not be loaded');
    const row = rowHtml(html);
    expect(row, 'no green status dot').not.toContain('data-variant="success"');
    expect(row, 'no status word in the success colour').not.toContain('var(--color-text-success)');
    expect(cellHtml(html, STATUS)).toContain('data-color="secondary"');
    expect(textOf(cellHtml(html, STATUS)), 'it says why, not an all-clear').toBe('Notices not loaded');
  });

  it('an app in Need attention because its notice deadline passed with no decision is never shown calm: its Status says the deadline passed, in red', async () => {
    // Its deadline notice is snoozed (not open), and v2 weighs the deadline little on a low-criticality app: score 95.
    const html = await render({apps: [appWith({...HEALTHY, score: 95, scoringVersion: 'v2'}, PASSED_DEADLINE)], people: ACTIVE});
    expect(html, 'precondition: the list files it under Need attention').toContain('Need attention · 1');
    const row = rowHtml(html);
    expect(row, 'no green status dot').not.toContain('data-variant="success"');
    expect(row, 'no status word in the success colour').not.toContain('var(--color-text-success)');
    expect(textOf(cellHtml(html, STATUS))).toBe('Notice deadline passed');
    expect(cellHtml(html, STATUS)).toContain('var(--color-text-error)');
  });

  it('a healthy app with no open notice, no passed deadline and no failed check is the one calm Status, in green', async () => {
    const status = cellHtml(await render({apps: [appWith(HEALTHY)], people: ACTIVE}), STATUS);
    expect(textOf(status)).toBe('No active issues');
    expect(status).toContain('data-variant="success"');
  });

  it('the Status shows the louder of the notice and the health: a critical score with a low notice reads Critical in red', async () => {
    const status = cellHtml(await render({apps: [appWith({score: 40, status: 'critical', coverage: {checked: 1, total: 1}})], issues: noticeOf('low'), people: ACTIVE}), STATUS);
    expect(textOf(status)).toBe('Critical');
    expect(status).toContain('var(--color-text-error)');
  });

  it('a notice\'s severity reads as on Notices, Overview and the application\'s page: Critical solid red, High red, Medium amber, Low blue', async () => {
    const variants = {critical: 'error', high: 'red', medium: 'yellow', low: 'blue'};
    for (const [severity, variant] of Object.entries(variants)) {
      const status = cellHtml(await render({apps: [appWith(HEALTHY)], issues: noticeOf(severity), people: ACTIVE}), STATUS);
      expect(textOf(status), severity).toBe(severity.charAt(0).toUpperCase() + severity.slice(1));
      expect(status, severity).toContain(`data-variant="${variant}"`);
    }
  });

  it('ADV31-E2: a critical score stays red once its reading is stale; a score that needs attention is amber', async () => {
    const critical = cellHtml(await render({apps: [appWith({score: 58, status: 'critical', staleSince: '2026-11-20T00:00:00.000Z', hasFailedCheck: true, coverage: {checked: 1, total: 1}})], people: ACTIVE}), HEALTH);
    expect(critical.match(/<span[^>]*>58<\/span>/)?.[0], 'the score stays red').toContain('var(--color-text-error)');
    const attention = cellHtml(await render({people: ACTIVE}), HEALTH);
    expect(attention.match(/<span[^>]*>86<\/span>/)?.[0], 'the score is amber').toContain('var(--color-text-warning)');
  });

  it('the list\'s live region says how many show and in what order, so a new sort is announced', async () => {
    const html = await render({initialView: {...DEFAULT_APP_LIST_VIEW, sort: APP_LIST_SORT.name}});
    const start = html.lastIndexOf('<', html.indexOf('role="status"', html.indexOf('<tbody')));
    expect(textOf(html.slice(start, html.indexOf('</div>', start)))).toBe('Showing 1 of 1 application Sorted by name (A–Z)');
  });
});
