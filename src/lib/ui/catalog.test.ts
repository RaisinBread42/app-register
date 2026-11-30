import {describe, expect, it} from 'vitest';
import {APP_CRITICALITY, APP_GROUP, APP_HEALTH_FILTER, APP_LIST_SORT, APP_LIST_TAB, APP_STATE, DATE_KIND, HEALTH_STATUS, MATCH_STATUS, MONITORING_SOURCE_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY, type AppCriticality} from '@/lib/constants';
import type {App, MonitoringSource, Notice} from './api-client';
import {
  appGroup,
  appListTab,
  appListTabCounts,
  applyAppListView,
  attentionPhrase,
  catalogOwners,
  checkedPhrase,
  DEFAULT_APP_LIST_VIEW,
  isFiltered,
  nextDate,
  rowHealthWord,
  scoreState,
  topIssues,
  viewForTab,
  type AppListView,
} from './catalog';
import {deadlineTag} from './notice-inbox';

const TODAY = '2026-11-28';
/** [34] The contract the server derives from a notice deadline with no decision: overdue once it has passed (UTC). */
const contractFor = (extra: Partial<App>) => (extra.noticeDeadline ? {cancellationDeadline: extra.noticeDeadline, isDeadlinePassed: extra.noticeDeadline < TODAY, isOverdue: extra.noticeDeadline < TODAY, decision: null} : null);

const app = (name: string, extra: Partial<App> = {}): App =>
  ({
    id: `${name}-id`,
    name,
    kind: 'saas',
    criticality: null,
    owner: {id: 'priya', name: 'Priya Chen'},
    noticeDeadline: null,
    renewalDate: null,
    health: {score: 100},
    contract: contractFor(extra),
    ...extra,
  }) as unknown as App;

const notice = (title: string, severity: string, appName: string, status: string = MATCH_STATUS.new): Notice =>
  ({
    id: title,
    title,
    severity,
    dueOn: null,
    lastSeenAt: '2026-11-28T09:00:00Z',
    matches: [{id: `${title}-m`, app: {id: `${appName}-id`, name: appName}, status, resolvedAt: null}],
  }) as unknown as Notice;

const critical = (value: AppCriticality) => ({criticality: value});
const score = (value: number | null) => ({health: {score: value} as App['health']});
const names = (apps: App[], view: Partial<AppListView>, notices: Notice[] = []) =>
  applyAppListView(apps, {...DEFAULT_APP_LIST_VIEW, ...view}, topIssues(notices), TODAY).map((row) => row.name);

