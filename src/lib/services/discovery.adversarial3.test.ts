import {randomBytes} from 'node:crypto';
import {and, eq, isNull} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {nameKey} from '@/lib/azure';
import {APP_KIND, AZURE_LOGIN_URL, AZURE_MANAGEMENT_URL, SOURCE_PROVIDER} from '@/lib/constants';
import {apps, azureResources, proposals} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {connectAzure, syncAzure} from './azure-sync';
import {addCandidates, findApplications, getDiscovery} from './discovery';
import {createPerson} from './people';
import {addCredential} from './source-sync';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';
import {fakeCodeHosts} from './test/fake-code-hosts';

/**
 * [84] Adversarial, third round: only what round 2 changed (Azure groups, the name checks, own-add reporting).
 * Fictional subscriptions, resources, projects, repositories and people only.
 */
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const LATER = new Date('2026-12-06T02:00:00Z');
const TOKEN = 'azdo_pat_fictional_0123456789abcdef';

describe('[84] adversarial 3: Azure groups and the name checks', () => {
  let t: TestDb;
  let priya: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    priya = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    await connectAzure(t.db, t.workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
  });

  afterEach(() => vi.unstubAllEnvs());

  /** Every row the review lists, ticked, with an owner picked (as the review sends them). */
  const tickAll = async () => (await getDiscovery(t.db, t.workspaceId)).candidates.map((row) => ({id: row.id, ownerId: priya}));

  /** Whether a resource was asked about at all (a link, an environment, or a new application) or is linked. */
  async function isAskedOrLinked(name: string): Promise<boolean> {
    const [resource] = await t.db.select().from(azureResources).where(and(eq(azureResources.workspaceId, t.workspaceId), eq(azureResources.name, name)));
    const asked = await t.db.select({id: proposals.id}).from(proposals).where(and(eq(proposals.workspaceId, t.workspaceId), eq(proposals.subjectKey, resource.resourceId)));
    return resource.appId !== null || asked.length > 0;
  }

  /** Active apps [86] would match a resource of this base name to ("a guess between apps is no match"). */
  async function appsWithKey(key: string): Promise<string[]> {
    const active = await t.db.select({name: apps.name}).from(apps).where(and(eq(apps.workspaceId, t.workspaceId), isNull(apps.archivedAt)));
    return active.map((app) => app.name).filter((name) => nameKey(name) === key);
  }

  it('ADV84C-01 "Add 2 applications" with two different Azure groups ticked adds both: none is dropped silently', async () => {
    // Two applications by [86]'s rule: "app-web-portal-prod" is "web-portal", "app-portal-prod" is "portal".
    await findApplications(t.db, t.workspaceId, fakeAzure({resources: [siteRow('app-web-portal-prod', {group: 'rg-web'}), siteRow('app-portal-prod', {group: 'rg-portal'})]}).send, NOW);
    const items = await tickAll();
    expect(items).toHaveLength(2);

    const {counts} = await addCandidates(t.db, t.workspaceId, {items}, ACTOR);

    // AC3: "Add N applications" adds the ticked rows in one go.
    expect({
      added: counts.added,
      apps: (await t.db.select({name: apps.name}).from(apps).where(eq(apps.workspaceId, t.workspaceId))).length,
      stillInReview: (await getDiscovery(t.db, t.workspaceId)).candidates.map((row) => row.name),
    }).toEqual({added: 2, apps: 2, stillInReview: []});
  });

  it('ADV84C-02 an Azure group added while an app of its [86] name key is in the register does not make a second app for that key: a resource that joins the group later is still asked about', async () => {
    const estate = [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'}), siteRow('app-fleet-telemetry-staging', {group: 'rg-fleet'})];
    await findApplications(t.db, t.workspaceId, fakeAzure({resources: estate}).send, NOW);
    // Meanwhile a colleague adds the application by hand, as people name it.
    await createApp(t.db, t.workspaceId, {name: 'Fleet Telemetry', kind: APP_KIND.inHouse, ownerId: priya});

    // The review still offers the group; the Admin adds it.
    await addCandidates(t.db, t.workspaceId, {items: await tickAll()}, ACTOR).catch(() => undefined);
    // The next daily read finds the team's new Function App of the same application.
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [...estate, siteRow('func-fleet-telemetry-dev', {group: 'rg-fleet', kind: 'functionapp,linux'})]}).send, LATER);
    await findApplications(t.db, t.workspaceId, fakeAzure({resources: [...estate, siteRow('func-fleet-telemetry-dev', {group: 'rg-fleet', kind: 'functionapp,linux'})]}).send, LATER);

    // [86]: one app per name key; PR "Limits": "a resource that joins a group after its app was added is [86]'s to propose
    // linking (its name key now matches an app)". discovery.ts: no candidate when "no active app has its [86] name key".
    expect({appsForKey: await appsWithKey('fleettelemetry'), newResourceAsked: await isAskedOrLinked('func-fleet-telemetry-dev')}).toEqual({
      appsForKey: ['Fleet Telemetry'],
      newResourceAsked: true,
    });
  });

  it('ADV84C-03 an Azure DevOps repository "Fleet Telemetry" and the Azure group "fleet-telemetry" ticked together do not become two apps of one [86] name key', async () => {
    await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Contoso Fleet', token: TOKEN, organization: 'contoso', project: 'Fleet'}, ACTOR);
    const estate = [siteRow('app-fleet-telemetry-prod', {group: 'rg-fleet'})];
    const repos = fakeCodeHosts([{name: 'Fleet Telemetry', author: 'priya@example.test', dependencies: {express: '^5.0.0'}}]);
    const azure = fakeAzure({resources: estate});
    const both = (async (input: string | URL | Request, init?: RequestInit) =>
      String(input).startsWith(AZURE_LOGIN_URL) || String(input).startsWith(AZURE_MANAGEMENT_URL) ? azure.send(input, init) : repos.send(input as string, init)) as typeof fetch;
    await findApplications(t.db, t.workspaceId, both, NOW);
    // The review: the repository "Fleet Telemetry" and the Azure group "fleet-telemetry" (round 2's name for it).
    expect((await getDiscovery(t.db, t.workspaceId)).candidates).toHaveLength(2);

    const refused = await addCandidates(t.db, t.workspaceId, {items: await tickAll()}, ACTOR).then(
      () => null,
      (error: Error) => error.message,
    );

    // The lead's decision (round 3, changed from "one app"): ticked rows that share a [86] name key get the same
    // all-or-nothing 400 as two rows of one name, with advice that can be followed; never two apps of one key.
    expect(refused).toMatch(/^Two ticked rows are both named '(Fleet Telemetry|fleet-telemetry)' and '(Fleet Telemetry|fleet-telemetry)'\. Untick one\. To monitor this (repository|Azure resource) too, add an application with another name from Applications and link this (repository|Azure resource) to it\.$/);
    expect({appsForKey: (await appsWithKey('fleettelemetry')).length, stillInReview: (await getDiscovery(t.db, t.workspaceId)).candidates.length}).toEqual({appsForKey: 0, stillInReview: 2});
  });
});
