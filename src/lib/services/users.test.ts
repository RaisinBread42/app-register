import {beforeEach, describe, expect, it} from 'vitest';
import {AUDIT_ACTION, AUDIT_SUBJECT, MEMBER_ROLE} from '@/lib/constants';
import {eq} from 'drizzle-orm';
import {auditEvents, users, workspaces} from '@/lib/db/schema';
import {newId} from '@/lib/db/ids';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {userActor} from './actor';
import {verifyPassword} from './passwords';
import {addUser, changeRole, createFirstAdmin, isSetupNeeded, listUsers, removeUser} from './users';

/** [37] Users and roles: the first Admin from first-run setup, then Admins manage who has access and as what. */

const SETUP = 'the-old-shared-ui-password';
const ADMIN = {name: 'Morgan Admin', email: 'morgan.admin@example.test', password: 'correct horse battery'};

describe('users and roles', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
  });

  it('first-run setup needs the old shared password, creates the first Admin once, and is refused after', async () => {
    expect(await isSetupNeeded(t.db)).toBe(true);
    await expect(createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, undefined)).rejects.toThrow(/setup is locked/);
    await expect(createFirstAdmin(t.db, {setupPassword: 'guess', ...ADMIN}, SETUP)).rejects.toThrow(/setup password is wrong/);
    const {workspaceId} = await createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, SETUP);
    expect(await isSetupNeeded(t.db)).toBe(false);
    expect(await listUsers(t.db, workspaceId)).toEqual([expect.objectContaining({name: ADMIN.name, role: MEMBER_ROLE.admin})]);
    await expect(createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN, email: 'second@example.test'}, SETUP)).rejects.toThrow(/already done/);
  });

  it('AC2: an Admin adds Members and Admins, changes roles, and removes access; each is an audit event naming the Admin', async () => {
    const {workspaceId, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, SETUP);
    const actor = userActor(ADMIN.name, adminId);
    const rileyId = await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: 'riley starting pw', role: MEMBER_ROLE.member}, actor);
    await changeRole(t.db, workspaceId, rileyId, {role: MEMBER_ROLE.admin}, actor);
    await removeUser(t.db, workspaceId, rileyId, actor);
    expect((await listUsers(t.db, workspaceId)).map((user) => user.name)).toEqual([ADMIN.name]);
    const events = await t.db.select().from(auditEvents);
    const userEvents = events.filter((event) => event.subjectKind === AUDIT_SUBJECT.user && event.subjectId === rileyId);
    expect(userEvents.map((event) => [event.action, event.fromValue, event.toValue, event.actor, event.actorUserId])).toEqual([
      [AUDIT_ACTION.userAdded, null, MEMBER_ROLE.member, ADMIN.name, adminId],
      [AUDIT_ACTION.userRoleChanged, MEMBER_ROLE.member, MEMBER_ROLE.admin, ADMIN.name, adminId],
      [AUDIT_ACTION.userRemoved, MEMBER_ROLE.admin, null, ADMIN.name, adminId],
    ]);
  });

  it('a workspace always keeps one Admin: the last one can be neither demoted nor removed', async () => {
    const {workspaceId, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, SETUP);
    const actor = userActor(ADMIN.name, adminId);
    await expect(changeRole(t.db, workspaceId, adminId, {role: MEMBER_ROLE.member}, actor)).rejects.toThrow(/at least one Admin/);
    await expect(removeUser(t.db, workspaceId, adminId, actor)).rejects.toThrow(/at least one Admin/);
  });

  it('an email that already has an account is refused without naming anyone, even one removed from everywhere, whose name and password stay; the same person twice, a bad role or a short password is a 400', async () => {
    const {workspaceId, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, SETUP);
    const actor = userActor(ADMIN.name, adminId);
    await expect(addUser(t.db, workspaceId, {name: 'Morgan Again', email: 'MORGAN.ADMIN@example.test', password: 'whatever password', role: MEMBER_ROLE.member}, actor)).rejects.toThrow(/already has access/);
    await expect(addUser(t.db, workspaceId, {name: 'Sam', email: 'sam@example.test', password: 'whatever password', role: 'owner'}, actor)).rejects.toThrow(/Role must be one of/);
    await expect(addUser(t.db, workspaceId, {name: 'Sam', email: 'sam@example.test', password: 'short', role: MEMBER_ROLE.member}, actor)).rejects.toThrow(/password needs/);

    const otherWorkspace = newId();
    await t.db.insert(workspaces).values({id: otherWorkspace, name: 'Elsewhere Ltd', slug: 'elsewhere'});
    const elsewhere = await addUser(t.db, otherWorkspace, {name: 'Quinn Elsewhere', email: 'quinn@example.test', password: 'quinn own password', role: MEMBER_ROLE.member}, actor);
    const refused = addUser(t.db, workspaceId, {name: 'Q', email: 'quinn@example.test', password: 'a password I chose', role: MEMBER_ROLE.admin}, actor);
    await expect(refused).rejects.toThrow(/account elsewhere/);
    await expect(refused).rejects.not.toThrow(/Quinn/);
    expect((await listUsers(t.db, workspaceId)).map((user) => user.name)).toEqual([ADMIN.name]);

    // [81] Removed from everywhere, the account still is someone's: it is refused too, and its name and password stay.
    await removeUser(t.db, otherWorkspace, elsewhere, actor);
    await expect(addUser(t.db, workspaceId, {name: 'Quinn Back', email: 'quinn@example.test', password: 'a password I chose', role: MEMBER_ROLE.member}, actor)).rejects.toThrow(
      /account elsewhere/,
    );
    const [quinn] = await t.db.select().from(users).where(eq(users.id, elsewhere));
    expect(quinn.name).toBe('Quinn Elsewhere');
    expect(await verifyPassword('quinn own password', quinn.passwordHash)).toBe(true);
  });
});
