/**
 * Adversarial tests for [68] Overview redesign: the "Coming up" tag (comingUpTag) against the contract date rules of [34].
 * Fictional data only. Left uncommitted on purpose: each failing test is a finding.
 */
import {describe, expect, it} from 'vitest';
import {COMING_UP_TONE, CONTRACT_DECISION, MONITORING_SOURCE_STATUS} from '@/lib/constants';
import {summarize} from '@/lib/services/contracts';
import type {App, MonitoringSource} from './api-client';
import {calmHeading, comingUpTag, keyNumbers, upcomingDates} from './overview';

/** An app as the API returns it, with its contract summarised by the real [34] rules at `now`. */
function appWithDeadline(name: string, deadline: string, timeZone: string, now: Date, decisions: Parameters<typeof summarize>[1] = []): App {
  const contract = summarize({renewalDate: null, isAutoRenew: false, noticePeriodDays: null, timeZone, deadlineOverride: deadline}, decisions, now);
  return {id: `${name}-id`, name, noticeDeadline: deadline, renewalDate: null, health: {score: null}, contract} as unknown as App;
}

describe('[68] adversarial: Coming up tags', () => {
  it('ADV68-U1 a notice deadline on its last day west of UTC (still ahead, already "yesterday" in UTC) never reads "In -1 days"', () => {
    // 03:00 UTC on 28 Nov is 19:00 on 27 Nov in Los Angeles: the deadline's day is not over there ([34] isDeadlineAhead).
    const now = new Date('2026-11-28T03:00:00Z');
    const today = '2026-11-28'; // what page.tsx passes: todayIso(), the UTC date
    const app = appWithDeadline('Payroll Cloud', '2026-11-27', 'America/Los_Angeles', now);
    expect(app.contract!.isDeadlinePassed, 'precondition: still ahead in its own zone').toBe(false);
    const [row] = upcomingDates([app], today);
    expect(row, 'precondition: listed in Coming up, as isDeadlineAhead says').toBeDefined();
    // Its last day, in its own zone: "Today" (the code's own labels), never a negative count of days.
    expect(comingUpTag(row, today)).toEqual({label: 'today', tone: COMING_UP_TONE.soon});
  });

  it('ADV68-U2 a notice deadline with a decision already recorded is not flagged amber as due soon, and nothing counts it as overdue', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    const today = '2026-11-28';
    const decided = [{id: 'd1', deadline: '2026-12-03', decision: CONTRACT_DECISION.renew, note: 'Keep it', decidedBy: 'Avery Quinn', decidedAt: now}];
    const app = appWithDeadline('Room Booker', '2026-12-03', 'UTC', now, decided);
    expect(app.contract!.decision, 'precondition: decided').not.toBeNull();
    expect(keyNumbers([], [app], [], today, now).overdue, 'a decided deadline is not one passed with no decision').toBe(0);
    const [row] = upcomingDates([app], today);
    expect(row, 'precondition: the decided deadline is still listed').toBeDefined();
    // brand.md: amber says how urgent something is; a handled (decided) date stays quiet.
    expect(comingUpTag(row, today).tone, 'a decided deadline reads as quiet text, not an amber "due soon" badge').toBe(COMING_UP_TONE.later);
  });

  it('ADV68-U3 with nothing needing you today, the hero is calm only when nothing is overdue and a source has answered; overdue outranks the rest', () => {
    const answered = [{status: MONITORING_SOURCE_STATUS.reachable, lastRefreshedAt: '2026-11-28T08:00:00Z'}] as MonitoringSource[];
    const neverChecked = [{status: MONITORING_SOURCE_STATUS.configured, lastRefreshedAt: null}] as MonitoringSource[];
    // [77] An overdue deadline is named as the title (it needs someone), whether or not other notices are open.
    expect(calmHeading({open: 0, overdue: 2, staleSources: 1}, neverChecked).title).toBe('2 notice deadlines passed with no decision');
    expect(calmHeading({open: 3, overdue: 1, staleSources: 0}, answered).title).toBe('1 notice deadline passed with no decision');
    expect(calmHeading({open: 0, overdue: 0, staleSources: 0}, neverChecked).title).toBe('Nothing open yet, but nothing has been checked');
    expect(calmHeading({open: 1, overdue: 0, staleSources: 0}, neverChecked).title, 'an open notice someone entered is not "nothing open"').toBe('Nothing needs you today, but nothing has been checked');
    expect(calmHeading({open: 0, overdue: 0, staleSources: 1}, answered).title).toBe('Nothing needs you today, but some data is out of date');
    expect(calmHeading({open: 0, overdue: 0, staleSources: 0}, null).title, 'sources that could not be read are not called calm').toBe('Nothing needs you today, but some data is out of date');
    expect(calmHeading({open: 2, overdue: 0, staleSources: 0}, answered).title).toBe('Nothing needs you today');
  });
});
