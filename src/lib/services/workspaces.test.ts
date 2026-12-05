import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {AUDIT_ACTION, INVITATION_DAYS, MEMBER_ROLE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {auditEvents, users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {userActor} from './actor';
import {createFirstAdmin, listUsers} from './users';
import {acceptInvitation, createWorkspace, inviteMember, listInvitations, listMyInvitations, listMyWorkspaces, revokeInvitation} from './workspaces';

/**
 * [81] Invitations and workspace creation, in the service. [111] An invitation becomes a membership only when its
 * invitee joins it. Fictional names and example.test addresses only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const DAY_MS = 86_400_000;

describe('[81] workspace invitations', () => {
  let t: TestDb;
  let workspaceId: string;
  let admin: ReturnType<typeof userActor>;

  beforeEach(async () => {
    t = await createTestDb();
    // Invitations need Cognito sign-in, which verifies emails.
    vi.stubEnv('AUTH_PROVIDER', 'cognito');
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceId = first.workspaceId;
    admin = userActor('Morgan Admin', first.userId);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** An account as [82] makes it: its email verified by Cognito, unless `isVerified` is false (a password account). */
  async function newAccount(name: string, email: string, isVerified = true): Promise<string> {
    const id = newId();
    await t.db.insert(users).values({id, name, email, passwordHash: 'scrypt$not-used', emailVerifiedAt: isVerified ? new Date() : null});
    return id;
  }

  it('security [111]: an invitation is joined only by the account whose own email it is, once that email is verified, and only once', async () => {
    const invitationId = await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin);
    const eve = await newAccount('Eve Other', 'eve@example.test');
    // Eve uses Sam's invitation, and so does an unknown user id: the same 404, and neither joins.
    await expect(acceptInvitation(t.db, eve, invitationId)).rejects.toThrow('Invitation not found');
    await expect(acceptInvitation(t.db, newId(), invitationId)).rejects.toThrow('Invitation not found');
    expect(await listMyInvitations(t.db, eve)).toEqual([]);
    expect(await listMyWorkspaces(t.db, eve)).toEqual([]);
    // A password account with that email (made by any Admin) proves nothing: it is neither offered nor let in.
    const unverified = await newAccount('Sam Newcomer', 'sam@example.test', false);
    expect(await listMyInvitations(t.db, unverified)).toEqual([]);
    await expect(acceptInvitation(t.db, unverified, invitationId)).rejects.toThrow('Invitation not found');
    expect(await listInvitations(t.db, workspaceId)).toHaveLength(1);
    // Once Cognito verified it, Sam is offered it and joins it, as an audit event.
    await t.db.update(users).set({emailVerifiedAt: new Date()}).where(eq(users.id, unverified));
    expect(await listMyInvitations(t.db, unverified)).toEqual([{id: invitationId, workspaceName: expect.any(String), role: MEMBER_ROLE.member, invitedBy: 'Morgan Admin', inviterDomain: null}]);
    expect(await acceptInvitation(t.db, unverified, invitationId)).toMatchObject({id: workspaceId, role: MEMBER_ROLE.member});
    expect((await listUsers(t.db, workspaceId)).map((user) => user.name)).toEqual(['Morgan Admin', 'Sam Newcomer']);
    expect(await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.invitationAccepted))).toHaveLength(1);
    // Used: it is no longer offered, and joining with it again is the same 404.
    expect(await listMyInvitations(t.db, unverified)).toEqual([]);
    await expect(acceptInvitation(t.db, unverified, invitationId)).rejects.toThrow('Invitation not found');
  });

  it('a revoked invitation is never accepted, and revoking is an audit event that names no email', async () => {
    const invitationId = await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.admin}, admin);
    await revokeInvitation(t.db, workspaceId, invitationId, admin);
    await revokeInvitation(t.db, workspaceId, invitationId, admin);
    const sam = await newAccount('Sam Newcomer', 'sam@example.test');
    await expect(acceptInvitation(t.db, sam, invitationId)).rejects.toThrow('Invitation not found');
    expect(await listMyWorkspaces(t.db, sam)).toEqual([]);
    const events = await t.db.select().from(auditEvents).where(eq(auditEvents.workspaceId, workspaceId));
    expect(events.filter((event) => event.action === AUDIT_ACTION.invitationRevoked)).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain('sam@example.test');
    // Once revoked, the same email (now with an account) is invited again: still an invitation, never a membership at once.
    expect(typeof (await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin))).toBe('string');
    expect(await listMyWorkspaces(t.db, sam)).toEqual([]);
  });

  it(`an invitation expires after ${INVITATION_DAYS} days: it is never accepted, shows its expiry, and the email can be invited again`, async () => {
    const made = new Date('2026-12-01T09:00:00Z');
    const later = new Date(made.getTime() + INVITATION_DAYS * DAY_MS + 1);
    const first = await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin, made);
    const [listed] = await listInvitations(t.db, workspaceId);
    expect(listed.expiresAt).toEqual(new Date(made.getTime() + INVITATION_DAYS * DAY_MS));
    const sam = await newAccount('Sam Newcomer', 'sam@example.test');
    await expect(acceptInvitation(t.db, sam, first, later)).rejects.toThrow('Invitation not found');
    const second = await inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin, later);
    expect((await listInvitations(t.db, workspaceId)).map((row) => row.id)).toEqual([second]);
    expect(second).not.toBe(first);
  });

  it('an invitation from another workspace cannot be revoked here, and an accepted one cannot be revoked', async () => {
    const other = await createWorkspace(t.db, admin.userId as string, 'Northwind');
    const invitationId = await inviteMember(t.db, other.id, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin);
    await expect(revokeInvitation(t.db, workspaceId, invitationId, admin)).rejects.toThrow(/not found/);
    const sam = await newAccount('Sam Newcomer', 'sam@example.test');
    await acceptInvitation(t.db, sam, invitationId);
    await expect(revokeInvitation(t.db, other.id, invitationId, admin)).rejects.toThrow(/already accepted/);
  });

  it('with password sign-in, inviting is refused: nothing there checks the email', async () => {
    vi.stubEnv('AUTH_PROVIDER', 'local');
    await expect(inviteMember(t.db, workspaceId, {email: 'sam@example.test', role: MEMBER_ROLE.member}, admin)).rejects.toThrow(/Invitations need Cognito sign-in/);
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
