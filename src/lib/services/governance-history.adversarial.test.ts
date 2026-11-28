import {eq, sql} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, APP_TAB, AUDIT_ACTION, HISTORY_CHANGE, HISTORY_PERIOD, MATCH_STATUS, appTabRoute, type AdvisorySeverity} from '@/lib/constants';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import {historyEntryHref} from '@/lib/ui/governance-history';
import type {HistoryEntry as UiHistoryEntry} from '@/lib/ui/api-client';
import {archiveApp, createApp, getApp, unarchiveApp, updateApp} from './apps';
import {saveContract} from './contracts';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {governanceHistory, type HistoryEntry, type HistoryQuery} from './governance-history';
import {changeMatchStatus, listAuditEvents, undoLastAction} from './notice-actions';
import {listNotices, syncAppNotices} from './notices';
import {createPerson} from './people';

/** [50] Adversarial review of Governance history, kept as regression tests (adapted where the design changed). Fictional people only. */

const ACTOR = {name: 'Morgan Admin', keyId: null};
const DAY_MS = 86_400_000;
const flaw = (id: string, severity: AdvisorySeverity = ADVISORY_SEVERITY.critical) => ({id, aliases: [], severity, summary: `Flaw ${id}`});

/** The JSON the API sends the page (dates as strings), so the UI helpers see what the browser sees. */
const asJson = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;

