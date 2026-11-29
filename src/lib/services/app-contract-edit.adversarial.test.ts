import {describe, expect, it} from 'vitest';
import {APP_KIND} from '@/lib/constants';
import {createTestDb} from '@/lib/db/test-db';
import {createApp, getApp, updateApp} from './apps';
import {createPerson} from './people';

/**
 * Adversarial (found while attacking [39], runs on 726dc30 too): contractAfterAppEdit's own comment says "one [notice
 * deadline] without a renewal date is a deadline set by hand". An edit that clears the renewal date and keeps the
 * deadline must keep that deadline. Fictional data only.
 */
describe('adversarial: an app edit that clears the renewal date and keeps the notice deadline', () => {
  it('keeps the notice deadline the edit sends', async () => {
    const t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const app = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id, renewalDate: '2027-06-30', noticeDeadline: '2027-05-31'});
    await updateApp(t.db, t.workspaceId, app.id, {renewalDate: null, noticeDeadline: '2027-05-31'});
    expect((await getApp(t.db, t.workspaceId, app.id)).noticeDeadline).toBe('2027-05-31');
  });
});
