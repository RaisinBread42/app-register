import {describe, expect, it} from 'vitest';
import {
  MATCH_CONFIDENCE,
  MATCH_STATUS,
  MONITORING_SOURCE_STATUS,
  NOTICE_CATEGORY,
  NOTICE_ORIGIN,
  NOTICE_SEVERITY,
  NOTICE_SOURCE,
  type MatchStatus,
  type NoticeCategory,
  type NoticeSeverity,
} from '@/lib/constants';
import type {MonitoringSource, Notice, NoticeMatch} from './api-client';
import {affectsDetail, alsoOnThisPackage, checkedLine, noticePill, otherNoticeLine, panelMeta, rowMeta, sourceLine} from './notice-panel';

const TODAY = '2026-11-30';
const NOW = new Date('2026-11-30T12:00:00Z');

function match(app: string, component = 'xlsx', status: MatchStatus = MATCH_STATUS.new): NoticeMatch {
  return {
    id: `${app}-${component}-match`,
    app: {id: `${app}-id`, name: app},
    component,
    version: '0.20.3',
    region: null,
    matchReason: 'uses it',
    confidence: MATCH_CONFIDENCE.high,
    firstSeenAt: '2026-11-30T11:40:00Z',
    lastSeenAt: '2026-11-30T11:56:00Z',
    resolvedAt: null,
    status,
    statusNote: null,
    snoozedUntil: null,
    statusChangedAt: null,
    assignee: null,
    whereItRuns: null,
  };
}

function notice(title: string, matches: NoticeMatch[], {category = NOTICE_CATEGORY.security, severity = NOTICE_SEVERITY.critical, dueOn = null}: {category?: NoticeCategory; severity?: NoticeSeverity; dueOn?: string | null} = {}): Notice {
  return {
    id: title,
    category,
    severity,
    title,
    summary: '',
    source: NOTICE_SOURCE.osv,
    sourceName: 'OSV',
    sourceUrl: null,
    externalId: `GHSA-${title.length}`,
    origin: NOTICE_ORIGIN.external,
    publishedAt: null,
    dueOn,
    firstSeenAt: '2026-11-29T20:09:00Z',
    lastSeenAt: '2026-11-30T11:56:00Z',
    resolvedUpstreamAt: null,
    matches,
    generatedSummary: null,
  };
}

const rowOf = (item: Notice) => ({notice: item, match: item.matches[0]});

