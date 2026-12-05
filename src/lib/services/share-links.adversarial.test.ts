import {eq, sql} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, MEMBER_ROLE, NOTICE_CATEGORY, NOTICE_SEVERITY, SHARE_LINK_MAX_DAYS} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {memberships, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR, userActor} from './actor';
import {createApp} from './apps';
import {enterNotice} from './entered-notices';
import {createPerson} from './people';
import {createShareLink, findSharedWorkspace, listShareLinks, sharedSummary} from './share-links';
import {addUser, removeUser} from './users';

/** [90] Adversarial review: share links at the service level (PGlite). Fictional names and example.test addresses only. */

const NOW = new Date('2026-12-05T09:40:00Z');
const PASSWORD = 'a long enough password';

describe('[90] adversarial: share links', () => {
  let t: TestDb;
  let avery: {id: string; actor: ReturnType<typeof userActor>};

  beforeEach(async () => {
    t = await createTestDb();
    await t.db.update(workspaces).set({name: 'Northwind Logistics'}).where(eq(workspaces.id, t.workspaceId));
    const userId = await addUser(t.db, t.workspaceId, {name: 'Avery Quinn', email: 'avery@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    avery = {id: userId, actor: userActor('Avery Quinn', userId)};
    // A second Admin, so Avery can be removed.
    await addUser(t.db, t.workspaceId, {name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
  });

  const share = (input: {expiresInDays?: unknown} = {}, now = NOW) => createShareLink(t.db, t.workspaceId, avery.id, input, avery.actor, now);

  it('ADV01 AC2: a notice title a person typed with an email address never reaches the public summary', async () => {
    const ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    const appId = (await createApp(t.db, t.workspaceId, {name: 'Harbour Bookings', kind: APP_KIND.saas, ownerId})).id;
    await enterNotice(
      t.db,
      t.workspaceId,
      {
        category: NOTICE_CATEGORY.pricing,
        severity: NOTICE_SEVERITY.critical,
        title: 'Renewal quote from jordan.blake@vendor.example.test: price up 40%',
        summary: 'Quoted by email.',
        appIds: [appId],
      },
      avery.actor,
      NOW,
    );
    const {token} = await share();
    const summary = await sharedSummary(t.db, token, NOW);
    expect(summary?.attention.items).toHaveLength(1);
    expect(JSON.stringify(summary)).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  });

  it('ADV02 decision "a link stops working when its maker leaves": re-adding the maker later does not bring an old link back', async () => {
    const {token} = await share();
    await removeUser(t.db, t.workspaceId, avery.id, SYSTEM_ACTOR, NOW);
    expect(await findSharedWorkspace(t.db, token, NOW)).toBeNull();
    // Avery comes back months later as a Member (who may not make share links), as an accepted invitation inserts it.
    await t.db.insert(memberships).values({id: newId(), workspaceId: t.workspaceId, userId: avery.id, role: MEMBER_ROLE.member});
    expect(await findSharedWorkspace(t.db, token, NOW)).toBeNull();
  });

  it('ADV03 AC4: Settings lists only links that still work; one whose maker left is not listed as working', async () => {
    await share();
    await removeUser(t.db, t.workspaceId, avery.id, SYSTEM_ACTOR, NOW);
    expect(await listShareLinks(t.db, t.workspaceId, NOW)).toEqual([]);
  });

  it('ADV04 AC1: a 90-day link can be made whatever the database session time zone (a spring-forward inside the 90 days)', async () => {
    await t.db.execute(sql`set time zone 'Europe/London'`);
    const made = share({expiresInDays: SHARE_LINK_MAX_DAYS}, new Date('2027-01-15T12:00:00Z'));
    await expect(made).resolves.toMatchObject({token: expect.any(String)});
  });
});
