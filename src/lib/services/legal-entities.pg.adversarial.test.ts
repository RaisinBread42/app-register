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
import {assertEntityAccess, createLegalEntity, grantEntityRole, updateLegalEntity} from './legal-entities';
import {signIn} from './sessions';
import {addUser, removeUser} from './users';

/**
 * [93] Real Postgres, two connections: a CIMA write while someone is removed from the workspace. Every write locks the
 * membership row before the role row (LOCK ORDER in legal-entities.ts), as the removal does, so one waits for the other
 * and neither fails on a deadlock. Runs only with ADV41_PG_URL (CI sets it for *.pg.adversarial.test.ts). Fictional data only.
 */
const URL = process.env.ADV41_PG_URL;
const PASSWORD = 'a long enough password';
const NOW = new Date('2026-12-05T14:00:00Z');

describe.skipIf(!URL)('[93] real Postgres: CIMA writes while their people are removed from the workspace', () => {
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

  /** A new workspace with Morgan (Admin), Riley (member) and Harbour Trust; Riley is its compliance owner if `isRileyOwner`. */
  async function harbourTrust(isRileyOwner: boolean) {
    const workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV93 ${workspaceId}`, slug: `adv93-${workspaceId}`});
    // Emails are unique across workspaces, and this database outlives the test.
    const user = (name: string, mailbox: string, role: MemberRole) =>
      addUser(db, workspaceId, {name, email: `${mailbox}.${workspaceId}@example.test`, password: PASSWORD, role}, SYSTEM_ACTOR);
    const morganId = await user('Morgan Admin', 'morgan', MEMBER_ROLE.admin);
    const rileyId = await user('Riley Member', 'riley', MEMBER_ROLE.member);
    const actor = userActor('Morgan Admin', morganId);
    const input = {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: isRileyOwner ? rileyId : null};
    const entity = await createLegalEntity(db, workspaceId, input, actor, morganId, NOW);
    return {workspaceId, rileyId, actor, caller: {userId: morganId, isTenantAdmin: true}, entity, rileyEmail: `riley.${workspaceId}@example.test`};
  }

  /** Runs `lock` in an open transaction, which keeps what it locked until the returned release is called. */
  async function holdRows(lock: (holder: postgres.ReservedSql) => Promise<unknown>) {
    const holder = await admin.reserve();
    await holder`begin`;
    await lock(holder);
    return async () => {
      await holder`rollback`;
      holder.release();
    };
  }

  it('S02: someone removed from the workspace while a role is being given to them holds no role afterwards, even once they rejoin', async () => {
    const {workspaceId, rileyId, actor, caller, entity} = await harbourTrust(false);

    // An uncommitted role for Riley holds the grant at its insert, just after it has checked Riley's membership.
    const release = await holdRows(
      (holder) =>
        holder`insert into legal_entity_roles (id, workspace_id, entity_id, user_id, role, created_at) values (${newId()}, ${workspaceId}, ${entity.id}, ${rileyId}, ${ENTITY_ROLE.contributor}, now())`,
    );
    const granting = settle(grantEntityRole(connect(), workspaceId, entity.id, {userId: rileyId, role: ENTITY_ROLE.contributor}, actor, caller, NOW));
    let removing: Promise<unknown> = Promise.resolve();
    try {
      await waitForLockWaiters(1);
      // Riley is removed meanwhile, on another connection. The removal must wait for the grant, whose share lock holds
      // Riley's membership: without it the removal finishes first, and the grant's role lands after it.
      removing = settle(removeUser(connect(), workspaceId, rileyId, actor, NOW));
      await waitForLockWaiters(2);
    } finally {
      await release();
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

  it("S02: a compliance owner's change made while they are removed from the workspace waits, then is refused with a 404; neither request fails on a deadlock", async () => {
    const {workspaceId, rileyId, actor, entity, rileyEmail} = await harbourTrust(true);
    await signIn(db, {email: rileyEmail, password: PASSWORD});
    // Riley's session row, held, pauses the removal between deleting her membership and ending her roles.
    const release = await holdRows((holder) => holder`select id from user_sessions where user_id = ${rileyId} for update`);
    let removing: Promise<unknown> = Promise.resolve();
    let changing: Promise<unknown> = Promise.resolve();
    try {
      removing = settle(removeUser(connect(), workspaceId, rileyId, actor, NOW));
      await waitForLockWaiters(1);
      const riley = {userId: rileyId, isTenantAdmin: false};
      changing = settle(updateLegalEntity(connect(), workspaceId, entity.id, {governingBody: 'Board of directors'}, userActor('Riley Member', rileyId), riley, NOW));
      // The change waits on Riley's membership, the first lock, so it holds no role row the removal will need.
      await waitForLockWaiters(2);
    } finally {
      await release();
    }
    expect({removing: await removing, changing: await changing}).toEqual({removing: {ok: true}, changing: {ok: false, error: 'Legal entity not found'}});
    const [row] = await db.select().from(schema.legalEntities).where(eq(schema.legalEntities.id, entity.id));
    expect(row.governingBody).toBeNull();
  }, 30_000);
});