describe('applications catalog', () => {
  it('AC2: by default the most severe open notice comes first, then criticality, then lowest health; snoozed and handled notices do not count', () => {
    const apps = [
      app('Quiet', {...critical(APP_CRITICALITY.critical), ...score(60)}),
      app('Low issue', critical(APP_CRITICALITY.low)),
      app('High issue, low criticality', critical(APP_CRITICALITY.low)),
      app('High issue, critical', critical(APP_CRITICALITY.critical)),
      app('Snoozed critical', critical(APP_CRITICALITY.critical)),
    ];
    const notices = [
      notice('Minor', NOTICE_SEVERITY.low, 'Low issue'),
      notice('Big', NOTICE_SEVERITY.high, 'High issue, low criticality'),
      notice('Big too', NOTICE_SEVERITY.high, 'High issue, critical'),
      notice('Later', NOTICE_SEVERITY.critical, 'Snoozed critical', MATCH_STATUS.snoozed),
    ];
    expect(names(apps, {}, notices)).toEqual(['High issue, critical', 'High issue, low criticality', 'Low issue', 'Quiet', 'Snoozed critical']);
  });

  it('AC2: the other sorts are name A–Z, lowest health (no score last) and the next date (a deadline passed with no decision comes first however old, undated last)', () => {
    const apps = [
      app('Bravo', {...score(70), renewalDate: '2027-02-01', noticeDeadline: '2026-09-01'}),
      app('Alpha', {...score(null), noticeDeadline: '2026-12-15'}),
      app('Charlie', score(90)),
    ];
    expect(names(apps, {sort: APP_LIST_SORT.name})).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(names(apps, {sort: APP_LIST_SORT.health})).toEqual(['Bravo', 'Charlie', 'Alpha']);
    expect(names(apps, {sort: APP_LIST_SORT.deadline})).toEqual(['Bravo', 'Alpha', 'Charlie']);
    expect(nextDate(apps[0], TODAY)).toEqual({date: '2026-09-01', kind: DATE_KIND.notice, isOverdue: true});
    // [34] A notice deadline passed with no decision stays first and is marked until someone decides (spec Journey D).
    expect(nextDate(app('Delta', {noticeDeadline: '2026-11-20', renewalDate: '2026-12-20'}), TODAY)).toEqual({date: '2026-11-20', kind: DATE_KIND.notice, isOverdue: true});
  });

  it('AC3: filters narrow by criticality, owner, health state (not monitored is its own state) and open notices', () => {
    const marcus = {id: 'marcus', name: 'Marcus Okonkwo'};
    const apps = [app('Ledger', {...critical(APP_CRITICALITY.high), owner: marcus}), app('Portal', score(null)), app('Wiki', score(80))];
    const notices = [notice('Old TLS', NOTICE_SEVERITY.medium, 'Wiki'), notice('Done', NOTICE_SEVERITY.high, 'Ledger', MATCH_STATUS.handled)];
    expect(names(apps, {criticality: APP_CRITICALITY.high})).toEqual(['Ledger']);
    expect(names(apps, {owner: marcus.id})).toEqual(['Ledger']);
    expect(names(apps, {health: APP_HEALTH_FILTER.notMonitored})).toEqual(['Portal']);
    expect(names(apps, {health: APP_HEALTH_FILTER.attention})).toEqual(['Wiki']);
    expect(names(apps, {openNotices: true}, notices)).toEqual(['Wiki']);
    expect(catalogOwners(apps)).toEqual([
      {value: 'marcus', label: 'Marcus Okonkwo'},
      {value: 'priya', label: 'Priya Chen'},
    ]);
  });

  it('each app shows its most severe open notice; an app with none has no entry', () => {
    const issues = topIssues([notice('Medium', NOTICE_SEVERITY.medium, 'Wiki'), notice('Critical', NOTICE_SEVERITY.critical, 'Wiki')]);
    expect(issues.get('Wiki-id')?.title).toBe('Critical');
    expect(issues.has('Ledger-id')).toBe(false);
  });

  it('a blank search does not count as a filter; the sort alone never does', () => {
    expect(isFiltered({...DEFAULT_APP_LIST_VIEW, query: '   ', sort: APP_LIST_SORT.name})).toBe(false);
    expect(isFiltered({...DEFAULT_APP_LIST_VIEW, openNotices: true})).toBe(true);
  });

  it('[69] AC1: the default order groups the list: Need attention (an open notice, a deadline passed with no decision, a low or stale score), then Not monitored, then Looking good; any other sort is one flat list', () => {
    const apps = [
      app('Healthy', score(98)),
      app('Unchecked', score(null)),
      app('Unchecked with a notice', score(null)),
      app('Low score', score(60)),
      app('Stale but clean', {health: {score: 100, status: HEALTH_STATUS.stale} as App['health']}),
      app('Overdue', {...score(99), noticeDeadline: '2026-11-01'}),
    ];
    const notices = [notice('Advisory', NOTICE_SEVERITY.medium, 'Unchecked with a notice')];
    const issues = topIssues(notices);
    expect(apps.map((row) => appGroup(row, issues))).toEqual([APP_GROUP.good, APP_GROUP.notMonitored, APP_GROUP.attention, APP_GROUP.attention, APP_GROUP.attention, APP_GROUP.attention]);
    expect(names(apps, {}, notices)).toEqual(['Unchecked with a notice', 'Low score', 'Overdue', 'Stale but clean', 'Unchecked', 'Healthy']);
    expect(names(apps, {sort: APP_LIST_SORT.name}, notices)).toEqual(['Healthy', 'Low score', 'Overdue', 'Stale but clean', 'Unchecked', 'Unchecked with a notice']);
  });

  it('[69] the view switch: Needs attention keeps only that group, Not monitored is the health filter, Archived the state; each tab counts every active app before the search', () => {
    const apps = [app('Healthy', score(98)), app('Unchecked', score(null)), app('Low score', score(60))];
    const issues = topIssues([]);
    expect(names(apps, viewForTab(APP_LIST_TAB.attention))).toEqual(['Low score']);
    expect(names(apps, viewForTab(APP_LIST_TAB.notMonitored))).toEqual(['Unchecked']);
    expect(names(apps, viewForTab(APP_LIST_TAB.all))).toEqual(['Low score', 'Unchecked', 'Healthy']);
    for (const tab of Object.values(APP_LIST_TAB)) {
      expect(appListTab({...DEFAULT_APP_LIST_VIEW, query: 'kept', ...viewForTab(tab)}), tab).toBe(tab);
    }
    expect(viewForTab(APP_LIST_TAB.archived).state).toBe(APP_STATE.archived);
    expect(appListTabCounts(apps, 4, issues)).toEqual({[APP_LIST_TAB.attention]: 1, [APP_LIST_TAB.all]: 3, [APP_LIST_TAB.notMonitored]: 1, [APP_LIST_TAB.archived]: 4});
    expect(isFiltered({...DEFAULT_APP_LIST_VIEW, needsAttention: true}), 'the Needs attention view narrows the list').toBe(true);
    expect(appListTab({...DEFAULT_APP_LIST_VIEW, health: APP_HEALTH_FILTER.healthy}), 'another health filter stays on All').toBe(APP_LIST_TAB.all);
  });

  it('[77] a row\'s score reads in its state: healthy only when 95 or more and current, red when critical (the word says "Critical"), amber otherwise, and no score has no colour of its own', () => {
    const health = (extra: Partial<App['health']>) => ({score: 100, status: HEALTH_STATUS.ok, staleSince: null, hasFailedCheck: false, coverage: {checked: 1, total: 1}, ...extra}) as App['health'];
    expect(scoreState(health({}))).toBe(HEALTH_STATUS.ok);
    expect(scoreState(health({score: 86, status: HEALTH_STATUS.attention}))).toBe(HEALTH_STATUS.attention);
    expect(scoreState(health({score: 48, status: HEALTH_STATUS.critical}))).toBe(HEALTH_STATUS.critical);
    expect(scoreState(health({status: HEALTH_STATUS.stale, staleSince: '2026-10-01T00:00:00Z'})), 'a stale reading is never healthy').toBe(HEALTH_STATUS.attention);
    expect(scoreState(health({score: null, status: HEALTH_STATUS.na}))).toBe(HEALTH_STATUS.na);
    expect(rowHealthWord(health({score: 48, status: HEALTH_STATUS.critical}))).toBe('Critical');
    expect(rowHealthWord(health({score: 58, status: HEALTH_STATUS.critical, staleSince: '2026-10-01T00:00:00Z'}))).toBe('Critical, stale since 1 Oct 2026');
    expect(rowHealthWord(health({score: 86, status: HEALTH_STATUS.attention}))).toBe('Needs attention');
  });

  it('[77] the header says how many need attention in words, and when a source last answered (or why there is no such time)', () => {
    expect(attentionPhrase(1)).toBe('1 needs attention');
    expect(attentionPhrase(4)).toBe('4 need attention');
    expect(attentionPhrase(0)).toBe('nothing needs attention');
    const source = (lastRefreshedAt: string | null) => ({status: MONITORING_SOURCE_STATUS.unavailable, lastRefreshedAt}) as MonitoringSource;
    const now = new Date('2026-11-28T12:00:00Z');
    expect(checkedPhrase([source('2026-11-28T11:50:00Z'), source('2026-11-28T11:56:00Z')], now), 'the latest answer, even while a source fails now').toBe('checked 4 min ago');
    expect(checkedPhrase([source(null)], now)).toBe('not checked yet');
    expect(checkedPhrase(null, now), 'sources that could not be read are not a time').toBe('last check unknown');
  });

  it('[77] a deadline notice as a row\'s highest issue keeps its category and date, so the row shows "Due in N days"', () => {
    const deadline = {...notice('Decide on renewal', NOTICE_SEVERITY.medium, 'Payroll'), category: NOTICE_CATEGORY.deadline, dueOn: '2026-12-04'} as Notice;
    const issue = topIssues([deadline]).get('Payroll-id')!;
    expect(issue).toMatchObject({category: NOTICE_CATEGORY.deadline, dueOn: '2026-12-04'});
    expect(deadlineTag(issue, TODAY)?.label).toBe('Due in 6 days');
  });
});
