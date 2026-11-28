import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {addDaysIso} from '@/lib/notice-alerts';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {createSinkEmail} from '@/lib/email';
import {createApp} from './apps';
import {dryRunNoticeAlerts, getNotificationSettings, sendDueNoticeAlerts, updateNotificationSettings} from './notice-alert-send';
import {createPerson} from './people';

/**
 * ADV35 against real Postgres (PGlite runs one transaction at a time, so it cannot show these).
 * Runs only with ADV35_PG_URL set to a throwaway database. A third connection holds the
 * workspace row (FOR NO KEY UPDATE, so foreign-key checks still pass) so the two requests
 * queue on it in the order they reach it, the same way every time.
 */
const URL = process.env.ADV35_PG_URL;
const TODAY = '2026-06-01';
const NOW = new Date(`${TODAY}T09:00:00Z`);

describe.skipIf(!URL)('ADV35 real Postgres concurrency', () => {
  const clients: postgres.Sql[] = [];
  const connect = () => {
    const client = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(client);
    return drizzle(client, {schema}) as unknown as AppDatabase;
  };
  let admin: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;
  let people: {ada: string; ben: string; cleo: string};

  beforeAll(async () => {
    admin = postgres(URL!, {max: 2, onnotice: () => {}});
    db = connect();
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    await Promise.all([admin, ...clients].map((client) => client.end()));
  });
  beforeEach(async () => {
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV35 ${workspaceId}`, slug: `adv35-${workspaceId}`});
    people = {
      ada: (await createPerson(db, workspaceId, {name: 'Ada Owner', email: `ada.${workspaceId}@example.test`})).id,
      ben: (await createPerson(db, workspaceId, {name: 'Ben Backup', email: `ben.${workspaceId}@example.test`})).id,
      cleo: (await createPerson(db, workspaceId, {name: 'Cleo Lead', email: `cleo.${workspaceId}@example.test`})).id,
    };
  });

  async function waitForLockWaiters(count: number) {
    for (let i = 0; i < 200; i++) {
      const [row] = await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n >= count) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`never saw ${count} lock waiters`);
  }
  async function holdWorkspaceRow() {
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`select id from workspaces where id = ${workspaceId} for no key update`;
    return async () => {
      await holder`commit`;
      holder.release();
    };
  }
  const appDue = () =>
    createApp(db, workspaceId, {name: 'Northwind Books', kind: 'saas', ownerId: people.ada, backupOwnerId: people.ben, renewalDate: addDaysIso(TODAY, 135), noticeDeadline: addDaysIso(TODAY, 90)}, addDaysIso(TODAY, -100));

  it('ADV35-20 AC4: a recipient change and "turn sending on" sent at the same time never leave sending on for recipients no dry run showed', async () => {
    await dryRunNoticeAlerts(db, workspaceId, NOW);
    const release = await holdWorkspaceRow();
    const change = updateNotificationSettings(connect(), workspaceId, {extraRecipientIds: [people.cleo]});
    await waitForLockWaiters(1);
    const turnOn = updateNotificationSettings(connect(), workspaceId, {isSendingEnabled: true});
    await waitForLockWaiters(2);
    await release();
    await Promise.allSettled([change, turnOn]);
    const after = await getNotificationSettings(db, workspaceId);
    expect(after.isSendingEnabled && after.extraRecipientIds.includes(people.cleo), 'sending on for Cleo, whom no dry run listed').toBe(false);
  });

  it('ADV35-21 AC4: a dry run that read the recipients before a change committed does not count as the dry run for the new list', async () => {
    await appDue();
    const release = await holdWorkspaceRow();
    const change = updateNotificationSettings(connect(), workspaceId, {toOwner: false, toBackup: false, extraRecipientIds: [people.cleo]});
    await waitForLockWaiters(1);
    const dryRun = dryRunNoticeAlerts(connect(), workspaceId, NOW);
    await waitForLockWaiters(2);
    await release();
    await Promise.all([dryRun, change]);
    const turnedOn = await updateNotificationSettings(db, workspaceId, {isSendingEnabled: true}).then(
      (settings) => settings.isSendingEnabled,
      () => false,
    );
    const sink = createSinkEmail();
    await sendDueNoticeAlerts(db, workspaceId, {email: sink, from: 'alerts@example.com', now: NOW});
    expect(turnedOn, 'sending needs a dry run that listed Cleo').toBe(false);
  });

  it('ADV35-22 (expected to hold) AC1: four truly concurrent runs on four connections send each recipient one email', async () => {
    await appDue();
    await updateNotificationSettings(db, workspaceId, {extraRecipientIds: [people.cleo]});
    await dryRunNoticeAlerts(db, workspaceId, NOW);
    await updateNotificationSettings(db, workspaceId, {isSendingEnabled: true});
    const sink = createSinkEmail();
    await Promise.all([1, 2, 3, 4].map(() => sendDueNoticeAlerts(connect(), workspaceId, {email: sink, from: 'alerts@example.com', now: NOW})));
    expect(sink.messages).toHaveLength(3);
    expect(new Set(sink.messages.map((message) => message.to[0])).size).toBe(3);
  });
});
