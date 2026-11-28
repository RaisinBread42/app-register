import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, CONTRACT_DECISION, NOTICE_CATEGORY, NOTICE_SEVERITY} from '@/lib/constants';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp, getApp, listActiveApps, updateApp} from './apps';
import {contractSummaries, recordDecision, saveContract} from './contracts';
import {listAuditEvents} from './notice-actions';
import {listNotices, syncAppNotices} from './notices';
import {listAlertsForApp} from './notice-alerts';
import {createPerson} from './people';

/** [34] Contracts and deadlines (Journey D), on the real services. */

const TODAY = '2026-11-28';
const NOW = new Date('2026-11-28T12:00:00Z');
const ACTOR = {name: 'API key "Test"', keyId: null};

describe('contracts and deadlines', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: APP_KIND.saas, ownerId: owner.id}, TODAY)).id;
  });

  const summary = async (now = NOW) => (await contractSummaries(t.db, t.workspaceId, [appId], now)).get(appId)!;

  it('AC1/AC2: a contract keeps every version; the cancellation deadline is the renewal date minus the notice period, and the app\'s own dates and alerts follow it', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', isAutoRenew: true, noticePeriodDays: 30, timeZone: 'Europe/London'}, ACTOR, TODAY);
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', isAutoRenew: true, noticePeriodDays: 60, timeZone: 'Europe/London'}, ACTOR, TODAY);
    const app = await getApp(t.db, t.workspaceId, appId, TODAY);
    expect(app.contract).toMatchObject({renewalDate: '2027-03-31', isAutoRenew: true, noticePeriodDays: 60, timeZone: 'Europe/London', cancellationDeadline: '2027-01-30', isDeadlineManual: false, isOverdue: false});
    expect(app.contractHistory.map((row) => [row.noticePeriodDays, row.cancellationDeadline, row.createdBy])).toEqual([
      [60, '2027-01-30', ACTOR.name],
      [30, '2027-03-01', ACTOR.name],
    ]);
    expect([app.renewalDate, app.noticeDeadline]).toEqual(['2027-03-31', '2027-01-30']);
    expect(new Set((await listAlertsForApp(t.db, t.workspaceId, appId)).map((alert) => alert.noticeDeadline))).toEqual(new Set(['2027-01-30']));
  });

  it('AC2: a deadline set by hand wins and is labelled; bad input is refused with a message', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', noticePeriodDays: 30, deadlineOverride: '2027-02-15'}, ACTOR, TODAY);
    expect(await summary()).toMatchObject({cancellationDeadline: '2027-02-15', isDeadlineManual: true});
    const refuse = (input: object) => saveContract(t.db, t.workspaceId, appId, input, ACTOR, TODAY);
    await expect(refuse({noticePeriodDays: -1})).rejects.toThrow(/Notice period/);
    await expect(refuse({noticePeriodDays: 3651})).rejects.toThrow(/Notice period/);
    await expect(refuse({noticePeriodDays: 1.5})).rejects.toThrow(/Notice period/);
    await expect(refuse({timeZone: 'Mars/Olympus'})).rejects.toThrow(/Time zone/);
    await expect(refuse({renewalDate: '2027-03-31', deadlineOverride: '2027-04-01'})).rejects.toThrow(/on or before the renewal date/);
  });

  it('AC1: dates typed on the app itself follow into the contract: a new renewal date moves a worked-out deadline; a typed notice deadline becomes the notice period (as the migration does)', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', noticePeriodDays: 30}, ACTOR, TODAY);
    const moved = await updateApp(t.db, t.workspaceId, appId, {renewalDate: '2027-06-30'}, TODAY, ACTOR);
    expect(moved.contract).toMatchObject({renewalDate: '2027-06-30', cancellationDeadline: '2027-05-31', isDeadlineManual: false});
    expect(moved.noticeDeadline).toBe('2027-05-31');
    const typed = await updateApp(t.db, t.workspaceId, appId, {noticeDeadline: '2027-05-01'}, TODAY, ACTOR);
    expect(typed.contract).toMatchObject({cancellationDeadline: '2027-05-01', noticePeriodDays: 60, isDeadlineManual: false});
    expect(typed.contractHistory).toHaveLength(3);
  });

  it('AC3: a deadline that passed with no decision stays overdue (however long ago) until someone records one; the decision writes an audit event; a new deadline needs its own', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2026-12-08', noticePeriodDays: 90}, ACTOR, TODAY);
    expect(await summary()).toMatchObject({cancellationDeadline: '2026-09-09', isOverdue: true, decision: null});
    expect((await listActiveApps(t.db, t.workspaceId, {}, TODAY))[0].contract?.isOverdue).toBe(true);

    await expect(recordDecision(t.db, t.workspaceId, appId, {decision: 'maybe', note: 'x'}, ACTOR, NOW)).rejects.toThrow(/Decision: choose/);
    await expect(recordDecision(t.db, t.workspaceId, appId, {decision: CONTRACT_DECISION.renew, note: '  '}, ACTOR, NOW)).rejects.toThrow(/Note is required/);
    await recordDecision(t.db, t.workspaceId, appId, {decision: CONTRACT_DECISION.renegotiate, note: 'Asked for 10% off; vendor replies by Friday'}, ACTOR, NOW);
    expect(await summary()).toMatchObject({isOverdue: false, decision: {decision: CONTRACT_DECISION.renegotiate, deadline: '2026-09-09', decidedBy: ACTOR.name}});
    const [event] = await listAuditEvents(t.db, t.workspaceId, {appId});
    expect(event).toMatchObject({action: AUDIT_ACTION.contractDecided, fromValue: '2026-09-09', toValue: CONTRACT_DECISION.renegotiate, note: 'Asked for 10% off; vendor replies by Friday'});

    // Renewed for another year: the next deadline has no decision yet, and is not overdue until it passes.
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-12-08', noticePeriodDays: 90}, ACTOR, TODAY);
    expect(await summary()).toMatchObject({cancellationDeadline: '2027-09-09', isOverdue: false, decision: null});
    expect((await getApp(t.db, t.workspaceId, appId, TODAY)).contractDecisions).toHaveLength(1);
  });

  it('AC3: the deadline passes at the end of its day in the contract\'s time zone', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', noticePeriodDays: 30, timeZone: 'Pacific/Auckland'}, ACTOR, TODAY);
    expect((await summary(new Date('2027-03-01T10:00:00Z'))).isOverdue).toBe(false);
    expect((await summary(new Date('2027-03-01T11:30:00Z'))).isOverdue).toBe(true);
  });

  it('a decision needs a deadline to decide on', async () => {
    await expect(recordDecision(t.db, t.workspaceId, appId, {decision: CONTRACT_DECISION.cancel, note: 'Too early'}, ACTOR, NOW)).rejects.toThrow(/no cancellation deadline/);
  });

  it('AC4: a deadline within 90 days raises a notice in the Deadline category (high once passed); a decision resolves it', async () => {
    // 23 days away: medium (within 30 days).
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-01-20', noticePeriodDays: 30}, ACTOR, TODAY);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW, TODAY);
    const [soon] = await listNotices(t.db, t.workspaceId, {category: NOTICE_CATEGORY.deadline});
    expect(soon).toMatchObject({category: NOTICE_CATEGORY.deadline, severity: NOTICE_SEVERITY.medium, dueOn: '2026-12-21', title: 'Ledgerline: cancellation deadline on 2026-12-21'});
    expect(soon.matches[0].confidence).toBe('high');

    await recordDecision(t.db, t.workspaceId, appId, {decision: CONTRACT_DECISION.cancel, note: 'Moving to the new supplier'}, ACTOR, NOW);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW, TODAY);
    // Resolved: it leaves the open list (the inbox).
    expect(await listNotices(t.db, t.workspaceId, {category: NOTICE_CATEGORY.deadline})).toEqual([]);
  });

  it('a deadline more than 90 days away raises no notice yet; a passed one with no decision is high', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-09-30', noticePeriodDays: 30}, ACTOR, TODAY);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW, TODAY);
    expect(await listNotices(t.db, t.workspaceId, {category: NOTICE_CATEGORY.deadline})).toEqual([]);
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2026-12-01', noticePeriodDays: 30}, ACTOR, TODAY);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW, TODAY);
    const notices = await listNotices(t.db, t.workspaceId, {category: NOTICE_CATEGORY.deadline});
    expect(notices.map((notice) => [notice.severity, notice.title])).toContainEqual([NOTICE_SEVERITY.high, 'Ledgerline: the cancellation deadline passed on 2026-11-01 with no decision']);
  });
});
