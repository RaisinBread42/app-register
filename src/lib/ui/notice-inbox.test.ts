import {describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, MATCH_CONFIDENCE, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_ORIGIN, NOTICE_SEVERITY, NOTICE_SOURCE, NOTICE_URGENCY, type MatchStatus, type NoticeSeverity} from '@/lib/constants';
import type {Notice, NoticeMatch} from './api-client';
import {
  actNowCount,
  deadlineTag,
  kindSummary,
  needsYouToday,
  todayQueue,
  DEFAULT_INBOX_VIEW,
  INBOX_GROUP,
  INBOX_STATUS,
  hasNarrowingFilters,
  inboxGroups,
  inboxQuery,
  inboxRows,
  inboxViewFrom,
  nextStep,
  notAffectedChoice,
  openCount,
  openNoticesHeadline,
  severityCounts,
  tomorrow,
  urgencyOf,
} from './notice-inbox';

function match(app: string, status: MatchStatus = MATCH_STATUS.new, resolvedAt: string | null = null): NoticeMatch {
  return {
    id: `${app}-match`,
    app: {id: `${app}-id`, name: app},
    component: 'left-pad',
    version: '1.0.0',
    region: null,
    matchReason: 'uses it',
    confidence: MATCH_CONFIDENCE.high,
    firstSeenAt: '2026-11-28T09:00:00Z',
    lastSeenAt: '2026-11-28T09:00:00Z',
    resolvedAt,
    status,
    statusNote: null,
    snoozedUntil: null,
    statusChangedAt: null,
    assignee: null,
    whereItRuns: null,
  };
}

function notice(title: string, severity: NoticeSeverity, matches: NoticeMatch[], dueOn: string | null = null): Notice {
  return {
    id: title,
    category: NOTICE_CATEGORY.security,
    severity,
    title,
    summary: '',
    source: NOTICE_SOURCE.osv,
    sourceName: 'OSV',
    sourceUrl: null,
    externalId: 'GHSA-1',
    origin: NOTICE_ORIGIN.external,
    publishedAt: null,
    dueOn,
    firstSeenAt: '2026-11-28T09:00:00Z',
    lastSeenAt: '2026-11-28T09:00:00Z',
    resolvedUpstreamAt: null,
    matches,
    generatedSummary: null,
  };
}

const NOTICES = [
  notice('Low one', NOTICE_SEVERITY.low, [match('Zeta')]),
  notice('Critical one', NOTICE_SEVERITY.critical, [match('Alpha'), match('Beta', MATCH_STATUS.handled)]),
  notice('High soon', NOTICE_SEVERITY.high, [match('Alpha', MATCH_STATUS.snoozed)], '2026-12-01'),
  notice('Gone', NOTICE_SEVERITY.critical, [match('Gamma', MATCH_STATUS.new, '2026-11-28T10:00:00Z')]),
];

