import {describe, expect, it} from 'vitest';
import {AUDIT_ACTION, FILTER_ALL, HISTORY_CHANGE, HISTORY_PERIOD, ROUTES} from '@/lib/constants';
import type {AuditEvent, HistoryEntry} from './api-client';
import {DEFAULT_HISTORY_VIEW, durationWords, historyApiQuery, historyEntryHref, historyLine, historyPageHref, historySummaryText, historyViewFrom} from './governance-history';

/** [50] Governance › History in the UI: the summary in words, the filters in the URL, and where each row links. */

const APP = '0b9a8b1e-2c1f-4c1e-9a3e-1f2d3c4b5a69';
const MATCH = '5d6e7f80-9a1b-4c2d-8e3f-a0b1c2d3e4f5';

function event(fields: Partial<AuditEvent>): AuditEvent {
  return {
    id: '7c1e2d3f-4a5b-4c6d-8e7f-901a2b3c4d5e',
    occurredAt: '2026-11-20T09:00:00.000Z',
    actor: 'Morgan Admin',
    action: AUDIT_ACTION.noticeStatusChanged,
    subjectKind: 'notice_match',
    subjectId: MATCH,
    appId: APP,
    appName: 'Portal',
    noticeId: '1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b',
    noticeTitle: 'Remote code execution in left-pad',
    noticeSource: 'OSV',
    fromValue: 'reviewing',
    toValue: 'handled',
    snoozedUntil: null,
    note: 'Upgraded in PR #12',
    fromName: null,
    toName: null,
    ...fields,
  };
}

const entry = (fields: Partial<AuditEvent>, change: HistoryEntry['change'] = HISTORY_CHANGE.handled): HistoryEntry => ({change, event: event(fields)});

describe('governance history (UI)', () => {
  it('AC3: the summary reads as the example: "Handled 12 notices; 4 new critical; median time to handle 6 days."', () => {
    const text = historySummaryText({range: {period: HISTORY_PERIOD.last30, from: '2026-10-30', to: '2026-11-28'}, summary: {handled: 12, newCritical: 4, medianSecondsToHandle: 6 * 86_400 + 3_600}});
    expect(text).toBe('30 Oct 2026 to 28 Nov 2026: Handled 12 notices; 4 new critical; median time to handle 6 days.');
    expect(historySummaryText({range: {period: HISTORY_PERIOD.last7, from: '2026-11-22', to: '2026-11-28'}, summary: {handled: 0, newCritical: 0, medianSecondsToHandle: null}})).toBe(
      '22 Nov 2026 to 28 Nov 2026: Nothing handled; 0 new critical.',
    );
    expect([durationWords(3_600), durationWords(86_400), durationWords(2.6 * 86_400)]).toEqual(['under a day', '1 day', '3 days']);
  });

  it('AC2: the filters live in the URL and come back the same; defaults stay out of it, and a custom range keeps its dates', () => {
    const view = {...DEFAULT_HISTORY_VIEW, period: HISTORY_PERIOD.custom, from: '2026-09-01', to: '2026-09-30', app: APP, change: HISTORY_CHANGE.owner};
    const href = historyPageHref(view);
    expect(href.startsWith(`${ROUTES.governanceHistory}?`)).toBe(true);
    expect(historyViewFrom(Object.fromEntries(new URL(href, 'http://x').searchParams))).toEqual(view);
    expect(historyPageHref(DEFAULT_HISTORY_VIEW)).toBe(ROUTES.governanceHistory);
    expect(historyApiQuery({...DEFAULT_HISTORY_VIEW, from: '2026-01-01'})).toEqual({period: DEFAULT_HISTORY_VIEW.period, from: undefined, to: undefined, appId: undefined, ownerId: undefined, change: undefined, before: undefined});
    expect(historyViewFrom({period: 'forever', change: 'everything'})).toMatchObject({period: DEFAULT_HISTORY_VIEW.period, change: FILTER_ALL});
  });

  it('AC2: every row links to the app it is about (its Activity tab has the change even after the inbox no longer lists the notice); a workspace change links to its Settings', () => {
    expect(historyEntryHref(entry({}))).toBe(`${ROUTES.applications}/${APP}?tab=activity`);
    expect(historyEntryHref(entry({action: AUDIT_ACTION.noticeResolved}, HISTORY_CHANGE.resolved))).toBe(`${ROUTES.applications}/${APP}?tab=activity`);
    expect(historyEntryHref(entry({action: AUDIT_ACTION.userAdded, appId: null, noticeId: null}, HISTORY_CHANGE.workspace))).toBe(`${ROUTES.settings}?section=users`);
  });

  it('AC4: a notice opened or resolved reads with its source, its severity then and why it matched', () => {
    const opened = entry({action: AUDIT_ACTION.noticeOpened, actor: 'System', toValue: 'critical', fromValue: null, note: 'Portal uses left-pad 1.0.0, which OSV lists as affected'}, HISTORY_CHANGE.opened);
    expect(historyLine(opened)).toBe('OSV reported “Remote code execution in left-pad” for Portal (critical): Portal uses left-pad 1.0.0, which OSV lists as affected');
    const resolved = entry({action: AUDIT_ACTION.noticeResolved, actor: 'System', toValue: 'high', fromValue: null, note: 'Portal uses left-pad 1.0.1'}, HISTORY_CHANGE.resolved);
    expect(historyLine(resolved)).toBe('OSV stopped reporting “Remote code execution in left-pad” for Portal (high): Portal uses left-pad 1.0.1');
    // [51] A notice built from what a person entered (a contract's deadline) is not said to come from a source.
    const deadline = entry({action: AUDIT_ACTION.noticeOpened, actor: 'System', noticeSource: 'Entered by a person', noticeTitle: 'Ledgerline: cancellation deadline on 2026-12-23', toValue: 'medium', fromValue: null, note: 'The renewal date minus the 30-day notice period'}, HISTORY_CHANGE.opened);
    expect(historyLine(deadline)).toBe('“Ledgerline: cancellation deadline on 2026-12-23” now applies to Portal (medium), from what a person entered: The renewal date minus the 30-day notice period');
  });
});
