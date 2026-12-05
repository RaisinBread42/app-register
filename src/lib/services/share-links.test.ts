import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, AUDIT_ACTION, AUDIT_SUBJECT, MEMBER_ROLE, MS_PER_DAY, SHARE_LINK_MAX_DAYS} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {appDependencies, auditEvents, memberships, shareLinks, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {SYSTEM_ACTOR, userActor} from './actor';
import {createApp} from './apps';
import {addDependency} from './dependencies';
import {replaceAdvisories} from './dependency-advisories';
import {syncAppNotices} from './notices';
import {createPerson} from './people';
import {createShareLink, findSharedWorkspace, listShareLinks, revokeShareLink, sharedSummary} from './share-links';
import {addUser, changeRole} from './users';

/** [90] Read-only share links: made, listed, revoked and opened. Fictional names and example.test addresses only. */

const NOW = new Date('2026-12-05T09:40:00Z');
const PASSWORD = 'a long enough password';
const flaw = {id: 'GHSA-aaaa-bbbb-cccc', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Prototype pollution'};

describe('[90] share links', () => {
  let t: TestDb;
  let avery: {id: string; actor: ReturnType<typeof userActor>};

  beforeEach(async () => {
    t = await createTestDb();
    await t.db.update(workspaces).set({name: 'Northwind Logistics'}).where(eq(workspaces.id, t.workspaceId));
    const userId = await addUser(t.db, t.workspaceId, {name: 'Avery Quinn', email: 'avery@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    avery = {id: userId, actor: userActor('Avery Quinn', userId)};
  });

  const share = (input: {expiresInDays?: unknown} = {}, now = NOW) => createShareLink(t.db, t.workspaceId, avery.id, input, avery.actor, now);

  /** Harbour Bookings, owned by Priya Natarajan, with a critical advisory on one checked dependency. */
  async function harbourWithAdvisory() {
    const ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    const appId = (await createApp(t.db, t.workspaceId, {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId, noticeDeadline: '2026-12-14'})).id;
    const dependency = await addDependency(t.db, t.workspaceId, appId, {name: 'xlsx', currentVersion: '0.18.5'});
    await t.db.update(appDependencies).set({checkedAt: NOW, latestVersion: '0.18.5', checkError: null}).where(eq(appDependencies.id, dependency.id));
    await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, [flaw]);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW);
  }

  it('AC1: an Admin makes a link that expires in 14 days by default (90 at most) and can revoke it; both are audited', async () => {
    const {link, token} = await share();
    expect(link.expiresAt.getTime() - NOW.getTime()).toBe(14 * MS_PER_DAY);
    expect((await share({expiresInDays: SHARE_LINK_MAX_DAYS})).link.expiresAt.getTime() - NOW.getTime()).toBe(SHARE_LINK_MAX_DAYS * MS_PER_DAY);
    await expect(share({expiresInDays: SHARE_LINK_MAX_DAYS + 1})).rejects.toThrow(/1 to 90/);
    await expect(share({expiresInDays: 0})).rejects.toThrow(/1 to 90/);
    await revokeShareLink(t.db, t.workspaceId, link.id, avery.actor, NOW);
    expect(await findSharedWorkspace(t.db, token, NOW)).toBeNull();
    const events = await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, link.id));
    expect(events.map((event) => [event.action, event.subjectKind, event.actor, event.toValue])).toEqual([
      [AUDIT_ACTION.shareLinkCreated, AUDIT_SUBJECT.shareLink, 'Avery Quinn', '2026-12-19'],
      [AUDIT_ACTION.shareLinkRevoked, AUDIT_SUBJECT.shareLink, 'Avery Quinn', null],
    ]);
  });

  it('AC3: the token is 256 random bits, stored only as its SHA-256 hash', async () => {
    const {link, token} = await share();
    const [row] = await t.db.select().from(shareLinks).where(eq(shareLinks.id, link.id));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(row.tokenHash).toBe(sha256Hex(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect((await share()).token).not.toBe(token);
  });

  it('AC3: an expired, revoked or unknown token, or one whose maker left the workspace, opens nothing', async () => {
    const {token} = await share({expiresInDays: 1});
    expect((await findSharedWorkspace(t.db, token, NOW))?.workspaceName).toBe('Northwind Logistics');
    expect(await findSharedWorkspace(t.db, token, new Date(NOW.getTime() + MS_PER_DAY))).toBeNull();
    expect(await findSharedWorkspace(t.db, 'A'.repeat(43), NOW)).toBeNull();
    expect(await findSharedWorkspace(t.db, `${token}x`, NOW)).toBeNull();
    const second = await share();
    await t.db.delete(memberships).where(eq(memberships.userId, avery.id));
    expect(await findSharedWorkspace(t.db, second.token, NOW)).toBeNull();
  });

  it('AC4: Settings lists only the working links, each with its maker and expiry', async () => {
    const kept = await share({expiresInDays: 30});
    const revoked = await share();
    await revokeShareLink(t.db, t.workspaceId, revoked.link.id, avery.actor, NOW);
    await share({expiresInDays: 1}, new Date(NOW.getTime() - 2 * MS_PER_DAY));
    expect(await listShareLinks(t.db, t.workspaceId, NOW)).toEqual([
      {id: kept.link.id, createdBy: 'Avery Quinn', createdAt: NOW, expiresAt: new Date('2027-01-04T09:40:00Z'), revokedAt: null},
    ]);
  });

  it('AC2: the summary names the sharer, shows owners as initials and holds no email or other full name', async () => {
    await harbourWithAdvisory();
    const {token} = await share();
    const summary = await sharedSummary(t.db, token, NOW);
    expect(summary).toMatchObject({workspaceName: 'Northwind Logistics', sharedBy: 'Avery Quinn', expiresAt: '2026-12-19T09:40:00.000Z', appCount: 1});
    expect(summary?.attention.items).toEqual([expect.objectContaining({appName: 'Harbour Bookings', ownerInitials: 'PN', pill: {label: 'Critical', variant: expect.any(String)}})]);
    expect(summary?.dates).toEqual([expect.objectContaining({date: '14 Dec', appName: 'Harbour Bookings', what: 'notice deadline'})]);
    expect(summary?.portfolio).toEqual({total: 1, healthy: 0, attention: 1, notMonitored: 0});
    const json = JSON.stringify(summary);
    expect(json).not.toMatch(/@/);
    expect(json).not.toContain('Priya');
    expect(json).not.toContain('Natarajan');
  });

  it('security: a link opens only its own workspace, and revoking another workspace’s link is not found', async () => {
    const fabrikam = newId();
    await t.db.insert(workspaces).values({id: fabrikam, name: 'Fabrikam', slug: 'fabrikam'});
    const {link, token} = await share();
    await expect(revokeShareLink(t.db, fabrikam, link.id, SYSTEM_ACTOR, NOW)).rejects.toThrow(/not found/);
    expect(await listShareLinks(t.db, fabrikam, NOW)).toEqual([]);
    expect((await findSharedWorkspace(t.db, token, NOW))?.workspaceId).toBe(t.workspaceId);
  });

  it('decision: an Admin made a Member has their links revoked at once, audited, in the same change', async () => {
    const other = await addUser(t.db, t.workspaceId, {name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const {link, token} = await share();
    await changeRole(t.db, t.workspaceId, avery.id, {role: MEMBER_ROLE.member}, userActor('Morgan Admin', other));
    await changeRole(t.db, t.workspaceId, avery.id, {role: MEMBER_ROLE.admin}, userActor('Morgan Admin', other));
    expect(await findSharedWorkspace(t.db, token)).toBeNull();
    const [row] = await t.db.select().from(shareLinks).where(eq(shareLinks.id, link.id));
    expect(row.revokedAt).not.toBeNull();
    expect((await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, link.id))).map((event) => [event.action, event.actor])).toEqual([
      [AUDIT_ACTION.shareLinkCreated, 'Avery Quinn'],
      [AUDIT_ACTION.shareLinkRevoked, 'Morgan Admin'],
    ]);
  });

  it('edge: revoking a link twice records one event and keeps the first revoke time', async () => {
    const {link} = await share();
    await revokeShareLink(t.db, t.workspaceId, link.id, avery.actor, NOW);
    await revokeShareLink(t.db, t.workspaceId, link.id, avery.actor, new Date(NOW.getTime() + MS_PER_DAY));
    const [row] = await t.db.select().from(shareLinks).where(eq(shareLinks.id, link.id));
    expect(row.revokedAt).toEqual(NOW);
    expect(await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.shareLinkRevoked))).toHaveLength(1);
  });

  it('edge: an empty workspace shares a calm summary with nothing needing attention', async () => {
    const {token} = await share();
    const summary = await sharedSummary(t.db, token, NOW);
    expect(summary?.attention).toEqual({items: [], kinds: '', isLoud: false});
    expect(summary?.dates).toEqual([]);
    expect(summary?.appCount).toBe(0);
  });
});
