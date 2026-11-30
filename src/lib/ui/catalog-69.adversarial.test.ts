import {describe, expect, it} from 'vitest';
import {APP_GROUP, APP_HEALTH_FILTER, APP_LIST_TAB, HEALTH_STATUS, MATCH_STATUS, NOTICE_SEVERITY, UI_QUERY_ON} from '@/lib/constants';
import type {App, Notice} from './api-client';
import {appGroup, appListTabCounts, applyAppListView, DEFAULT_APP_LIST_VIEW, topIssues, viewForTab} from './catalog';
import {HEALTH_FILTER_OPTIONS} from './copy';
import {appListViewFrom} from './list-filters';

/**
 * Adversarial tests for [69] Applications redesign (groups, view switch, URL). Left uncommitted on purpose: a failure
 * is a finding. Fictional data only.
 */

const TODAY = '2026-11-28';
const contractFor = (extra: Partial<App>) =>
  extra.noticeDeadline ? {cancellationDeadline: extra.noticeDeadline, isDeadlinePassed: extra.noticeDeadline < TODAY, isOverdue: extra.noticeDeadline < TODAY, decision: null} : null;

const app = (name: string, extra: Partial<App> = {}): App =>
  ({
    id: `${name}-id`,
    name,
    kind: 'saas',
    criticality: null,
    owner: {id: 'priya', name: 'Priya Chen'},
    noticeDeadline: null,
    renewalDate: null,
    health: {score: 100, status: HEALTH_STATUS.ok, staleSince: null, hasFailedCheck: false, coverage: {checked: 1, total: 1}},
    contract: contractFor(extra),
    ...extra,
  }) as unknown as App;

const health = (extra: Partial<App['health']>) => ({health: {score: 100, status: HEALTH_STATUS.ok, staleSince: null, hasFailedCheck: false, coverage: {checked: 1, total: 1}, ...extra} as App['health']});

const notice = (title: string, severity: string, appName: string): Notice =>
  ({
    id: title,
    title,
    severity,
    dueOn: null,
    lastSeenAt: '2026-11-28T09:00:00Z',
    matches: [{id: `${title}-m`, app: {id: `${appName}-id`, name: appName}, status: MATCH_STATUS.new, resolvedAt: null}],
  }) as unknown as Notice;

describe('[69] adversarial: groups, view switch and URL', () => {
  it('ADV69-U1 the documented shared link `?attention=1` (constants.ts UI_QUERY.needsAttention) opens the Needs attention view', () => {
    // Decided in [69]: the doc said `on`; the value is `1`, like `?open_notices=1`. The doc now says so.
    expect(appListViewFrom({attention: UI_QUERY_ON}).needsAttention).toBe(true);
  });

  it('ADV69-U2 "Needs attention" names one set on the list: the score-only Health filter has its own name', () => {
    // Decided in [69]: the view counts open notices, passed deadlines and failed checks too; the Health filter counts
    // scores only (as the Governance figure does), so it is "Low or stale score".
    const label = HEALTH_FILTER_OPTIONS.find((option) => option.value === APP_HEALTH_FILTER.attention)!.label;
    expect(label).not.toMatch(/needs? attention/i);
  });

  it('ADV69-U3 the "Not monitored" tab counts the rows its view shows; one with an open notice sits under Need attention there', () => {
    const apps = [app('Unchecked'), app('Unchecked with an advisory')].map((row) => ({...row, ...health({score: null, status: HEALTH_STATUS.na, coverage: {checked: 0, total: 0}})}));
    const issues = topIssues([notice('Advisory', NOTICE_SEVERITY.high, 'Unchecked with an advisory')]);
    const shown = applyAppListView(apps, {...DEFAULT_APP_LIST_VIEW, ...viewForTab(APP_LIST_TAB.notMonitored)}, issues, TODAY);
    expect(appListTabCounts(apps, 0, issues)[APP_LIST_TAB.notMonitored], 'tab badge vs the rows shown').toBe(shown.length);
    expect(shown.map((row) => appGroup(row, issues))).toEqual([APP_GROUP.attention, APP_GROUP.notMonitored]);
  });

  it('ADV69-U4 an app whose last check failed, with no score yet, is not filed as "Not monitored" (it is monitored; the check broke)', () => {
    const failed = app('Payroll Bridge', health({score: null, status: HEALTH_STATUS.na, hasFailedCheck: true, coverage: {checked: 0, total: 1}}));
    expect(appGroup(failed, new Map())).not.toBe(APP_GROUP.notMonitored);
  });
});
