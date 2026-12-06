import {describe, expect, it} from 'vitest';
import {AUDIT_ACTION, COMING_UP_TONE, DATE_KIND, MATCH_STATUS, MONITORING_SOURCE_STATUS, NOTICE_SEVERITY} from '@/lib/constants';
import type {App, AuditEvent, MonitoringSource, Notice} from './api-client';
import {activityLine} from './activity';
import {todayQueue} from './notice-inbox';
import {
  checkStatusLine,
  comingUpTag,
  freshnessLine,
  freshSourcesNote,
  heroFoot,
  isHeroLoud,
  keyNumbers,
  lastSuccessfulCheck,
  portfolioSummary,
  shortDate,
  upcomingDates,
  type DateRowData,
} from './overview';

const TODAY = '2026-11-28';
const NOW = new Date(`${TODAY}T12:00:00Z`);
/** [34] The contract the server derives from a notice deadline with no decision: overdue once it has passed (UTC). */
const contractFor = (extra: Partial<App>) => (extra.noticeDeadline ? {cancellationDeadline: extra.noticeDeadline, isDeadlinePassed: extra.noticeDeadline < TODAY, isOverdue: extra.noticeDeadline < TODAY, decision: null} : null);

const app = (name: string, extra: Partial<App> = {}): App =>
  ({id: `${name}-id`, name, noticeDeadline: null, renewalDate: null, health: {score: null, status: 'unknown', hasFailedCheck: false}, contract: contractFor(extra), ...extra}) as unknown as App;

const notice = (title: string, severity: string, appName: string, status: string = MATCH_STATUS.new, extra: Partial<Notice> = {}, statusChangedAt: string | null = null): Notice =>
  ({
    id: title,
    title,
    severity,
    category: 'security',
    dueOn: null,
    lastSeenAt: '2026-11-28T09:00:00Z',
    matches: [{id: `${title}-m`, app: {id: `${appName}-id`, name: appName}, status, resolvedAt: null, statusChangedAt}],
    ...extra,
  }) as unknown as Notice;

const source = (status: string, lastRefreshedAt: string | null, name = 'x', appNames = ['Portal']): MonitoringSource =>
  ({id: name + status + lastRefreshedAt, name, monitors: 'y', status, lastRefreshedAt, appNames, url: 'https://x.test'}) as MonitoringSource;

const dateRow = (date: string, isOverdue = false): DateRowData => ({appId: 'a', appName: 'Payroll Cloud', date, kind: DATE_KIND.notice, isOverdue, isDecided: false, isAutoRenew: false});

