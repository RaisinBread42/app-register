import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {auditEvents, azureResources, proposals, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {archiveApp, createApp} from './apps';
import {connectAzure, linkAzureResource} from './azure-sync';
import {findApplications, getDiscovery, linkCandidate} from './discovery';
import {createPerson} from './people';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';

/**
 * [84] Adversarial, sixth round: only what round 5 added ("Link to ‹App›" in the review, its lock step and its checks).
 * Fictional subscriptions, resources, apps and people only.
 */
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const FLEET = [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'}), siteRow('app-fleet-telemetry-staging', {group: 'rg-fleet'})];
const QUAY = [siteRow('app-quay-tracker-prod', {group: 'rg-quay'})];

describe('[84] adversarial 6: Link to ‹App›', () => {
  let t: TestDb;
  let priya: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    priya = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    await connectAzure(t.db, t.workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
  });

  afterEach(() => vi.unstubAllEnvs());

  const auditCount = async () => (await t.db.select({id: auditEvents.id}).from(auditEvents).where(eq(auditEvents.workspaceId, t.workspaceId))).length;
  const resourceApp = async (name: string) =>
    (await t.db.select({appId: azureResources.appId}).from(azureResources).where(and(eq(azureResources.workspaceId, t.workspaceId), eq(azureResources.name, name))))[0].appId;

  it('ADV84F-01 "Link to ‹App›" in the review leaves an audit event, as linking the same kind of resource with Link to… in Settings does', async () => {
    await findApplications(t.db, t.workspaceId, fakeAzure({resources: [...FLEET, ...QUAY]}).send, NOW);
    const fleet = await createApp(t.db, t.workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId: priya});
    const quay = await createApp(t.db, t.workspaceId, {name: 'Quay Tracker', kind: APP_KIND.inHouse, ownerId: priya});

    // Settings › Monitoring sources › Azure subscriptions: Link to… (one resource).
    const [quayResource] = await t.db.select({id: azureResources.id}).from(azureResources).where(and(eq(azureResources.workspaceId, t.workspaceId), eq(azureResources.name, 'app-quay-tracker-prod')));
    const beforeSettings = await auditCount();
    await linkAzureResource(t.db, t.workspaceId, quayResource.id, {appId: quay.id}, ACTOR);
    const bySettings = (await auditCount()) - beforeSettings;

    // The review: Link to Fleet Telemetry (a group of two).
    const group = (await getDiscovery(t.db, t.workspaceId)).candidates.find((row) => row.name === 'fleet-telemetry')!;
    const beforeReview = await auditCount();
    await linkCandidate(t.db, t.workspaceId, group.id, {appId: fleet.id}, ACTOR);
    const byReview = (await auditCount()) - beforeReview;

    expect({linked: [await resourceApp('app-fleet-telemetry-prod'), await resourceApp('app-quay-tracker-prod')], bySettings, reviewAudited: byReview > 0}).toEqual({
      linked: [fleet.id, quay.id],
      bySettings: 1,
      reviewAudited: true,
    });
  });

  it('ADV84F-02 Link to an app of another workspace, an archived app, or an app of another name: refused, nothing linked, the row stays', async () => {
    await findApplications(t.db, t.workspaceId, fakeAzure({resources: FLEET}).send, NOW);
    const archived = await createApp(t.db, t.workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId: priya});
    await archiveApp(t.db, t.workspaceId, archived.id, ACTOR);
    const quay = await createApp(t.db, t.workspaceId, {name: 'Quay Tracker', kind: APP_KIND.inHouse, ownerId: priya});
    // Another workspace, with its own "Fleet Telemetry".
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Other', slug: `other-${other}`});
    const theirOwner = (await createPerson(t.db, other, {name: 'Lena Ortiz', email: 'lena@example.test'})).id;
    const theirs = await createApp(t.db, other, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId: theirOwner});
    const group = (await getDiscovery(t.db, t.workspaceId)).candidates.find((row) => row.name === 'fleet-telemetry')!;

    const outcomes = [];
    for (const appId of [theirs.id, archived.id, quay.id]) {
      outcomes.push(await linkCandidate(t.db, t.workspaceId, group.id, {appId}, ACTOR).then(() => 'linked', (error: Error) => error.name));
    }
    // And the other way round: their workspace cannot Link our candidate.
    outcomes.push(await linkCandidate(t.db, other, group.id, {appId: theirs.id}, ACTOR).then(() => 'linked', (error: Error) => error.name));

    const open = await t.db.select({status: proposals.status}).from(proposals).where(eq(proposals.workspaceId, t.workspaceId));
    expect({
      outcomes,
      linked: [await resourceApp('app-fleet-telemetry-prod'), await resourceApp('app-fleet-telemetry-staging')],
      stillOpen: open.every((row) => row.status === 'open'),
      // Changed by the lead's decision (round 6, R-9): an app of another workspace, or archived, is not found (404); an app of
      // another name is still a 409. Nothing is linked and every row stays open, as before.
    }).toEqual({outcomes: ['NotFoundError', 'NotFoundError', 'ConflictError', 'NotFoundError'], linked: [null, null], stillOpen: true});
  });
});
