import {and, eq, isNull} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {ENTITY_ACTION, ENTITY_ROLE, LICENCE_TYPE, MEMBER_ROLE, type MemberRole} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {SYSTEM_ACTOR, userActor} from './actor';
import {assertEntityAccess, createLegalEntity, grantEntityRole} from './legal-entities';
import {addUser, removeUser} from './users';

/**
 * [93] Real Postgres: a role given while its holder is being removed from the workspace. The grant share-locks the
 * holder's membership (assertMember), so the removal's delete waits for the grant, then ends the role it gave.
 * Runs only with ADV41_PG_URL (CI sets it for *.pg.adversarial.test.ts). Fictional data only.
 */
const URL = process.env.ADV41_PG_URL;
const PASSWORD = 'a long enough password';
const NOW = new Date('2026-12-05T14:00:00Z');

describe.skipIf(!URL)('[93] real Postgres: giving a role while its holder is removed', () => {
  const clients: postgres.Sql[] = [];
  const connect = () => {
    const client = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(client);
    return drizzle(client, {schema}) as unknown as AppDatabase;
  };
  let admin: postgres.Sql;
  let db: AppDatabase;

  beforeAll(async () => {
    admin = postgres(URL!, {max: 2, onnotice: () => {}});
    db = connect();
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    await Promise.all([admin, ...clients].map((client) => client.end()));
  });

  async function waitForLockWaiters(count: number) {
    for (let i = 0; i < 400; i++) {
      const [row] = await admin`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row.n >= count) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`never saw ${count} lock waiters`);
  }

  const settle = <T,>(promise: Promise<T>) =>
    promise.then(
      () => ({ok: true as const}),
      (error: Error) => ({ok: false as const, error: error.message}),
    );

  it('S02: someone removed from the workspace while a role is being given to them holds no role afterwards, even once they rejoin', async () => {
    const workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV93 ${workspaceId}`, slug: `adv93-${workspaceId}`});
    // Emails are unique across workspaces, and this database outlives the test.
    const user = (name: string, mailbox: string, role: MemberRole) =>
      addUser(db, workspaceId, {name, email: `${mailbox}.${workspaceId}@example.test`, password: PASSWORD, role}, SYSTEM_ACTOR);
    const morganId = await user('Morgan Admin', 'morgan', MEMBER_ROLE.admin);
    const rileyId = await user('Riley Member', 'riley', MEMBER_ROLE.member);
    const actor = userActor('Morgan Admin', morganId);
    const caller = {userId: morganId, isTenantAdmin: true};
    const entity = await createLegalEntity(db, workspaceId, {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}, actor, morganId, NOW);

    // An uncommitted role for Riley holds the grant at its insert, just after it has checked Riley's membership.
    const holder = await admin.reserve();
    await holder`begin`;
    await holder`insert into legal_entity_roles (id, workspace_id, entity_id, user_id, role, created_at) values (${newId()}, ${workspaceId}, ${entity.id}, ${rileyId}, ${ENTITY_ROLE.contributor}, now())`;
    const granting = settle(grantEntityRole(connect(), workspaceId, entity.id, {userId: rileyId, role: ENTITY_ROLE.contributor}, actor, caller, NOW));
    let removing: Promise<unknown> = Promise.resolve();
    try {
      await waitForLockWaiters(1);
      // Riley is removed meanwhile, on another connection. The removal must wait for the grant, whose share lock holds
      // Riley's membership: without it the removal finishes first, and the grant's role lands after it.
      removing = settle(removeUser(connect(), workspaceId, rileyId, actor, NOW));
      await waitForLockWaiters(2);
    } finally {
      await holder`rollback`;
      holder.release();
    }
    expect([await granting, await removing]).toEqual([{ok: true}, {ok: true}]);

    // Riley is invited back, as an accepted invitation would.
    await db.insert(schema.memberships).values({id: newId(), workspaceId, userId: rileyId, role: MEMBER_ROLE.member});
    const active = await db
      .select()
      .from(schema.legalEntityRoles)
      .where(and(eq(schema.legalEntityRoles.userId, rileyId), isNull(schema.legalEntityRoles.removedAt)));
    const sees = await settle(assertEntityAccess(db, workspaceId, entity.id, {userId: rileyId, isTenantAdmin: false}, ENTITY_ACTION.read));
    expect({activeRoles: active.length, rejoinedMemberSeesEntity: sees.ok}).toEqual({activeRoles: 0, rejoinedMemberSeesEntity: false});
  }, 30_000);
});