describe('overview', () => {
  it('key numbers: every open notice, snoozed apart, handled in the last 7 days, notice deadlines passed with no decision, sources out of date', () => {
    const notices = [
      notice('A', NOTICE_SEVERITY.critical, 'Portal'),
      notice('B', NOTICE_SEVERITY.low, 'Portal'),
      notice('C', NOTICE_SEVERITY.critical, 'Portal', MATCH_STATUS.snoozed),
      notice('D', NOTICE_SEVERITY.high, 'Portal', MATCH_STATUS.handled, {}, '2026-11-22T10:00:00Z'),
      notice('E', NOTICE_SEVERITY.high, 'Portal', MATCH_STATUS.handled, {}, '2026-11-21T10:00:00Z'),
    ];
    const apps = [app('Soon', {noticeDeadline: '2026-12-20'}), app('Past', {noticeDeadline: '2026-11-01'})];
    const sources = [source(MONITORING_SOURCE_STATUS.unavailable, null), source(MONITORING_SOURCE_STATUS.reachable, '2026-11-28T05:17:00Z')];
    expect(keyNumbers(notices, apps, sources, TODAY)).toEqual({open: 2, snoozed: 1, handledThisWeek: 1, overdue: 1, staleSources: 1});
  });

  it('[77] the hero is red when what needs you today holds a critical notice or a passed deadline; its foot says the order, what is in review and what was handled', () => {
    const high = notice('High', NOTICE_SEVERITY.high, 'Portal', MATCH_STATUS.reviewing);
    const passed = notice('Deadline', NOTICE_SEVERITY.medium, 'Payroll', MATCH_STATUS.new, {category: 'deadline', dueOn: '2026-11-20'} as Partial<Notice>);
    const critical = notice('Critical', NOTICE_SEVERITY.critical, 'Portal');
    expect(isHeroLoud(todayQueue([high], TODAY), TODAY)).toBe(false);
    expect(isHeroLoud(todayQueue([high, passed], TODAY), TODAY)).toBe(true);
    expect(isHeroLoud(todayQueue([high, critical], TODAY), TODAY)).toBe(true);
    expect(heroFoot(todayQueue([high, critical], TODAY), 5)).toBe('Most severe first · 1 in review · 5 handled this week');
    expect(heroFoot(todayQueue([critical], TODAY), 0)).toBe('Most severe first · 0 handled this week');
  });

  it('[77] Coming up lists notice deadlines and renewals in the next 30 days, soonest first, saying when a renewal renews by itself', () => {
    const apps = [
      app('Ledger', {noticeDeadline: '2026-12-23', renewalDate: '2027-01-22'}),
      app('Room Booker', {renewalDate: '2026-12-22', contract: {isAutoRenew: true} as App['contract']}),
      app('Far', {renewalDate: '2027-06-01'}),
    ];
    expect(upcomingDates(apps, TODAY).map((row) => `${row.appName} ${row.kind} ${row.date}${row.isAutoRenew ? ' auto' : ''}`)).toEqual([
      'Room Booker renewal 2026-12-22 auto',
      'Ledger notice 2026-12-23',
    ]);
  });

  it('[68] a coming date reads loudest when its notice deadline passed with no decision, is flagged within 14 days, and is quiet after that', () => {
    expect(comingUpTag(dateRow('2026-11-20', true), TODAY)).toEqual({label: 'Passed with no decision', tone: COMING_UP_TONE.passed});
    expect(comingUpTag(dateRow(TODAY), TODAY)).toEqual({label: 'today', tone: COMING_UP_TONE.soon});
    expect(comingUpTag(dateRow('2026-11-29'), TODAY)).toEqual({label: 'tomorrow', tone: COMING_UP_TONE.soon});
    expect(comingUpTag(dateRow('2026-12-12'), TODAY)).toEqual({label: 'in 14 days', tone: COMING_UP_TONE.soon});
    expect(comingUpTag(dateRow('2026-12-13'), TODAY)).toEqual({label: 'in 15 days', tone: COMING_UP_TONE.later});
  });

  it('[77] Coming up shows a date short ("14 Dec", "3 Jan"), keeping the year only on a passed date from another year', () => {
    expect(shortDate('2026-12-14', TODAY)).toBe('14 Dec');
    expect(shortDate('2027-01-03', TODAY)).toBe('3 Jan');
    expect(shortDate('2026-11-20', TODAY)).toBe('20 Nov');
    expect(shortDate('2025-11-20', TODAY)).toBe('20 Nov 2025');
  });

  it('[77] the portfolio counts the Applications list\'s groups: healthy, need attention, not monitored (never counted healthy)', () => {
    const healthy = app('Scored', {health: {score: 98, status: 'healthy', hasFailedCheck: false} as unknown as App['health']});
    const withNotice = app('Noticed', {health: {score: 98, status: 'healthy', hasFailedCheck: false} as unknown as App['health']});
    const low = app('Low', {health: {score: 60, status: 'attention', hasFailedCheck: false} as unknown as App['health']});
    const summary = portfolioSummary([healthy, withNotice, low, app('Unscored')], [notice('A', NOTICE_SEVERITY.high, 'Noticed')]);
    expect(summary).toEqual({total: 4, healthy: 1, attention: 2, notMonitored: 1});
  });

  it('[77] the footnote names the sources in use that answered recently and how recently; last check is the latest answer, even from a source failing now', () => {
    const osv = source(MONITORING_SOURCE_STATUS.reachable, '2026-11-28T11:40:00Z', 'OSV.dev');
    const eol = source(MONITORING_SOURCE_STATUS.reachable, '2026-11-28T11:20:00Z', 'endoflife.date');
    const unused = source(MONITORING_SOURCE_STATUS.reachable, '2026-11-28T11:50:00Z', 'Azure status', []);
    const old = source(MONITORING_SOURCE_STATUS.reachable, '2026-11-25T11:50:00Z', 'npm registry');
    expect(freshSourcesNote([osv, eol, unused, old], NOW)).toBe('OSV.dev and endoflife.date checked in the last hour');
    expect(freshSourcesNote([osv, source(MONITORING_SOURCE_STATUS.reachable, '2026-11-28T07:30:00Z', 'GitHub')], NOW)).toBe('OSV.dev and GitHub checked in the last 5 hours');
    expect(freshSourcesNote([old], NOW)).toBeNull();
    expect(freshSourcesNote(null, NOW)).toBeNull();
    expect(lastSuccessfulCheck([source(MONITORING_SOURCE_STATUS.reachable, '2026-11-27T05:00:00Z'), source(MONITORING_SOURCE_STATUS.reachable, '2026-11-28T05:00:00Z')])).toBe('2026-11-28T05:00:00Z');
    expect(lastSuccessfulCheck([source(MONITORING_SOURCE_STATUS.unavailable, '2026-11-28T05:00:00Z')])).toBe('2026-11-28T05:00:00Z');
    expect(lastSuccessfulCheck([source(MONITORING_SOURCE_STATUS.unavailable, null), source(MONITORING_SOURCE_STATUS.configured, null)])).toBeNull();
  });

  it('[77] the header says when a source last answered and whether the sources in use are up to date; out of date, unchecked or unreadable says so instead', () => {
    const fresh = (name: string) => source(MONITORING_SOURCE_STATUS.reachable, '2026-11-28T11:56:00Z', name);
    expect(freshnessLine([fresh('a'), fresh('b'), fresh('c')], NOW)).toEqual({checked: 'Checked 4 min ago', state: 'all 3 sources up to date', isOutOfDate: false});
    expect(freshnessLine([fresh('a'), fresh('b'), source(MONITORING_SOURCE_STATUS.unavailable, '2026-11-20T10:00:00Z', 'c')], NOW)).toEqual({
      checked: 'Checked 4 min ago',
      state: '1 of 3 sources out of date',
      isOutOfDate: true,
    });
    expect(freshnessLine([fresh('a'), source(MONITORING_SOURCE_STATUS.configured, null, 'b')], NOW).state).toBe('1 of 2 sources not checked yet');
    expect(freshnessLine([source(MONITORING_SOURCE_STATUS.unavailable, null)], NOW)).toEqual({checked: null, state: 'No source answered on the last check', isOutOfDate: true});
    expect(freshnessLine([], NOW)).toEqual({checked: null, state: 'No source has been checked yet', isOutOfDate: false});
    expect(freshnessLine(null, NOW)).toEqual({checked: null, state: 'Could not read the sources just now', isOutOfDate: true});
  });

  it('a history line says which notice on which app (or which app was archived) and the new status, ending in how long ago; the Governance header never shows a failed run as a success', () => {
    const event = (extra: Partial<AuditEvent>): AuditEvent =>
      ({id: 'e', occurredAt: '2026-11-28T11:40:00Z', actor: 'API key "Ops"', appName: null, noticeTitle: null, toValue: null, ...extra}) as AuditEvent;
    expect(activityLine(event({action: AUDIT_ACTION.noticeStatusChanged, noticeTitle: 'Old TLS', appName: 'Portal', toValue: MATCH_STATUS.reviewing}), NOW)).toEqual({
      summary: 'API key "Ops" changed the status of “Old TLS” on Portal (now Reviewing)',
      when: '20 min ago',
    });
    const archived = activityLine(event({action: AUDIT_ACTION.appArchived, appName: 'Room Booker'}), NOW);
    expect(archived.summary).toMatch(/archived Room Booker$/);
    expect(archived.when).toBe('20 min ago');
    expect(checkStatusLine([source(MONITORING_SOURCE_STATUS.unavailable, null)])).toBe('No source answered on the last check.');
    expect(checkStatusLine(null)).toMatch(/Could not read/);
  });
});
