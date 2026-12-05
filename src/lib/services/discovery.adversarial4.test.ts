import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, PROPOSAL_KIND, PROPOSAL_STATUS} from '@/lib/constants';
import {apps, entraApps, proposals} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {connectAzure, syncAzure} from './azure-sync';
import {listChanges} from './change-log';
import {addCandidates, findApplications, getDiscovery} from './discovery';
import {connectEntra, syncEntra} from './entra-sync';
import {createPerson} from './people';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';
import {CLIENT_ID, CLIENT_SECRET, fakeEntra, servicePrincipal, TENANT_ID} from './test/fake-entra';

/**
 * [84] Adversarial, fourth round: only what round 3 changed (one name key, the SaaS advice, [86] closing a candidate).
 * Fictional tenants, apps, resources and people only.
 */
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const LATER = new Date('2026-12-06T02:00:00Z');
const HUBSPOT = 'aaaaaaaa-0000-4000-8000-0000000000a1';

describe('[84] adversarial 4: one name key', () => {
  let t: TestDb;
  let priya: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    priya = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  // Changed by the lead's decision (round 4): a SaaS row matches the register by [87]'s rule (the exact name, ignoring
  // case), so "HubSpot" is not "Hub Spot": no refusal and no advice that the next read would not keep. It is still safe:
  // one new app, Entra ID's row linked to it, "Hub Spot" untouched, and the next read neither moves it nor asks again.
  it('ADV84D-01 a SaaS row "HubSpot" while "Hub Spot" is in the register: added as its own app, never told that the next Entra ID read links it to "Hub Spot"', async () => {
    await connectEntra(t.db, t.workspaceId, {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);
    const entra = fakeEntra([servicePrincipal(HUBSPOT, 'HubSpot')], []);
    await syncEntra(t.db, t.workspaceId, entra.send, NOW);
    // Someone already keeps it in the register, written their way.
    const hubSpot = await createApp(t.db, t.workspaceId, {name: 'Hub Spot', kind: APP_KIND.saas, ownerId: priya});
    const [row] = (await getDiscovery(t.db, t.workspaceId)).candidates;

    const {appIds} = await addCandidates(t.db, t.workspaceId, {items: [{id: row.id, ownerId: priya}]}, ACTOR);
    expect(appIds).toHaveLength(1);
    expect(appIds[0]).not.toBe(hubSpot.id);

    await syncEntra(t.db, t.workspaceId, entra.send, LATER);
    const [stored] = await t.db.select({appId: entraApps.appId}).from(entraApps).where(and(eq(entraApps.workspaceId, t.workspaceId), eq(entraApps.entraAppId, HUBSPOT)));
    const names = (await t.db.select({id: apps.id, name: apps.name}).from(apps).where(eq(apps.workspaceId, t.workspaceId))).map((app) => app.name).sort();
    expect({linkedTo: stored.appId, names, stillInReview: (await getDiscovery(t.db, t.workspaceId)).candidates.map((candidate) => candidate.name)}).toEqual({
      linkedTo: appIds[0],
      names: ['Hub Spot', 'HubSpot'],
      stillInReview: [],
    });
  });

  it('ADV84D-04 an Azure group whose name key two active apps share is still asked about somewhere (the review, New this week, or a link)', async () => {
    await connectAzure(t.db, t.workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    const resources = [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'}), siteRow('app-fleet-telemetry-staging', {group: 'rg-fleet'})];
    await findApplications(t.db, t.workspaceId, fakeAzure({resources}).send, NOW);
    expect((await getDiscovery(t.db, t.workspaceId)).candidates).toHaveLength(1);
    // Two apps with one [86] name key ("fleettelemetry"): allowed, app names are unique only ignoring case.
    await createApp(t.db, t.workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId: priya});
    await createApp(t.db, t.workspaceId, {name: 'fleet-telemetry', kind: APP_KIND.inHouse, ownerId: priya});
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources}).send, LATER);

    const open = await t.db.select({kind: proposals.kind}).from(proposals).where(and(eq(proposals.workspaceId, t.workspaceId), eq(proposals.status, PROPOSAL_STATUS.open)));
    const inReview = (await getDiscovery(t.db, t.workspaceId)).candidates.length;
    const inNewThisWeek = (await listChanges(t.db, t.workspaceId, LATER)).proposals.filter((proposal) => proposal.subjectName.startsWith('app-fleet-telemetry')).length;
    // Still open, yet shown nowhere: the review hides a group an active app's key has, New this week hides Azure
    // candidates, and [86] closes and links it only when exactly one app has the key.
    expect({openCandidates: open.filter((row) => row.kind === PROPOSAL_KIND.azureApp).length, askedSomewhere: inReview + inNewThisWeek > 0}).toEqual({openCandidates: 2, askedSomewhere: true});
  });
});