describe('adversarial: governance history [50]', () => {
  let t: TestDb;
  let avery: string;

  beforeEach(async () => {
    t = await createTestDb();
    avery = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  async function appWithDependency(name: string) {
    const appId = (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId: avery})).id;
    const dependency = await addDependency(t.db, t.workspaceId, appId, {name: `${name.toLowerCase()}-lib`, currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: new Date(), latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    const report = async (ids: string[], at: Date, severity?: AdvisorySeverity) => {
      await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, ids.map((id) => flaw(id, severity)));
      await syncAppNotices(t.db, t.workspaceId, appId, at);
    };
    const match = async () => (await listNotices(t.db, t.workspaceId, {appId}))[0].matches[0].id;
    const setVersion = (version: string) => t.db.update(appDependencies).set({currentVersion: version}).where(eq(appDependencies.id, dependency.id));
    return {appId, report, match, setVersion};
  }

  const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
  const history = (query: HistoryQuery = {}, today?: string, limit?: number) => governanceHistory(t.db, t.workspaceId, query, today, limit);
  const ofChange = (entries: HistoryEntry[], change: string) => entries.filter((entry) => entry.change === change);

  it('AC4 append-only: a notice resolved upstream stays in the history after the source reports it again', async () => {
    const portal = await appWithDependency('Portal');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(10));
    await portal.report([], daysAgo(8));
    const before = ofChange((await history({period: HISTORY_PERIOD.last30})).entries, HISTORY_CHANGE.resolved);
    expect(before).toHaveLength(1);

    // The source reports it again two days later: the match's resolved_at is cleared.
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(6));

    const after = ofChange((await history({period: HISTORY_PERIOD.last30})).entries, HISTORY_CHANGE.resolved);
    expect(after.map((entry) => entry.event.id)).toEqual(before.map((entry) => entry.event.id));
  });

  it('AC4 append-only: unarchiving an app does not erase its archiving from the history, and archiving never reads as a source resolving a notice', async () => {
    const portal = await appWithDependency('Portal');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(3));
    await archiveApp(t.db, t.workspaceId, portal.appId, ACTOR);
    const before = ofChange((await history()).entries, HISTORY_CHANGE.archive);
    expect(before).toHaveLength(1);

    await unarchiveApp(t.db, t.workspaceId, portal.appId, ACTOR);

    const after = (await history()).entries;
    expect(ofChange(after, HISTORY_CHANGE.archive).map((entry) => entry.event.id)).toEqual(expect.arrayContaining(before.map((entry) => entry.event.id)));
    expect(ofChange(after, HISTORY_CHANGE.archive)).toHaveLength(2);
    expect(ofChange(after, HISTORY_CHANGE.resolved)).toEqual([]);
  });

  it('AC4: a handled notice keeps the reason it originally matched (and its severity) after the source re-reads it', async () => {
    const portal = await appWithDependency('Portal');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(5));
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.handled, note: 'Upgraded to 1.0.1'}, ACTOR, daysAgo(4));
    const original = ofChange((await history()).entries, HISTORY_CHANGE.opened)[0].event;
    expect(original.note).toContain('1.0.0');

    // 1.0.1 is still affected, and the source re-rates the advisory: the next check re-reads the match.
    await portal.setVersion('1.0.1');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(1), ADVISORY_SEVERITY.high);

    const opened = ofChange((await history()).entries, HISTORY_CHANGE.opened).at(-1)?.event;
    expect({note: opened?.note, severity: opened?.toValue}).toEqual({note: original.note, severity: original.toValue});
  });

  it('AC3/AC4 append-only: the summary of a period that is over does not change when a source later re-rates a notice', async () => {
    const portal = await appWithDependency('Portal');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(5));
    const pastPeriod = {period: HISTORY_PERIOD.custom, from: addDaysIso(todayIso(), -6), to: addDaysIso(todayIso(), -4)};
    const pastSummary = (await history(pastPeriod)).summary;
    expect(pastSummary.newCritical).toBe(1);

    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(1), ADVISORY_SEVERITY.high);

    expect((await history(pastPeriod)).summary).toEqual(pastSummary);
  });

  it('AC1 complete: a cancellation-deadline notice the check opens from a contract is listed as opened', async () => {
    const ledger = (await createApp(t.db, t.workspaceId, {name: 'Ledger', kind: APP_KIND.saas, ownerId: avery})).id;
    await saveContract(t.db, t.workspaceId, ledger, {renewalDate: addDaysIso(todayIso(), 40), noticePeriodDays: 30}, ACTOR);
    await syncAppNotices(t.db, t.workspaceId, ledger, daysAgo(1));
    const notices = await listNotices(t.db, t.workspaceId, {appId: ledger});
    expect(notices).toHaveLength(1);

    const opened = ofChange((await history()).entries, HISTORY_CHANGE.opened);
    expect(opened.map((entry) => entry.event.noticeId)).toEqual([notices[0].id]);
  });

  it('AC2: the row of a handled notice still opens what it refers to after its source stops reporting it: its app, whose Activity tab lists the handling', async () => {
    const portal = await appWithDependency('Portal');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(3));
    await changeMatchStatus(t.db, t.workspaceId, await portal.match(), {status: MATCH_STATUS.handled, note: 'Upgraded in PR #12'}, ACTOR, daysAgo(2));
    await portal.report([], daysAgo(1));

    const handled = ofChange((await history()).entries, HISTORY_CHANGE.handled)[0];
    const href = historyEntryHref(asJson<UiHistoryEntry>(handled));
    expect(href).toBe(appTabRoute(portal.appId, APP_TAB.activity));
    const activity = await listAuditEvents(t.db, t.workspaceId, {appId: portal.appId});
    expect(activity.map((event) => event.id)).toContain(handled.event.id);
  });

  it('AC1: an owner change sent with an upper-case person id (a valid UUID the API accepts) names the new owner', async () => {
    const blake = (await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'})).id;
    const portal = (await createApp(t.db, t.workspaceId, {name: 'Portal', kind: APP_KIND.saas, ownerId: avery})).id;
    await updateApp(t.db, t.workspaceId, portal, {ownerId: blake.toUpperCase()}, undefined, ACTOR);
    expect((await getApp(t.db, t.workspaceId, portal)).owner.id).toBe(blake);

    const owners = ofChange((await history()).entries, HISTORY_CHANGE.owner).map((entry) => [entry.event?.fromName, entry.event?.toName]);
    expect(owners).toEqual([['Avery Owner', 'Blake Backup']]);
  });

  it('AC1: an edit that keeps the same owner (sent in upper case) records no ownership change', async () => {
    const portal = (await createApp(t.db, t.workspaceId, {name: 'Portal', kind: APP_KIND.saas, ownerId: avery})).id;
    await updateApp(t.db, t.workspaceId, portal, {name: 'Portal 2', ownerId: avery.toUpperCase()}, undefined, ACTOR);
    expect((await getApp(t.db, t.workspaceId, portal)).owner.id).toBe(avery);

    expect(ofChange((await history()).entries, HISTORY_CHANGE.owner)).toEqual([]);
  });

  it('AC6: following the cursor gives every change once when many share one timestamp across the three streams', async () => {
    const portal = await appWithDependency('Portal');
    const at = daysAgo(2);
    await portal.report(['GHSA-aaaa-0001-xxxx', 'GHSA-aaaa-0002-xxxx', 'GHSA-aaaa-0003-xxxx', 'GHSA-aaaa-0004-xxxx'], at);
    await portal.report([], at);
    const all = (await history({}, undefined, 100)).entries.map((entry) => entry.event.id);
    expect(all.length).toBeGreaterThanOrEqual(8);
    for (const size of [1, 2, 3]) {
      const paged: string[] = [];
      let before: string | null = null;
      do {
        const page = await history({before}, undefined, size);
        paged.push(...page.entries.map((entry) => entry.event.id));
        before = page.nextCursor;
      } while (before);
      expect(paged).toEqual(all);
    }
  });

  it('AC6: paging stays exact for events stored with microseconds at the same millisecond', async () => {
    const portal = (await createApp(t.db, t.workspaceId, {name: 'Portal', kind: APP_KIND.saas, ownerId: avery})).id;
    for (const micros of ['000100', '000900', '000500', '999999', '999000']) {
      await t.db.execute(
        sql`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id) values (gen_random_uuid(), ${t.workspaceId}, ${`2026-11-27T10:00:00.${micros}Z`}::timestamptz, 'System', ${AUDIT_ACTION.appArchived}, 'app', ${portal}, ${portal})`,
      );
    }
    const all = (await history({}, '2026-11-28', 100)).entries.map((entry) => entry.event.id);
    expect(all).toHaveLength(5);
    const paged: string[] = [];
    let before: string | null = null;
    do {
      const page = await history({before}, '2026-11-28', 1);
      paged.push(...page.entries.map((entry) => entry.event.id));
      before = page.nextCursor;
    } while (before);
    expect(paged).toEqual(all);
  });

  // REASONED (the expected value is a decision, not the criteria's): a handling undone straight away is counted.
  it('AC3 (decided): a handling that was undone, and the notice never handled again, is not counted as handled', async () => {
    const portal = await appWithDependency('Portal');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(3));
    const matchId = await portal.match();
    await changeMatchStatus(t.db, t.workspaceId, matchId, {status: MATCH_STATUS.handled, note: 'Wrong notice'}, ACTOR, daysAgo(2));
    await undoLastAction(t.db, t.workspaceId, matchId, ACTOR);

    expect((await history()).summary).toMatchObject({handled: 0, medianSecondsToHandle: null});
  });

  // REASONED: one critical advisory on two apps; is that "1 new critical" or "2"?
  it('AC3 (decided): new critical counts each notice on an application, as handled does: one advisory on two apps is two', async () => {
    const portal = await appWithDependency('Portal');
    const ledger = await appWithDependency('Ledger');
    await portal.report(['GHSA-aaaa-0001-xxxx'], daysAgo(2));
    await ledger.report(['GHSA-aaaa-0001-xxxx'], daysAgo(2));

    expect((await history()).summary.newCritical).toBe(2);
  });
});
