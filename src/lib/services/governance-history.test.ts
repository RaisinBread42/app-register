import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  ADVISORY_SEVERITY,
  ADVISORY_SOURCE,
  APP_KIND,
  CONTRACT_DECISION,
  HISTORY_CHANGE,
  HISTORY_PERIOD,
  MATCH_STATUS,
  SCORE_CAUSE,
  type AdvisorySeverity,
} from '@/lib/constants';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import {archiveApp, createApp, unarchiveApp, updateApp} from './apps';
import {recordDecision, saveContract} from './contracts';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {governanceHistory, historyRange, type HistoryEntry, type HistoryQuery} from './governance-history';
import {assignMatch, changeMatchStatus} from './notice-actions';
import {listNotices, syncAppNotices} from './notices';
import {createPerson} from './people';
import {recordScoreChange} from './score-history';

/** [50] Governance history: a read-only, paged log of what changed across the portfolio over a period. Fictional people only. */

const ACTOR = {name: 'Morgan Admin', keyId: null};
const DAY_MS = 86_400_000;
const flaw = (id: string, severity: AdvisorySeverity = ADVISORY_SEVERITY.critical) => ({id, aliases: [], severity, summary: `Flaw ${id}`});

describe('governance history', () => {
  let t: TestDb;
  let avery: string;
  let blake: string;

  beforeEach(async () => {
    t = await createTestDb();
    avery = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    blake = (await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'})).id;
  });

  /** An app with one checked dependency, so an advisory on it opens a notice when synced. */
  async function appWithDependency(name: string, ownerId: string) {
    const appId = (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId})).id;
    const dependency = await addDependency(t.db, t.workspaceId, appId, {name: `${name.toLowerCase()}-lib`, currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: new Date(), latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    const report = async (ids: string[], at: Date, severity?: AdvisorySeverity) => {
      await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, ids.map((id) => flaw(id, severity)));
      await syncAppNotices(t.db, t.workspaceId, appId, at);
    };
    const match = async () => (await listNotices(t.db, t.workspaceId, {appId}))[0].matches[0].id;
    return {appId, report, match};
  }

  const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
  const history = (query: HistoryQuery = {}, today?: string, limit?: number) => governanceHistory(t.db, t.workspaceId, query, today, limit);
  const changes = (entries: HistoryEntry[]) => new Set(entries.map((entry) => entry.change));

  it('AC1: a period lists notices opened, resolved upstream and handled, status changes and assignments, score changes with reasons, deadline decisions, archiving and ownership changes', async () => {
    const portal = await appWithDependency('Portal', avery);
    const ledger = await appWithDependency('Ledger', blake);
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(10));
    await recordScoreChange(t.db, t.workspaceId, portal.appId, SCORE_CAUSE.dependencyCheck, daysAgo(10));
    await assignMatch(t.db, t.workspaceId, await portal.match(), {assigneeId: blake}, ACTOR, daysAgo(8));
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.reviewing}, ACTOR, daysAgo(7));
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.handled, note: 'Upgraded in PR #12'}, ACTOR, daysAgo(5));
    await portal.report([], daysAgo(4));
    await saveContract(t.db, t.workspaceId, ledger.appId, {renewalDate: addDaysIso(todayIso(), 60), noticePeriodDays: 30}, ACTOR);
    await recordDecision(t.db, t.workspaceId, ledger.appId, {decision: CONTRACT_DECISION.renew, note: 'Budget approved'}, ACTOR, daysAgo(3));
    await updateApp(t.db, t.workspaceId, portal.appId, {ownerId: blake, backupOwnerId: avery}, undefined, ACTOR);
    await archiveApp(t.db, t.workspaceId, ledger.appId, ACTOR);
    await unarchiveApp(t.db, t.workspaceId, ledger.appId, ACTOR);

    const page = await history({period: HISTORY_PERIOD.last30});
    expect([...changes(page.entries)].sort()).toEqual(
      [
        HISTORY_CHANGE.opened,
        HISTORY_CHANGE.assigned,
        HISTORY_CHANGE.status,
        HISTORY_CHANGE.handled,
        HISTORY_CHANGE.resolved,
        HISTORY_CHANGE.score,
        HISTORY_CHANGE.decision,
        HISTORY_CHANGE.owner,
        HISTORY_CHANGE.archive,
      ].sort(),
    );
    const reasons = page.entries.filter((entry) => entry.change === HISTORY_CHANGE.score && entry.event.appId === portal.appId).map((entry) => entry.event.note);
    expect(reasons).toContainEqual(expect.stringMatching(/^Dependency check: new: Critical advisory/));
    const owners = page.entries.filter((entry) => entry.change === HISTORY_CHANGE.owner).map((entry) => [entry.event.fromName, entry.event.toName]);
    expect(owners).toEqual(expect.arrayContaining([['Avery Owner', 'Blake Backup'], [null, 'Avery Owner']]));
    expect(page.entries.map((entry) => entry.event.occurredAt.getTime())).toEqual([...page.entries.map((entry) => entry.event.occurredAt.getTime())].sort((a, b) => b - a));
  });

  it('AC2: filters by app, by the person who owns the app now, and by kind of change', async () => {
    const portal = await appWithDependency('Portal', avery);
    const ledger = await appWithDependency('Ledger', blake);
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(2));
    await ledger.report(['GHSA-bbbb-0002-xxxx'], daysAgo(2));
    await changeMatchStatus(t.db, t.workspaceId, await ledger.match(), {status: MATCH_STATUS.handled, note: 'Patched'}, ACTOR, daysAgo(1));

    const appIds = async (query: HistoryQuery) => new Set((await history(query)).entries.map((entry) => entry.event.appId));
    expect(await appIds({appId: portal.appId})).toEqual(new Set([portal.appId]));
    expect(await appIds({ownerId: blake})).toEqual(new Set([ledger.appId]));
    const handled = await history({change: HISTORY_CHANGE.handled});
    expect(handled.entries.map((entry) => [entry.change, entry.event.appId])).toEqual([[HISTORY_CHANGE.handled, ledger.appId]]);
  });

  it('AC3: the summary counts notices handled, new critical notices and the median time to handle, over the whole period', async () => {
    const portal = await appWithDependency('Portal', avery);
    const ledger = await appWithDependency('Ledger', blake);
    const older = await appWithDependency('Older', avery);
    await older.report(['GHSA-cccc-0003-xxxx'], daysAgo(40));
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(10));
    await ledger.report(['GHSA-bbbb-0002-xxxx'], daysAgo(10), ADVISORY_SEVERITY.high);
    // Handled after 2 and 6 days: a median of 4. Portal is undone and handled again: still one notice, at its first handling.
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.handled, note: 'Upgraded'}, ACTOR, daysAgo(8));
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.reviewing}, ACTOR, daysAgo(7));
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.handled, note: 'Upgraded again'}, ACTOR, daysAgo(6));
    await changeMatchStatus(t.db, t.workspaceId, await ledger.match(), {status: MATCH_STATUS.handled, note: 'Patched'}, ACTOR, daysAgo(4));

    const {summary} = await history({period: HISTORY_PERIOD.last30}, undefined, 2);
    expect(summary.handled).toBe(2);
    expect(summary.newCritical).toBe(1);
    expect(summary.medianSecondsToHandle).toBeCloseTo(4 * 86_400, 0);
    expect((await history({period: HISTORY_PERIOD.last30, appId: ledger.appId})).summary).toMatchObject({handled: 1, newCritical: 0});
  });

  it('AC4: a handled and resolved notice keeps its source, severity and the reason it matched as they were then, and the handling keeps its evidence', async () => {
    const portal = await appWithDependency('Portal', avery);
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(3));
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.handled, note: 'Upgraded in PR #12'}, ACTOR, daysAgo(2));
    await portal.report([], daysAgo(1));

    const {entries} = await history();
    const opened = entries.find((entry) => entry.change === HISTORY_CHANGE.opened)?.event;
    expect(opened).toMatchObject({noticeSource: expect.any(String), toValue: 'critical', actor: 'System'});
    expect(opened?.note).toMatch(/portal-lib/);
    // [129] The automatic resolution says why it closed: the next check no longer lists the version in use.
    expect(entries.find((entry) => entry.change === HISTORY_CHANGE.resolved)?.event.note).toBe('Portal now uses portal-lib 1.0.0, which OSV does not list as affected');
    expect(entries.find((entry) => entry.change === HISTORY_CHANGE.handled)?.event.note).toBe('Upgraded in PR #12');
  });

  it('AC5: only names are shown, never an email address, and only this workspace', {timeout: 30_000}, async () => {
    const portal = await appWithDependency('Portal', avery);
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(1));
    await updateApp(t.db, t.workspaceId, portal.appId, {ownerId: blake}, undefined, ACTOR);
    const other = await createTestDb();
    const page = await governanceHistory(other.db, other.workspaceId, {});
    expect(page.entries).toEqual([]);
    expect(JSON.stringify(await history())).not.toMatch(/@/);
  });

  it('AC6: a long period comes a page at a time, and following the cursor gives every change once, newest first', async () => {
    const portal = await appWithDependency('Portal', avery);
    for (let day = 9; day >= 1; day--) {
      await portal.report([`GHSA-aaaa-000${day}-xxxx`], daysAgo(day));
    }
    const all = (await history({}, undefined, 100)).entries.map((entry) => entry.event.id);
    const paged: string[] = [];
    let before: string | null = null;
    do {
      const page = await history({before}, undefined, 4);
      expect(page.entries.length).toBeLessThanOrEqual(4);
      paged.push(...page.entries.map((entry) => entry.event.id));
      before = page.nextCursor;
    } while (before);
    expect(all.length).toBeGreaterThan(8);
    expect(paged).toEqual(all);
  });

  it('periods are whole UTC days, both ends included: "last 7 days" on 28 Nov is 22 Nov 00:00 up to 29 Nov 00:00', async () => {
    expect(historyRange({period: HISTORY_PERIOD.last7}, '2026-11-28')).toEqual({period: HISTORY_PERIOD.last7, from: '2026-11-22', to: '2026-11-28'});
    const portal = await appWithDependency('Portal', avery);
    const ledger = await appWithDependency('Ledger', blake);
    const late = await appWithDependency('Late', avery);
    await portal.report(['GHSA-aaaa-0001-xxxx'], new Date('2026-11-21T23:59:59.999Z'));
    await ledger.report(['GHSA-bbbb-0002-xxxx'], new Date('2026-11-22T00:00:00.000Z'));
    await late.report(['GHSA-cccc-0003-xxxx'], new Date('2026-11-29T00:00:00.000Z'));
    const opened = (await history({period: HISTORY_PERIOD.last7}, '2026-11-28')).entries.filter((entry) => entry.change === HISTORY_CHANGE.opened);
    expect(opened.map((entry) => entry.event.appId)).toEqual([ledger.appId]);
  });

  it('refuses a custom period that is backwards, longer than a year or not a real date, an unknown change and a made-up cursor', async () => {
    const custom = (from: string, to: string) => history({period: HISTORY_PERIOD.custom, from, to});
    await expect(custom('2026-11-28', '2026-11-01')).rejects.toThrow(/on or before/);
    await expect(custom('2025-01-01', '2026-11-28')).rejects.toThrow(/at most 366 days/);
    await expect(custom('2026-02-30', '2026-03-01')).rejects.toThrow(/must be a date/);
    await expect(history({change: 'everything'})).rejects.toThrow(/change must be one of/);
    await expect(history({before: "2026-11-28T00:00:00.000Z~a'; drop table apps; --"})).rejects.toThrow(/cursor/);
    expect(await custom('2026-01-01', '2027-01-01')).toMatchObject({range: {from: '2026-01-01', to: '2027-01-01'}});
  });
});
