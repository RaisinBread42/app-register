import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, CHANGE_KIND} from '@/lib/constants';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp, listActiveApps} from './apps';
import {factsBetween} from './change-log';
import {digestContent, digestMessage, digestWeek} from './digest';
import {connectEntra, syncEntra} from './entra-sync';
import {createPerson} from './people';
import {CLIENT_ID, CLIENT_SECRET, FIGMA, fakeEntra, signIns, TENANT_APPS, TENANT_ID} from './test/fake-entra';

/**
 * ADV87: [87] adds a new kind of fact (sign_in_people_changed) that the [85] weekly digest's "New this week" also reads.
 * Fictional data only; Microsoft is the fake in ./test/fake-entra.
 */

const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NIGHT = new Date('2026-12-05T05:17:00Z');
const NEXT_NIGHT = new Date('2026-12-06T05:17:00Z');
/** The Monday after: the digest covers 30 Nov to 6 Dec. */
const DIGEST_RUN = new Date('2026-12-07T09:00:00Z');
const ZONE = 'UTC';

describe('ADV87 weekly digest and Entra ID sign-in facts', () => {
  let t: TestDb;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
  });

  afterEach(() => vi.unstubAllEnvs());

  it('ADV87-10 the owner\'s weekly digest says how the sign-in count of their SaaS app changed (never a blank line)', async () => {
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Figma', kind: APP_KIND.saas, ownerId: owner.id});
    await connectEntra(t.db, t.workspaceId, {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 17)).send, NEXT_NIGHT);

    const apps = await listActiveApps(t.db, t.workspaceId);
    const week = digestWeek(DIGEST_RUN, ZONE);
    const changes = await factsBetween(t.db, t.workspaceId, apps.map((app) => app.id), new Date(`${week.start}T00:00:00Z`), DIGEST_RUN);
    expect(changes.map((change) => change.kind)).toEqual([CHANGE_KIND.signInPeopleChanged]);

    const content = digestContent({apps, stale: [], matches: [], changes, proposals: [], now: DIGEST_RUN}, owner.id, week, ZONE);
    const [line] = content.newThisWeek;
    expect(line.appName).toBe('Figma');
    // The line must say what changed: from 14 to 17 people.
    expect(line.text).toMatch(/14/);
    expect(line.text).toMatch(/17/);
    const email = digestMessage(content, {name: owner.name, email: owner.email}, 'digest@example.test').text;
    expect(email).not.toMatch(/^- Figma: $/m);
  }, 60_000);
});
