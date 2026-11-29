import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, DELIVERY_STATUS} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import type {EmailMessage, EmailPort} from '@/lib/email';
import {createApp} from './apps';
import {sendWeeklyDigests, updateDigestSettings} from './digest';
import {createPerson} from './people';

/**
 * ADV40 against real Postgres (PGlite runs one transaction at a time): two digest runs at the same moment on two
 * connections. Runs only with ADV40_PG_URL set to a throwaway database. Fictional data only.
 */
const URL = process.env.ADV40_PG_URL;
const RUN = new Date('2026-11-30T08:00:00Z');
const FROM = 'register@example.test';

describe.skipIf(!URL)('ADV40 real Postgres: two weekly digest runs at once', () => {
  const clients: postgres.Sql[] = [];
  const connect = () => {
    const client = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(client);
    return drizzle(client, {schema}) as unknown as AppDatabase;
  };
  let db: AppDatabase;
  let workspaceId: string;
  let personIds: string[];

  beforeAll(async () => {
    db = connect();
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.end()));
  });
  beforeEach(async () => {
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV40 ${workspaceId}`, slug: `adv40-${workspaceId}`});
    personIds = [];
    for (let i = 0; i < 6; i++) {
      const person = await createPerson(db, workspaceId, {name: `Person ${i}`, email: `person${i}.${workspaceId.slice(0, 8)}@example.test`});
      await createApp(db, workspaceId, {name: `App ${i}`, kind: APP_KIND.saas, ownerId: person.id, noticeDeadline: '2026-12-10'}, '2026-11-01');
      personIds.push(person.id);
    }
    await updateDigestSettings(db, workspaceId, {isSendingEnabled: true, recipientIds: personIds});
  });

  const slowSink = (into: EmailMessage[], failFirst = false): EmailPort => ({
    async send(message) {
      await new Promise((resolve) => setTimeout(resolve, 30));
      if (failFirst) {
        throw Object.assign(new Error('down'), {name: 'ProviderError'});
      }
      into.push(message);
    },
  });

  it('ADV40-PG1: two runs at once send each person the week once', async () => {
    const sent: EmailMessage[] = [];
    const [a, b] = await Promise.all([
      sendWeeklyDigests(connect(), workspaceId, {email: slowSink(sent), from: FROM, now: RUN}),
      sendWeeklyDigests(connect(), workspaceId, {email: slowSink(sent), from: FROM, now: RUN}),
    ]);
    expect(a.sent + b.sent).toBe(6);
    expect(sent.map((m) => m.to[0]).sort()).toEqual([...new Set(sent.map((m) => m.to[0]))].sort());
    expect(sent).toHaveLength(6);
    const rows = await db.select({status: schema.digestDeliveries.status}).from(schema.digestDeliveries).where(eq(schema.digestDeliveries.workspaceId, workspaceId));
    expect(rows.map((row) => row.status)).toEqual(Array(6).fill(DELIVERY_STATUS.sent));
  }, 60_000);

  it('ADV40-PG2: two retry runs at once after every send failed retry each person once', async () => {
    await sendWeeklyDigests(connect(), workspaceId, {email: slowSink([], true), from: FROM, now: RUN});
    const sent: EmailMessage[] = [];
    const later = new Date(RUN.getTime() + 2 * 3_600_000);
    await Promise.all([
      sendWeeklyDigests(connect(), workspaceId, {email: slowSink(sent), from: FROM, now: later}),
      sendWeeklyDigests(connect(), workspaceId, {email: slowSink(sent), from: FROM, now: later}),
      sendWeeklyDigests(connect(), workspaceId, {email: slowSink(sent), from: FROM, now: later}),
    ]);
    expect(sent).toHaveLength(6);
    const rows = await db.select({status: schema.digestDeliveries.status, attempts: schema.digestDeliveries.attempts}).from(schema.digestDeliveries).where(eq(schema.digestDeliveries.workspaceId, workspaceId));
    expect(rows.every((row) => row.status === DELIVERY_STATUS.sent && row.attempts === 2)).toBe(true);
  }, 60_000);
});
