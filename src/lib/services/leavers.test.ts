import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {ACCESS_SOURCE, APP_KIND, AUDIT_ACTION, HAND_OVER_ITEM, NOTICE_CATEGORY, NOTICE_SEVERITY, OWNERSHIP_CHANGE_REASON} from '@/lib/constants';
import {appNoticeMatches, apps, auditEvents, ownershipChanges} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addAccess, listAccess, markAccessRemoved} from './app-access';
import {createApp} from './apps';
import {enterNotice} from './entered-notices';
import {handOver, listLeavers, personFootprint} from './leavers';
import {assignMatch} from './notice-actions';
import {createPerson, updatePerson} from './people';

/** [79] Leaver hand-over: a person's footprint, the checklist that hands it over, and access marked removed. Fictional data only. */

const ADMIN = {name: 'Morgan Admin', keyId: null};
const LEFT_ON = '2020-01-31';

describe('[79] leaver hand-over', () => {
  let t: TestDb;
  let lee: string;
  let avery: string;
  let blake: string;
  let portal: string;
  let ledger: string;
  let wiki: string;

  const app = async (name: string, ownerId: string, backupOwnerId: string | null = null) =>
    (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.saas, ownerId, backupOwnerId})).id;
  const noticeAssignedTo = async (appId: string, personId: string) => {
    await enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: 'Per-seat price rises 8% at renewal', summary: 'The supplier wrote that the price rises.', sourceUrl: 'https://supplier.example/pricing-2027', effectiveOn: '2027-01-01', appIds: [appId]}, ADMIN);
    const [match] = await t.db.select().from(appNoticeMatches).where(eq(appNoticeMatches.appId, appId));
    await assignMatch(t.db, t.workspaceId, match.id, {assigneeId: personId}, ADMIN);
    return match.id;
  };

  beforeEach(async () => {
    t = await createTestDb();
    lee = (await createPerson(t.db, t.workspaceId, {name: 'Lee Leaver', email: 'lee@example.test'})).id;
    avery = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    blake = (await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'})).id;
    portal = await app('Customer Portal', lee, avery);
    ledger = await app('Ledgerline', avery, lee);
    wiki = await app('Team Wiki', avery);
  });

  it('AC1: a person\'s page lists every app they own, back up or have access to, and their open notices', async () => {
    await addAccess(t.db, t.workspaceId, wiki, {personId: lee, note: 'Editor in the Cloudflare account'}, ADMIN, ACCESS_SOURCE.manual);
    await noticeAssignedTo(wiki, lee);
    const footprint = await personFootprint(t.db, t.workspaceId, lee);
    expect(footprint.owns.map((owned) => owned.name)).toEqual(['Customer Portal']);
    expect(footprint.backs.map((backed) => backed.name)).toEqual(['Ledgerline']);
    expect(footprint.access.map((row) => [row.appName, row.note])).toEqual([['Team Wiki', 'Editor in the Cloudflare account']]);
    expect(footprint.notices.map((notice) => [notice.appName, notice.title])).toEqual([['Team Wiki', 'Per-seat price rises 8% at renewal']]);
    expect(footprint.progress).toEqual({done: 0, total: 4});
  }, 60_000);

  it('AC3: the checklist hands one app over, then all the rest to one person; an app is never left without an owner, and each change is recorded', async () => {
    const matchId = await noticeAssignedTo(wiki, lee);
    await updatePerson(t.db, t.workspaceId, lee, {status: 'left', leftOn: LEFT_ON});
    const afterOne = await handOver(t.db, t.workspaceId, lee, {toPersonId: blake, items: [{kind: HAND_OVER_ITEM.owner, id: portal}]}, ADMIN);
    expect(afterOne.owns).toEqual([]);
    const all = await handOver(t.db, t.workspaceId, lee, {toPersonId: blake}, ADMIN);
    expect({owns: all.owns, backs: all.backs, notices: all.notices}).toEqual({owns: [], backs: [], notices: []});
    const rows = await t.db.select({id: apps.id, ownerId: apps.ownerId, backupOwnerId: apps.backupOwnerId}).from(apps);
    expect(rows.find((row) => row.id === portal)).toEqual({id: portal, ownerId: blake, backupOwnerId: avery});
    expect(rows.find((row) => row.id === ledger)).toEqual({id: ledger, ownerId: avery, backupOwnerId: blake});
    expect(rows.every((row) => row.ownerId !== null)).toBe(true);
    const [match] = await t.db.select().from(appNoticeMatches).where(eq(appNoticeMatches.id, matchId));
    expect(match.assigneeId).toBe(blake);
    expect((await t.db.select().from(ownershipChanges)).map((row) => [row.role, row.reason])).toEqual([
      ['owner', OWNERSHIP_CHANGE_REASON.leaver],
      ['backup_owner', OWNERSHIP_CHANGE_REASON.leaver],
    ]);
    expect(all.progress).toEqual({done: 3, total: 3});
  }, 60_000);

  it('AC4: marking access removed records who, when and why; it leaves the active list, stays in the history, and the checklist shows progress until it is complete', async () => {
    await updatePerson(t.db, t.workspaceId, lee, {status: 'left', leftOn: LEFT_ON});
    const access = await addAccess(t.db, t.workspaceId, wiki, {personId: lee}, ADMIN, ACCESS_SOURCE.manual);
    expect((await personFootprint(t.db, t.workspaceId, lee)).progress).toEqual({done: 0, total: 3});
    const removed = await markAccessRemoved(t.db, t.workspaceId, wiki, access.id, {reason: 'Leaving'}, ADMIN);
    expect(removed).toMatchObject({removedBy: 'Morgan Admin', removalReason: 'Leaving', removedAt: expect.any(Date)});
    const footprint = await personFootprint(t.db, t.workspaceId, lee);
    expect(footprint.access).toEqual([]);
    expect(footprint.progress).toEqual({done: 1, total: 3});
    expect((await listAccess(t.db, t.workspaceId, wiki)).map((row) => row.removalReason)).toEqual(['Leaving']);
    const done = await handOver(t.db, t.workspaceId, lee, {toPersonId: blake}, ADMIN);
    expect(done.progress).toEqual({done: 3, total: 3});
    expect(await listLeavers(t.db, t.workspaceId)).toEqual([]);
  }, 60_000);

  it('someone who is both an owner and an access holder of the same app: handing the app over leaves the access to be marked removed', async () => {
    await updatePerson(t.db, t.workspaceId, lee, {status: 'left', leftOn: LEFT_ON});
    await addAccess(t.db, t.workspaceId, portal, {personId: lee}, ADMIN, ACCESS_SOURCE.manual);
    const footprint = await handOver(t.db, t.workspaceId, lee, {toPersonId: avery, items: [{kind: HAND_OVER_ITEM.owner, id: portal}]}, ADMIN);
    expect(footprint.owns).toEqual([]);
    expect(footprint.access.map((row) => row.appName)).toEqual(['Customer Portal']);
    // Avery was the backup: as the new owner they cannot also be the backup, so it is left empty, never the leaver.
    const [row] = await t.db.select({ownerId: apps.ownerId, backupOwnerId: apps.backupOwnerId}).from(apps).where(eq(apps.id, portal));
    expect(row).toEqual({ownerId: avery, backupOwnerId: null});
    expect(await listLeavers(t.db, t.workspaceId)).toEqual([{id: lee, name: 'Lee Leaver', leftOn: LEFT_ON, owns: 0, backs: 1, activeAccess: 1, openNotices: 0, arrangements: 0, risks: 0, agreements: 0, obligations: 0}]);
  }, 60_000);

  it('a new owner who has also left is refused, and nothing changes', async () => {
    await updatePerson(t.db, t.workspaceId, lee, {status: 'left', leftOn: LEFT_ON});
    await updatePerson(t.db, t.workspaceId, blake, {status: 'left', leftOn: LEFT_ON});
    await expect(handOver(t.db, t.workspaceId, lee, {toPersonId: blake}, ADMIN)).rejects.toThrow(/Blake Backup has left too/);
    await expect(handOver(t.db, t.workspaceId, lee, {toPersonId: lee}, ADMIN)).rejects.toThrow(/someone else/);
    expect((await personFootprint(t.db, t.workspaceId, lee)).owns.map((owned) => owned.id)).toEqual([portal]);
    expect(await t.db.select().from(ownershipChanges)).toEqual([]);
  }, 60_000);

  it('marking access removed twice keeps the first who, when and why, and records one audit event', async () => {
    const access = await addAccess(t.db, t.workspaceId, wiki, {personId: lee}, ADMIN, ACCESS_SOURCE.manual);
    const first = await markAccessRemoved(t.db, t.workspaceId, wiki, access.id, {reason: 'Leaving'}, ADMIN);
    const second = await markAccessRemoved(t.db, t.workspaceId, wiki, access.id, {reason: 'Moved team'}, {name: 'Riley Admin', keyId: null});
    expect(second).toEqual(first);
    expect(await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.accessRemoved))).toHaveLength(1);
  }, 60_000);
});
