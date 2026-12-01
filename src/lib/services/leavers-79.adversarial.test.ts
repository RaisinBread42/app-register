import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {ACCESS_SOURCE, APP_KIND, AUDIT_ACTION, HAND_OVER_ITEM, PERSON_STATUS} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {apps, auditEvents, people} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {planAccessImport, commitAccessImport} from './access-csv';
import {addAccess} from './app-access';
import {createApp} from './apps';
import {handOver, listLeavers, personFootprint} from './leavers';
import {createPerson, updatePerson} from './people';
import {removePersonalData} from './personal-data';

/**
 * [79] Adversarial: where the leaver hand-over does less than it promises. Fictional data only.
 * `between` simulates another Admin's change committing after this hand-over read the footprint and before it locks
 * the app (READ COMMITTED: the footprint read takes no lock). It runs inside activeAccessOf, which personFootprint
 * calls between reading the apps and locking them.
 */
const hooks: {between: ((tx: AppDatabase) => Promise<void>) | null} = {between: null};
vi.mock('./app-access', async (importOriginal) => {
  const original = await importOriginal<typeof import('./app-access')>();
  return {
    ...original,
    activeAccessOf: async (db: AppDatabase, workspaceId: string, personId: string) => {
      const run = hooks.between;
      hooks.between = null;
      if (run) {
        await run(db);
      }
      return original.activeAccessOf(db, workspaceId, personId);
    },
  };
});

const ADMIN = {name: 'Morgan Admin', keyId: null};

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

describe('[79] adversarial: leaver hand-over', () => {
  let t: TestDb;
  let lee: string;
  let avery: string;
  let blake: string;
  let casey: string;
  let portal: string;
  let ledger: string;

  const app = async (name: string, ownerId: string, backupOwnerId: string | null = null) =>
    (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.saas, ownerId, backupOwnerId})).id;

  beforeEach(async () => {
    hooks.between = null;
    t = await createTestDb();
    lee = (await createPerson(t.db, t.workspaceId, {name: 'Lee Leaver', email: 'lee@example.test'})).id;
    avery = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    blake = (await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'})).id;
    casey = (await createPerson(t.db, t.workspaceId, {name: 'Casey Colleague', email: 'casey@example.test'})).id;
    portal = await app('Customer Portal', lee, avery);
    ledger = await app('Ledgerline', lee);
  }, 60_000);

  it('ADV79-1 AC4: the checklist counts what was handed over when the left-on date is the leaver\'s last day ahead (or "today" east of UTC)', async () => {
    // The UI defaults "Left on" to today in the Admin's own time zone: in Sydney at 10:00 that is tomorrow's UTC date.
    await updatePerson(t.db, t.workspaceId, lee, {status: PERSON_STATUS.left, leftOn: isoDay(1)});
    const before = await personFootprint(t.db, t.workspaceId, lee);
    expect(before.progress).toEqual({done: 0, total: 2});
    const after = await handOver(t.db, t.workspaceId, lee, {toPersonId: blake, items: [{kind: HAND_OVER_ITEM.owner, id: portal}]}, ADMIN);
    // AC4: progress like "5 of 9 done" — one of the two items is done.
    expect(after.progress).toEqual({done: 1, total: 2});
  }, 60_000);

  it('ADV79-2 AC4: once everything is handed over the checklist does not claim they "held nothing" (total stays the items handed over)', async () => {
    await updatePerson(t.db, t.workspaceId, lee, {status: PERSON_STATUS.left, leftOn: isoDay(1)});
    const after = await handOver(t.db, t.workspaceId, lee, {toPersonId: blake}, ADMIN);
    expect(after.progress).toEqual({done: 2, total: 2});
  }, 60_000);

  it('ADV79-3 A04: two Admins at once — a hand-over whose footprint is stale does not overwrite the owner the other Admin just chose', async () => {
    await updatePerson(t.db, t.workspaceId, lee, {status: PERSON_STATUS.left, leftOn: '2020-01-31'});
    // Admin A hands Ledgerline to Casey and commits after Admin B's request read Lee's footprint.
    hooks.between = async (tx) => {
      await tx.update(apps).set({ownerId: casey}).where(eq(apps.id, ledger));
    };
    const outcome = await handOver(t.db, t.workspaceId, lee, {toPersonId: blake, items: [{kind: HAND_OVER_ITEM.owner, id: ledger}]}, ADMIN).then(
      () => 'handed over',
      (error: Error) => error.message,
    );
    const [row] = await t.db.select({ownerId: apps.ownerId}).from(apps).where(eq(apps.id, ledger));
    const events = await t.db.select({from: auditEvents.fromValue, to: auditEvents.toValue, note: auditEvents.note}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.appOwnerChanged));
    // The code's own contract: an item no longer theirs is refused ("reload the checklist") and nothing is written.
    // Adapted: the simulated "other Admin" writes inside this hand-over's own transaction (PGlite has one session), so
    // the refusal rolls Casey back too; in production Admin A's commit is separate and stands. Blake never becomes owner.
    expect({outcome, ownerId: row.ownerId, events}).toEqual({outcome: expect.stringMatching(/no longer theirs/), ownerId: lee, events: []});
    expect(row.ownerId).not.toBe(blake);
  }, 60_000);

  it('ADV79-4 A04: an app archived by another Admin while the hand-over runs is a clear 400, not a crash', async () => {
    await updatePerson(t.db, t.workspaceId, lee, {status: PERSON_STATUS.left, leftOn: '2020-01-31'});
    hooks.between = async (tx) => {
      await tx.update(apps).set({archivedAt: new Date()}).where(eq(apps.id, ledger));
    };
    const error = await handOver(t.db, t.workspaceId, lee, {toPersonId: blake}, ADMIN).then(
      () => null,
      (thrown: Error) => thrown,
    );
    expect(error?.name).toBe('ValidationError');
  }, 60_000);

  it('ADV79-5 personal data: removing a leaver\'s personal data while they still have access to remove is refused, as it is while they own an app', async () => {
    await updatePerson(t.db, t.workspaceId, lee, {status: PERSON_STATUS.left, leftOn: '2020-01-31'});
    await handOver(t.db, t.workspaceId, lee, {toPersonId: blake}, ADMIN);
    await addAccess(t.db, t.workspaceId, portal, {personId: lee, note: 'Global admin in Cloudflare'}, ADMIN, ACCESS_SOURCE.manual);
    const outcome = await removePersonalData(t.db, t.workspaceId, lee, ADMIN).then(
      () => 'removed',
      (error: Error) => error.message,
    );
    const leavers = await listLeavers(t.db, t.workspaceId);
    // Otherwise IT is left with "Removed person still has access to 1 application" and no way to tell whose account it is.
    expect({outcome, leavers: leavers.map((leaver) => leaver.name)}).toEqual({outcome: expect.stringMatching(/access/), leavers: ['Lee Leaver']});
  }, 60_000);

  it('ADV79-6 A03: a CSV naming one new person twice with two spellings — the dry run names the person the commit actually creates', async () => {
    const file = 'app_name,person_email,person_name\nCustomer Portal,drew@example.test,Drew First\nLedgerline,drew@example.test,Drew Second\n';
    const plan = await planAccessImport(t.db, t.workspaceId, file);
    await t.db.transaction(async (tx) => {
      await commitAccessImport(tx, t.workspaceId, file, plan.planHash, ADMIN);
    });
    const [drew] = await t.db.select({name: people.name}).from(people).where(eq(people.email, 'drew@example.test'));
    expect({planned: plan.newPeople, created: drew.name}).toEqual({planned: [drew.name], created: drew.name});
  }, 60_000);
});