describe('notice inbox', () => {
  it('shows one row per notice on one app, open ones by default, most severe first; resolved matches never show', () => {
    expect(inboxRows(NOTICES, DEFAULT_INBOX_VIEW).map(({notice: n, match: m}) => `${n.title}/${m.app.name}`)).toEqual([
      'Critical one/Alpha',
      'Low one/Zeta',
    ]);
  });

  it('status, severity and application filters narrow the rows; grouping by application orders by app first', () => {
    expect(inboxRows(NOTICES, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.snoozed}).map((row) => row.notice.title)).toEqual(['High soon']);
    expect(inboxRows(NOTICES, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.handled}).map((row) => row.match.app.name)).toEqual(['Beta']);
    expect(inboxRows(NOTICES, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.all, app: 'Alpha-id'})).toHaveLength(2);
    const byApp = inboxRows(NOTICES, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.all, group: INBOX_GROUP.app});
    expect(byApp.map((row) => row.match.app.name)).toEqual(['Alpha', 'Alpha', 'Beta', 'Zeta']);
  });

  it('the view round-trips through the URL, a deep link names the open notice, and defaults leave the URL plain', () => {
    const view = {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.handled, severity: NOTICE_SEVERITY.high, notice: 'abc'};
    expect(inboxViewFrom(Object.fromEntries(new URLSearchParams(inboxQuery(view).slice(1))))).toEqual(view);
    expect(inboxQuery(DEFAULT_INBOX_VIEW)).toBe('');
    expect(inboxViewFrom({status: 'bogus', severity: 'apocalyptic'})).toEqual(DEFAULT_INBOX_VIEW);
  });

  it('the nav count is the open rows, and every kind of notice gets a plain next step naming the app', () => {
    expect(openCount(NOTICES)).toBe(2);
    const [row] = inboxRows(NOTICES, DEFAULT_INBOX_VIEW);
    expect(nextStep(row.notice, row.match, '2026-11-28')).toMatch(/Upgrade left-pad on Alpha/);
    expect(tomorrow('2026-12-31')).toBe('2027-01-01');
  });

  it('grouping by application puts a heading per app over its rows; an empty list under a narrowing filter is "no match", not "nothing open"', () => {
    const rows = inboxRows(NOTICES, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.all, group: INBOX_GROUP.app});
    expect(inboxGroups(rows, INBOX_GROUP.app).map((group) => [group.label, group.rows.length])).toEqual([['Alpha', 2], ['Beta', 1], ['Zeta', 1]]);
    expect(inboxGroups(rows, INBOX_GROUP.severity)).toHaveLength(1);
    expect(hasNarrowingFilters({...DEFAULT_INBOX_VIEW, category: NOTICE_CATEGORY.deadline})).toBe(true);
    expect(hasNarrowingFilters({...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.handled})).toBe(false);
  });

  it('[70] AC1: by default the inbox is grouped High priority (critical and high), Due soon (deadlines), To look at (the rest), most severe first inside each; the header counts the ones to act on now', () => {
    const deadline = (title: string, severity: NoticeSeverity, app: string) => ({...notice(title, severity, [match(app)]), category: NOTICE_CATEGORY.deadline});
    const notices = [
      notice('Medium advisory', NOTICE_SEVERITY.medium, [match('Gamma')]),
      deadline('Renewal decision', NOTICE_SEVERITY.medium, 'Delta'),
      deadline('Deadline passed', NOTICE_SEVERITY.high, 'Epsilon'),
      notice('Critical advisory', NOTICE_SEVERITY.critical, [match('Alpha')]),
      notice('Low advisory', NOTICE_SEVERITY.low, [match('Zeta')]),
    ];
    expect(DEFAULT_INBOX_VIEW.group).toBe(INBOX_GROUP.urgency);
    const groups = inboxGroups(inboxRows(notices, DEFAULT_INBOX_VIEW), DEFAULT_INBOX_VIEW.group);
    expect(groups.map((group) => [group.label, group.rows.map((row) => row.notice.title)])).toEqual([
      ['High priority', ['Critical advisory', 'Deadline passed']],
      ['Due soon', ['Renewal decision']],
      ['To look at', ['Medium advisory', 'Low advisory']],
    ]);
    expect(urgencyOf({notice: {severity: NOTICE_SEVERITY.high, category: NOTICE_CATEGORY.deadline}, match: {status: MATCH_STATUS.new}}), 'a high deadline is to act on now').toBe(NOTICE_URGENCY.actNow);
    expect(urgencyOf({notice: {severity: NOTICE_SEVERITY.critical, category: NOTICE_CATEGORY.security}, match: {status: MATCH_STATUS.handled}}), 'handled is never urgent').toBe(NOTICE_URGENCY.notOpen);
    expect(actNowCount(notices)).toBe(2);
    expect(inboxGroups([], INBOX_GROUP.urgency), 'no empty headings').toEqual([]);
  });

  it('[71] AC1: an application\'s page leads with its open notices as a count, the critical ones first, with a count per severity', () => {
    const rows = (severities: NoticeSeverity[]) => severities.map((severity, index) => ({notice: notice(`N${index}`, severity, [match('Alpha')]), match: match('Alpha')}));
    expect(openNoticesHeadline(rows([NOTICE_SEVERITY.critical, NOTICE_SEVERITY.medium]))).toEqual({count: 1, words: 'critical of 2 open notices'});
    expect(openNoticesHeadline(rows([NOTICE_SEVERITY.high]))).toEqual({count: 1, words: 'open notice, none critical'});
    expect(openNoticesHeadline([])).toEqual({count: 0, words: 'open notices'});
    expect(severityCounts(rows([NOTICE_SEVERITY.critical, NOTICE_SEVERITY.low, NOTICE_SEVERITY.low]))).toMatchObject({critical: 1, high: 0, medium: 0, low: 2, unknown: 0});
  });

  it('[77] what needs you today: open critical and high notices, and deadlines passed or within 14 days; a deadline says when', () => {
    const today = '2026-11-28';
    const deadline = (title: string, dueOn: string, status: MatchStatus = MATCH_STATUS.new) => ({
      ...notice(title, NOTICE_SEVERITY.medium, [{...match('Delta'), id: `${title}-m`, status}], dueOn),
      category: NOTICE_CATEGORY.deadline,
    });
    const notices = [
      notice('Critical advisory', NOTICE_SEVERITY.critical, [match('Alpha')]),
      notice('Medium advisory', NOTICE_SEVERITY.medium, [match('Beta')]),
      notice('Snoozed critical', NOTICE_SEVERITY.critical, [{...match('Gamma'), id: 'g-m', status: MATCH_STATUS.snoozed}]),
      deadline('In 14 days', '2026-12-12'),
      deadline('In 15 days', '2026-12-13'),
    ];
    expect(todayQueue(notices, today).map((row) => row.notice.title)).toEqual(['Critical advisory', 'In 14 days']);
    expect(deadlineTag({category: NOTICE_CATEGORY.deadline, dueOn: '2026-11-20'}, today)).toEqual({label: 'Passed', tone: 'passed'});
    expect(deadlineTag({category: NOTICE_CATEGORY.deadline, dueOn: '2026-12-04'}, today)).toEqual({label: 'Due in 6 days', tone: 'soon'});
    expect(deadlineTag({category: NOTICE_CATEGORY.deadline, dueOn: '2026-12-13'}, today)?.tone).toBe('later');
    expect(deadlineTag({category: NOTICE_CATEGORY.security, dueOn: '2026-12-04'}, today), 'only deadlines get a due tag').toBeNull();
    expect(needsYouToday({notice: deadline('Passed', '2026-11-20'), match: {...match('Delta'), status: MATCH_STATUS.reviewing}}, today)).toBe(true);
  });

  it('[77] what kind: counted words, most first ("2 security advisories · 1 renewal decision")', () => {
    const rows = [
      notice('A', NOTICE_SEVERITY.high, [match('Alpha')]),
      notice('B', NOTICE_SEVERITY.high, [match('Beta')]),
      {...notice('C', NOTICE_SEVERITY.medium, [match('Delta')]), category: NOTICE_CATEGORY.deadline},
    ].map((item) => ({notice: item, match: item.matches[0]}));
    expect(kindSummary(rows)).toBe('2 security advisories · 1 renewal decision');
    expect(kindSummary([])).toBe('');
  });

  it('[129] item 8: a notice on an advisory monitoring found on a package offers "Not affected…" for that advisory (by its id or an alias), and its next step names that path', () => {
    const found = {id: 'GHSA-4r6h-8v6p-xvw6', aliases: ['GHSA-1'], severity: ADVISORY_SEVERITY.high, summary: 'Prototype Pollution', url: 'https://osv.dev/vulnerability/GHSA-4r6h-8v6p-xvw6', notAffected: null};
    const leftPad = {id: 'left-pad-id', name: 'left-pad', currentVersion: '1.0.0', advisories: [found]};
    const row = {notice: notice('Prototype pollution', NOTICE_SEVERITY.high, [match('Alpha')]), match: match('Alpha')};
    expect(notAffectedChoice(row, [leftPad])).toEqual({dependency: leftPad, advisory: found});
    expect(nextStep(row.notice, row.match, '2026-11-28')).toBe(
      'Upgrade left-pad on Alpha to a version without GHSA-1, mark it Not affected if your version is fixed outside the registry, or record why the risk is accepted.',
    );
    // Already marked, recorded by hand (not found), on another package, or not an advisory: nothing to offer.
    const marked = {...found, notAffected: {id: 'n1', advisoryId: found.id, packageName: 'left-pad', version: '1.0.0', reason: 'Patched build from the vendor.', decidedBy: 'Morgan Admin', decidedByUserId: 'u1', decidedAt: '2026-11-28T09:00:00Z', isApplying: true}};
    expect(notAffectedChoice(row, [{...leftPad, advisories: [marked]}])).toBeNull();
    expect(notAffectedChoice(row, [{...leftPad, advisories: []}])).toBeNull();
    expect(notAffectedChoice(row, [{...leftPad, name: 'right-pad'}])).toBeNull();
    expect(notAffectedChoice({...row, notice: {...row.notice, category: NOTICE_CATEGORY.lifecycle}}, [leftPad])).toBeNull();
  });
});
