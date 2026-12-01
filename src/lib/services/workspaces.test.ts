import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {AUDIT_ACTION, MEMBER_ROLE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {auditEvents, users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {userActor} from './actor';
import {createFirstAdmin, listUsers} from './users';
import {acceptPendingInvitations, createWorkspace, inviteMember, listInvitations, listMyWorkspaces, revokeInvitation} from './workspaces';

/** [81] Invitations and workspace creation, in the service. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('[81] workspace invitations', () => {
  let t: TestDb;
  let workspaceId: string;
  let admin: ReturnType<typeof userActor>;

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceId = first.workspaceId;
    admin = userActor('Morgan Admin', first.userId);
  });

  async function newAccount(name: string, email: string): Promise<string> {
    const id = newId();
    await t.db.insert(users).values({id, name, email, passwordHash: 'scrypt$not-used'});
    return id;
  }

  it('an invitation is accepted only by the account whose email it is', async () => {
    await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin);
    const eve = await newAccount('Eve Other', 'eve@example.test');
    // Eve claims Sam's email, and an unknown user id claims it too: neither joins.
    expect(await acceptPendingInvitations(t.db, eve, 'sam@example.test')).toEqual([]);
    expect(await acceptPendingInvitations(t.db, newId(), 'sam@example.test')).toEqual([]);
    expect(await listMyWorkspaces(t.db, eve)).toEqual([]);
    expect(await listInvitations(t.db, workspaceId)).toHaveLength(1);
    const sam = await newAccount('Sam Newcomer', 'sam@example.test');
    expect(await acceptPendingInvitations(t.db, sam, ' SAM@example.test ')).toEqual([workspaceId]);
    expect((await listUsers(t.db, workspaceId)).map((user) => user.name)).toEqual(['Morgan Admin', 'Sam Newcomer']);
    // Accepting again changes nothing.
    expect(await acceptPendingInvitations(t.db, sam, 'sam@example.test')).toEqual([]);
  });

  it('a revoked invitation is never accepted, and revoking is an audit event that names no email', async () => {
    const {invitationId} = await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.admin}, admin);
    await revokeInvitation(t.db, workspaceId, invitationId as string, admin);
    await revokeInvitation(t.db, workspaceId, invitationId as string, admin);
    const sam = await newAccount('Sam Newcomer', 'sam@example.test');
    expect(await acceptPendingInvitations(t.db, sam, 'sam@example.test')).toEqual([]);
    expect(await listMyWorkspaces(t.db, sam)).toEqual([]);
    const events = await t.db.select().from(auditEvents).where(eq(auditEvents.workspaceId, workspaceId));
    expect(events.filter((event) => event.action === AUDIT_ACTION.invitationRevoked)).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain('sam@example.test');
    // Once revoked, the same email can be invited again.
    expect((await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin)).userId).toBe(sam);
  });

  it('an invitation from another workspace cannot be revoked here, and an accepted one cannot be revoked', async () => {
    const other = await createWorkspace(t.db, admin.userId as string, 'Northwind');
    const {invitationId} = await inviteMember(t.db, other.id, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin);
    await expect(revokeInvitation(t.db, workspaceId, invitationId as string, admin)).rejects.toThrow(/not found/);
    const sam = await newAccount('Sam Newcomer', 'sam@example.test');
    await acceptPendingInvitations(t.db, sam, 'sam@example.test');
    await expect(revokeInvitation(t.db, other.id, invitationId as string, admin)).rejects.toThrow(/already accepted/);
  });

  it('a workspace name is required and at most 80 characters; a name with no letters still gets a unique slug', async () => {
    await expect(createWorkspace(t.db, admin.userId as string, '')).rejects.toThrow(/name/i);
    await expect(createWorkspace(t.db, admin.userId as string, 'x'.repeat(81))).rejects.toThrow(/name/i);
    const first = await createWorkspace(t.db, admin.userId as string, '日本');
    const second = await createWorkspace(t.db, admin.userId as string, '日本');
    const slugs = (await t.db.select({slug: workspaces.slug}).from(workspaces)).map((row) => row.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(first.id).not.toBe(second.id);
  });
});
