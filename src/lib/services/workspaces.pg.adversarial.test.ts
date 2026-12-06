import {and, eq, gt, sql} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  AUDIT_ACTION,
  ENV,
  EXTERNAL_SIGN_IN_PASSWORD_HASH,
  INVITATION_RATE_LIMIT,
  MEMBER_ROLE,
  WORKSPACE_CREATE_RATE_LIMIT,
  WORKSPACE_CREATE_RATE_LIMIT_TOTAL,
} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {auditEvents, memberships, users, workspaceInvitations, workspaces} from '@/lib/db/schema';
import {userActor} from './actor';
import {acceptInvitation, createWorkspace, inviteMember, renameWorkspace} from './workspaces';

/**
 * [111] Sign-up and invitation limits on a real Postgres, where requests really run at the same time (PGlite runs one
 * transaction at a time, so it cannot show a race). Runs only with ADV111_PG_URL set to a throwaway database. The cap
 * on everyone's sign-ups is checked last: it fills the hour. Fictional people and example.test addresses only.
 */
const URL = process.env.ADV111_PG_URL;

describe.skipIf(!URL)('[111] workspace and invitation limits on real Postgres', () => {
  let client: postgres.Sql;
  let db: AppDatabase;

  beforeAll(async () => {
    client = postgres(URL!, {max: 20, onnotice: () => {}});
    db = drizzle(client, {schema}) as unknown as AppDatabase;
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    await client.end();
  });
  // Invitations need Cognito sign-in ([81]).
  beforeEach(() => vi.stubEnv(ENV.authProvider, 'cognito'));
  afterEach(() => vi.unstubAllEnvs());

  /** A person with a verified email; `isSelfMade`: their account came from a Cognito sign-up. */
  async function newPerson(label: string, isSelfMade = false): Promise<{id: string; email: string}> {
    const id = newId();
    const email = `${label}-${id.slice(0, 8)}@example.test`;
    const passwordHash = isSelfMade ? EXTERNAL_SIGN_IN_PASSWORD_HASH : 'scrypt$not-used';
    await db.insert(users).values({id, name: `Person ${label}`, email, passwordHash, emailVerifiedAt: new Date()});
    return {id, email};
  }

  /** What each call ended in: the error's name, or `made`. */
  const outcomes = async (calls: Promise<unknown>[]) =>
    (await Promise.allSettled(calls)).map((result) => (result.status === 'fulfilled' ? 'made' : (result.reason as Error).name));
  const tally = (names: string[]) => names.reduce<Record<string, number>>((counts, name) => ({...counts, [name]: (counts[name] ?? 0) + 1}), {});

  it(`one person starting many workspaces at once gets exactly ${WORKSPACE_CREATE_RATE_LIMIT} (their row is locked while each is made)`, async () => {
    const {id} = await newPerson('burst');

    const results = await outcomes(Array.from({length: WORKSPACE_CREATE_RATE_LIMIT + 5}, (_, index) => createWorkspace(db, id, `Burst ${index}`, null, new Date(), `203.0.113.${index + 1}`)));

    expect(tally(results)).toEqual({made: WORKSPACE_CREATE_RATE_LIMIT, RateLimitedError: 5});
  });

  it('a newcomer who joins and creates at the same moment records one user.signed_up', async () => {
    for (let round = 0; round < 10; round += 1) {
      const admin = await newPerson(`admin${round}`);
      const host = await createWorkspace(db, admin.id, `Host ${round}`, null, new Date(), `192.0.2.${round + 1}`);
      const invitee = await newPerson(`invitee${round}`, true);
      const invitationId = await inviteMember(db, host.id, {email: invitee.email, role: MEMBER_ROLE.member}, userActor('Admin', admin.id));

      const results = await outcomes([acceptInvitation(db, invitee.id, invitationId), createWorkspace(db, invitee.id, `Own ${round}`, null, new Date(), `192.0.2.${round + 101}`)]);

      expect(results).toEqual(['made', 'made']);
      const signUps = await db.select({id: auditEvents.id}).from(auditEvents).where(and(eq(auditEvents.action, AUDIT_ACTION.userSignedUp), eq(auditEvents.subjectId, invitee.id)));
      expect(signUps).toHaveLength(1);
    }
  });

  it(`one person sending many invitations at once gets exactly ${INVITATION_RATE_LIMIT} made`, async () => {
    const admin = await newPerson('inviter');
    const host = await createWorkspace(db, admin.id, 'Inviting Host', null, new Date(), '192.0.2.200');

    const results = await outcomes(
      Array.from({length: INVITATION_RATE_LIMIT + 5}, (_, index) => inviteMember(db, host.id, {email: `target${index}@example.test`, role: MEMBER_ROLE.member}, userActor('Admin', admin.id))),
    );

    expect(tally(results)).toEqual({made: INVITATION_RATE_LIMIT, RateLimitedError: 5});
    expect(await db.select({id: workspaceInvitations.id}).from(workspaceInvitations).where(eq(workspaceInvitations.workspaceId, host.id))).toHaveLength(INVITATION_RATE_LIMIT);
  });

  it('joining a workspace while its Admin renames it and invites others, and the joiner creates their own, never deadlocks', async () => {
    const admin = await newPerson('lock-admin');
    const host = await createWorkspace(db, admin.id, 'Lock Host', null, new Date(), '192.0.2.250');
    const rounds = 6;
    const failures: string[] = [];
    for (let round = 0; round < rounds; round += 1) {
      const invitees = await Promise.all([newPerson(`lock${round}a`, true), newPerson(`lock${round}b`, true)]);
      const ids: string[] = [];
      for (const invitee of invitees) {
        ids.push(await inviteMember(db, host.id, {email: invitee.email, role: MEMBER_ROLE.member}, userActor('Admin', admin.id)));
      }
      const results = await outcomes([
        acceptInvitation(db, invitees[0].id, ids[0]),
        renameWorkspace(db, host.id, `Lock Host ${round}`, userActor('Admin', admin.id)),
        acceptInvitation(db, invitees[1].id, ids[1]),
        inviteMember(db, host.id, {email: `extra-${round}@example.test`, role: MEMBER_ROLE.member}, userActor('Admin', admin.id)),
        createWorkspace(db, invitees[0].id, `Side ${round}`, null, new Date(), `192.0.2.${round + 20}`),
      ]);
      failures.push(...results.filter((result) => result !== 'made'));
    }
    const members = await db.select({id: memberships.id}).from(memberships).where(eq(memberships.workspaceId, host.id));
    const invitations = await db.select({id: workspaceInvitations.id}).from(workspaceInvitations).where(eq(workspaceInvitations.workspaceId, host.id));
    expect({failures, members: members.length, invitations: invitations.length}).toEqual({failures: [], members: 1 + 2 * rounds, invitations: 3 * rounds});
  });

  it(`sign-ups at the same moment never take everyone together past ${WORKSPACE_CREATE_RATE_LIMIT_TOTAL} in the hour (R1-4), and a customer already in a workspace still creates one`, async () => {
    const now = new Date();
    const hourAgo = new Date(now.getTime() - 3_600_000);
    const madeInHour = async () => (await db.select({made: sql<number>`count(*)::int`}).from(workspaces).where(gt(workspaces.createdAt, hourAgo)))[0].made;
    const already = await madeInHour();
    const fillers = Array.from({length: WORKSPACE_CREATE_RATE_LIMIT_TOTAL - 1 - already}, (_, index) => ({id: newId(), name: `Filler ${index}`, slug: `filler-${newId()}`, createdAt: now}));
    await db.insert(workspaces).values(fillers);
    const newcomers = await Promise.all(Array.from({length: 10}, (_, index) => newPerson(`racer${index}`, true)));

    const results = await outcomes(newcomers.map(({id}, index) => createWorkspace(db, id, `Racer ${index}`, null, new Date(), `198.51.100.${index + 1}`)));

    expect({made: await madeInHour(), results: tally(results)}).toEqual({made: WORKSPACE_CREATE_RATE_LIMIT_TOTAL, results: {made: 1, RateLimitedError: 9}});
    const customer = await newPerson('customer');
    await db.insert(memberships).values({id: newId(), workspaceId: fillers[0].id, userId: customer.id, role: MEMBER_ROLE.admin});
    await expect(createWorkspace(db, customer.id, 'Customer Two', null, new Date(), '198.51.100.200')).resolves.toMatchObject({name: 'Customer Two'});
  });
});