describe('notice panel', () => {
  it('a row leads with its severity, or with when a deadline is due in its urgency colour; a snoozed or handled deadline stays quiet', () => {
    expect(noticePill(rowOf(notice('Prototype pollution', [match('Harbour Bookings')])), TODAY)).toEqual({label: 'Critical', variant: 'error'});
    const deadline = (dueOn: string, status: MatchStatus = MATCH_STATUS.new) =>
      rowOf(notice('Decide on renewal', [match('Payroll Cloud', 'Contract', status)], {category: NOTICE_CATEGORY.deadline, severity: NOTICE_SEVERITY.high, dueOn}));
    expect(noticePill(deadline('2026-12-06'), TODAY)).toEqual({label: 'Due in 6 days', variant: 'warning'});
    expect(noticePill(deadline('2026-11-20'), TODAY)).toEqual({label: 'Passed', variant: 'error'});
    expect(noticePill(deadline('2027-02-01'), TODAY).variant).toBe('neutral');
    expect(noticePill(deadline('2026-11-20', MATCH_STATUS.handled), TODAY), 'handled stays quiet').toEqual({label: 'Passed', variant: 'neutral'});
  });

  it('a row says which application and how long ago the notice was found there; the panel says the kind, the status and the owner', () => {
    const row = rowOf(notice('Prototype pollution', [match('Harbour Bookings')]));
    expect(rowMeta(row, NOW)).toBe('Harbour Bookings · 20 min ago');
    expect(panelMeta(row)).toBe('Security advisory · New · not assigned');
    const snoozed = {...row.match, status: MATCH_STATUS.snoozed, snoozedUntil: '2099-01-01', assignee: {id: 'p1', name: 'Avery Quinn'}};
    expect(panelMeta({notice: row.notice, match: snoozed})).toBe('Security advisory · Snoozed until 1 Jan 2099 · assigned to Avery Quinn');
  });

  it('the panel says what part of the application is affected: the package and version, the hosting, or nothing for the application itself', () => {
    expect(affectsDetail(rowOf(notice('Prototype pollution', [match('Harbour Bookings')])))).toBe('which uses xlsx 0.20.3');
    const runtime = {...match('Ledgerline', 'Azure App Service (uksouth)'), version: '18'};
    expect(affectsDetail(rowOf(notice('Node.js 18 is past end of support', [runtime], {category: NOTICE_CATEGORY.lifecycle})))).toBe('which runs on Azure App Service (uksouth)');
    expect(affectsDetail(rowOf(notice('Decide on renewal', [match('Payroll Cloud', 'Contract')], {category: NOTICE_CATEGORY.deadline})))).toBeNull();
  });

  it('"Also on this package" lists only the other open advisories on the same application and package', () => {
    const selected = notice('Prototype pollution', [match('Harbour Bookings'), match('Ledgerline')]);
    const notices = [
      selected,
      notice('Regular expression denial of service', [match('Harbour Bookings')], {severity: NOTICE_SEVERITY.medium}),
      notice('Handled one', [match('Harbour Bookings', 'xlsx', MATCH_STATUS.handled)]),
      notice('Other package', [match('Harbour Bookings', 'lodash')]),
      notice('Other application', [match('Fabrikam CRM')]),
    ];
    expect(alsoOnThisPackage(rowOf(selected), notices).map((row) => row.notice.title)).toEqual(['Regular expression denial of service']);
    expect(alsoOnThisPackage({notice: {...selected, category: NOTICE_CATEGORY.deadline}, match: selected.matches[0]}, notices), 'only packages').toEqual([]);
    const other = notices[1];
    expect(otherNoticeLine({notice: {...other, externalId: 'GHSA-5pgg-2g8v-p4x9'}, match: other.matches[0]})).toBe('Regular expression denial of service (GHSA-5pgg-2g8v-p4x9), Medium');
    const titled = {...other, title: 'GHSA-5pgg-2g8v-p4x9 recorded on xlsx', externalId: 'GHSA-5pgg-2g8v-p4x9'};
    expect(otherNoticeLine({notice: titled, match: other.matches[0]}), 'an ID in the title is not repeated').toBe('GHSA-5pgg-2g8v-p4x9 recorded on xlsx, Medium');
  });

  it('the source line says outside or entered, when it was first found and how fresh it is; an entered notice is never "checked"', () => {
    const outside = notice('Prototype pollution', [match('Harbour Bookings')]);
    expect(sourceLine(outside, false, NOW)).toBe('Outside source · first found 29 Nov 2026, 20:09 UTC · last checked 4 min ago');
    const entered = {...outside, origin: NOTICE_ORIGIN.person, category: NOTICE_CATEGORY.pricing};
    expect(sourceLine(entered, true, NOW)).toMatch(/^Entered by a person · Entered 29 Nov 2026, 20:09 UTC · Licensing and pricing are not monitored/);
    expect(sourceLine(entered, true, NOW)).not.toContain('checked');
  });

  it('the header says when a source last answered, or that none has yet', () => {
    const source = (lastRefreshedAt: string | null): MonitoringSource => ({
      id: 'osv',
      name: 'OSV',
      monitors: 'Dependencies',
      status: lastRefreshedAt ? MONITORING_SOURCE_STATUS.reachable : MONITORING_SOURCE_STATUS.configured,
      lastRefreshedAt,
      lastAttemptAt: null,
      lastError: null,
      appNames: [],
      url: 'https://osv.dev',
    });
    expect(checkedLine([source('2026-11-30T11:56:00Z'), source('2026-11-30T09:00:00Z')], NOW)).toBe('checked 4 min ago');
    expect(checkedLine([source(null)], NOW)).toBe('not checked yet');
  });
});
