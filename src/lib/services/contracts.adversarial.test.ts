import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, CONTRACT_DECISION} from '@/lib/constants';
import {timeZones} from '@/lib/contract-dates';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {todayIso} from '@/lib/notice-alerts';
import type {App} from '@/lib/ui/api-client';
import {nextDate} from '@/lib/ui/catalog';
import {comingUpTag, keyNumbers, upcomingDates} from '@/lib/ui/overview';
import {createApp, getApp, listActiveApps, updateApp} from './apps';
import {contractSummaries, recordDecision, saveContract} from './contracts';
import {listAlertsForApp} from './notice-alerts';
import {createPerson} from './people';

/** ADV-34: adversarial tests for [34] Contracts and deadlines. Each test asserts what the spec / AC asks for. */

const TODAY = '2026-11-28';
const NOW = new Date('2026-11-28T12:00:00Z');
const ACTOR = {name: 'API key "Adv"', keyId: null};
const asJson = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;

describe('ADV-34 contracts and deadlines', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Ledgerline', kind: APP_KIND.saas, ownerId: owner.id}, TODAY)).id;
  });
  afterEach(() => vi.useRealTimers());

  it('ADV-34-1 clearing the notice deadline on the app (form / PATCH noticeDeadline: null) clears it, when the contract has a notice period', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', noticePeriodDays: 30}, ACTOR, TODAY);
    const cleared = await updateApp(t.db, t.workspaceId, appId, {noticeDeadline: null}, TODAY, ACTOR);
    // The person sent null; the app answers 200 with the old date back.
    expect(cleared.noticeDeadline).toBeNull();
  });

  it('ADV-34-2 moving the renewal date earlier (PATCH renewalDate only) re-works the deadline from the notice period instead of failing on the stale deadline', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', noticePeriodDays: 30}, ACTOR, TODAY);
    // Deadline now 2027-03-01. Renewal moves to 2027-02-15 → deadline should become 2027-01-16.
    const moved = await updateApp(t.db, t.workspaceId, appId, {renewalDate: '2027-02-15'}, TODAY, ACTOR).catch((error: Error) => error);
    expect(moved).not.toBeInstanceOf(Error);
    expect((moved as Awaited<ReturnType<typeof updateApp>>).noticeDeadline).toBe('2027-01-16');
  });

  it('ADV-34-3 a contract POST that leaves out the renewal date (all fields optional per OpenAPI) keeps the renewal date', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', noticePeriodDays: 30, timeZone: 'Europe/London'}, ACTOR, TODAY);
    await saveContract(t.db, t.workspaceId, appId, {isAutoRenew: true}, ACTOR, TODAY);
    const app = await getApp(t.db, t.workspaceId, appId, TODAY);
    expect({renewal: app.renewalDate, deadline: app.noticeDeadline, period: app.contract?.noticePeriodDays, zone: app.contract?.timeZone}).toEqual({
      renewal: '2027-03-31',
      deadline: '2027-03-01',
      period: 30,
      zone: 'Europe/London',
    });
  });

  it('ADV-34-4 on its last day in America/Los_Angeles (already the next day in UTC) the deadline stays on the Overview and as the app\'s next date', async () => {
    // Deadline 2026-11-27. At 2026-11-28T05:00Z it is 21:00 on the 27th in Los Angeles: not passed, still actionable.
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2026-12-27', noticePeriodDays: 30, timeZone: 'America/Los_Angeles'}, ACTOR, TODAY);
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-11-28T05:00:00Z'));
    const today = todayIso(); // what the Overview / Applications pages pass (UTC)
    const apps = asJson<App[]>(await listActiveApps(t.db, t.workspaceId, {}, today));
    expect(apps[0].contract).toMatchObject({cancellationDeadline: '2026-11-27', isOverdue: false});
    const rows = upcomingDates(apps, today).filter((row) => row.kind === 'notice');
    // [77] Coming up lists it once, on its last day ("today"), not as passed.
    expect({
      overviewRows: rows.map((row) => `${row.date} ${comingUpTag(row, today).label}`),
      overdue: keyNumbers([], apps, [], today).overdue,
      nextDate: nextDate(apps[0], today)?.date,
    }).toEqual({overviewRows: ['2026-11-27 today'], overdue: 0, nextDate: '2026-11-27'});
  });

  it('ADV-34-5 in Pacific/Auckland a deadline that has passed is counted once on the Overview, not both "due soon" and "passed"', async () => {
    // Deadline 2026-11-28. At 2026-11-28T12:00Z it is 01:00 on the 29th in Auckland: passed.
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2026-12-28', noticePeriodDays: 30, timeZone: 'Pacific/Auckland'}, ACTOR, TODAY);
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(NOW);
    const today = todayIso();
    const apps = asJson<App[]>(await listActiveApps(t.db, t.workspaceId, {}, today));
    expect(apps[0].contract?.isOverdue).toBe(true);
    // [77] Coming up lists it once, as passed with no decision, and it is counted once as overdue.
    const rows = upcomingDates(apps, today).filter((row) => row.kind === 'notice');
    expect({rows: rows.map((row) => comingUpTag(row, today).label), overdue: keyNumbers([], apps, [], today).overdue}).toEqual({rows: ['Passed with no decision'], overdue: 1});
  });

  it('ADV-34-6 a time zone in another case or an alias is stored as one the contract form can show (canonical name), or refused', async () => {
    const stored: Record<string, string | undefined> = {};
    for (const zone of ['europe/london', 'US/Pacific']) {
      const result = await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-03-31', noticePeriodDays: 30, timeZone: zone}, ACTOR, TODAY).then(
        () => 'saved',
        () => 'refused',
      );
      const zoneNow = (await contractSummaries(t.db, t.workspaceId, [appId], NOW)).get(appId)?.timeZone;
      stored[zone] = result === 'saved' ? zoneNow : 'refused';
    }
    const formOptions = new Set(timeZones());
    // Every stored zone must be one of the Selector's options, or the form shows an empty time zone.
    expect(Object.entries(stored).filter(([, value]) => value !== 'refused' && !formOptions.has(value!))).toEqual([]);
  });

  it('ADV-34-7 a decision recorded before the deadline stops the "N days before" reminder alerts for that deadline', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-06-30', noticePeriodDays: 30}, ACTOR, TODAY);
    expect((await listAlertsForApp(t.db, t.workspaceId, appId)).length).toBeGreaterThan(0);
    await recordDecision(t.db, t.workspaceId, appId, {decision: CONTRACT_DECISION.cancel, note: 'Moving to another supplier'}, ACTOR, NOW);
    const scheduled = (await listAlertsForApp(t.db, t.workspaceId, appId)).filter((alert) => alert.status === 'scheduled');
    expect(scheduled.map((alert) => alert.dueOn)).toEqual([]);
  });

  it('ADV-34-8 a decided upcoming deadline is not still counted as "Decide before they pass" on the Overview', async () => {
    await saveContract(t.db, t.workspaceId, appId, {renewalDate: '2027-01-10', noticePeriodDays: 30}, ACTOR, TODAY);
    await recordDecision(t.db, t.workspaceId, appId, {decision: CONTRACT_DECISION.renew, note: 'Budget approved'}, ACTOR, NOW);
    const apps = asJson<App[]>(await listActiveApps(t.db, t.workspaceId, {}, TODAY));
    expect(apps[0].contract?.decision).not.toBeNull();
    // [77] Coming up shows it as quiet decided text, never as one to decide.
    const [row] = upcomingDates(apps, TODAY).filter((date) => date.kind === 'notice');
    expect(comingUpTag(row, TODAY).label).toMatch(/· decided$/);
  });
});
