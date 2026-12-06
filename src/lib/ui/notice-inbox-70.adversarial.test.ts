import {describe, expect, it} from 'vitest';
import {MATCH_CONFIDENCE, MATCH_STATUS, NOTICE_CATEGORY, NOTICE_ORIGIN, NOTICE_SEVERITY, NOTICE_SOURCE, NOTICE_URGENCY, type MatchStatus, type NoticeSeverity} from '@/lib/constants';
import type {Notice, NoticeMatch} from './api-client';
import {NOTICE_URGENCY_LABEL} from './copy';
import {actNowCount, DEFAULT_INBOX_VIEW, INBOX_STATUS, inboxGroups, inboxRows, openCount} from './notice-inbox';

/**
 * Adversarial review of [70] (Notices grouped by urgency). Left uncommitted on purpose: a failure is a finding.
 * Fictional data only.
 */

const TODAY = '2026-11-30';

function match(app: string, status: MatchStatus, snoozedUntil: string | null = null): NoticeMatch {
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
    resolvedAt: null,
    status,
    statusNote: status === MATCH_STATUS.new ? null : 'Upgraded in change 12',
    snoozedUntil,
    statusChangedAt: '2026-11-29T09:00:00Z',
    assignee: null,
    whereItRuns: null,
  };
}

function notice(title: string, severity: NoticeSeverity, matches: NoticeMatch[]): Notice {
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
    dueOn: null,
    firstSeenAt: '2026-11-28T09:00:00Z',
    lastSeenAt: '2026-11-28T09:00:00Z',
    resolvedUpstreamAt: null,
    matches,
    generatedSummary: null,
  };
}

const labels = (notices: Notice[], status: (typeof INBOX_STATUS)[keyof typeof INBOX_STATUS]) =>
  inboxGroups(inboxRows(notices, {...DEFAULT_INBOX_VIEW, status}, TODAY), DEFAULT_INBOX_VIEW.group).map((group) => group.label);

describe('[70] urgency groups (adversarial)', () => {
  it('ADV70-U1 a handled critical notice is not headed "High priority" on the Handled tab, while the header counts 0 high-priority notices', () => {
    const notices = [
      notice('Critical advisory, already upgraded', NOTICE_SEVERITY.critical, [match('Alpha', MATCH_STATUS.handled)]),
      notice('Low advisory', NOTICE_SEVERITY.low, [match('Beta', MATCH_STATUS.new)]),
    ];
    expect(actNowCount(notices), 'precondition: the header says "1 open · 0 high-priority notices"').toBe(0);
    expect(openCount(notices)).toBe(1);
    // actNowCount's own contract: only open rows are "to act on now". A handled one needs no one (brand.md: handled stays quiet).
    expect(labels(notices, INBOX_STATUS.handled), 'Handled tab headings').not.toContain(NOTICE_URGENCY_LABEL[NOTICE_URGENCY.actNow]);
  });

  it('ADV70-U2 a notice snoozed until next year is not headed "High priority" on the Snoozed tab', () => {
    const notices = [notice('High advisory, vendor fix due', NOTICE_SEVERITY.high, [match('Alpha', MATCH_STATUS.snoozed, '2027-06-01')])];
    expect(actNowCount(notices), 'precondition: nothing to act on now').toBe(0);
    expect(labels(notices, INBOX_STATUS.snoozed), 'Snoozed tab headings').not.toContain(NOTICE_URGENCY_LABEL[NOTICE_URGENCY.actNow]);
  });

  it('ADV70-U3 on the All tab, "High priority (n)" counts only what is to act on now, as the header does', () => {
    const notices = [
      notice('Critical advisory, open', NOTICE_SEVERITY.critical, [match('Alpha', MATCH_STATUS.new)]),
      notice('Critical advisory, handled', NOTICE_SEVERITY.critical, [match('Beta', MATCH_STATUS.handled)]),
    ];
    const actNow = inboxGroups(inboxRows(notices, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.all}, TODAY), DEFAULT_INBOX_VIEW.group).find(
      (group) => group.key === NOTICE_URGENCY.actNow,
    );
    expect(actNow?.rows.length, '"High priority (n)" on the All tab vs the header\'s "1 high-priority notice"').toBe(actNowCount(notices));
  });
});
