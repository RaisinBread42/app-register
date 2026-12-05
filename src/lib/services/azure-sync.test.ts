import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_ENVIRONMENT, APP_KIND, AZURE_LOGIN_URL, AZURE_MANAGEMENT_URL, AZURE_READ_DEADLINE_MS, CHANGE_KIND, PROPOSAL_DECISION, PROPOSAL_KIND, PROPOSAL_STATUS, SOURCE_PROVIDER, SYNC_SOURCE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {appEnvironments, auditEvents, azureConnections, azureResources, changeLogEntries, proposals, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {connectAzure, disconnectAzure, getAzureConnection, linkAzureResource, syncAzure} from './azure-sync';
import {decideProposal, listChanges} from './change-log';
import {createPerson} from './people';
import {addCredential, linkRepository} from './source-sync';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_SUBSCRIPTION, FAKE_TENANT, siteRow} from './test/fake-azure';

/** [86] Azure connector against a fake Microsoft sign-in and Resource Graph. Fictional tenants, apps and resources only. */

const ACTOR = {name: 'Morgan Admin', keyId: null};
const CONNECTION = {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET};
const DAY = 86_400_000;

const quayTracker = (runtime: string) => siteRow('quay-tracker-prod', {kind: 'functionapp,linux', linuxFxVersion: runtime, appTag: 'Quay Tracker'});
const ESTATE = [
  quayTracker('NODE|18-lts'),
  siteRow('harbour-bookings-staging', {kind: 'app,linux,container', linuxFxVersion: 'DOCKER|ghcr.io/contoso/harbour-bookings:412'}),
  // Resource Graph often leaves `siteConfig` empty and keeps the stack in the site properties list.
  siteRow('app-crew-rota-prod', {linuxFxVersion: 'PYTHON|3.12', isInSiteProperties: true}),
  {
    id: `/subscriptions/${FAKE_SUBSCRIPTION}/resourceGroups/rg-fleet/providers/Microsoft.App/containerApps/fleet-telemetry`,
    name: 'fleet-telemetry',
    type: 'microsoft.app/containerapps',
    location: 'uksouth',
    resourceGroup: 'rg-fleet',
    subscriptionId: FAKE_SUBSCRIPTION,
    image: 'contoso.azurecr.io/fleet-telemetry:1.4.2',
  },
  {id: `/subscriptions/${FAKE_SUBSCRIPTION}/resourceGroups/rg-data/providers/Microsoft.DBforPostgreSQL/flexibleServers/psql-harbour`, name: 'psql-harbour', type: 'microsoft.dbforpostgresql/flexibleservers', resourceGroup: 'rg-data', subscriptionId: FAKE_SUBSCRIPTION, version: '16'},
  {id: `/subscriptions/${FAKE_SUBSCRIPTION}/resourceGroups/rg-data/providers/Microsoft.Sql/servers/sql-harbour/databases/bookings`, name: 'bookings', type: 'microsoft.sql/servers/databases', resourceGroup: 'rg-data', subscriptionId: FAKE_SUBSCRIPTION},
  // Not a name Azure could have: skipped, never stored.
  siteRow('bad\nname'),
];

describe('[86] Azure connector', () => {
  let t: TestDb;
  let app: {bookings: string; quay: string; crew: string};

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const make = async (name: string, environments: string[]) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId: owner.id, environments})).id;
    app = {bookings: await make('Harbour Bookings', [APP_ENVIRONMENT.production]), quay: await make('Quay Tracker', [APP_ENVIRONMENT.production]), crew: await make('Crew Rota', [APP_ENVIRONMENT.production])};
    const token = await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.github, label: 'Read', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'}, ACTOR);
    await linkRepository(t.db, t.workspaceId, app.bookings, {provider: SOURCE_PROVIDER.github, owner: 'contoso', name: 'harbour-bookings', credentialId: token.id});
  });

  afterEach(() => vi.unstubAllEnvs());

  it('AC1: an Admin connects a service principal; the secret is stored encrypted, shown by its last four characters, and sent only to Microsoft sign-in', async () => {
    const view = await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    expect(view).toMatchObject({tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, hint: 'WXYZ', lastAttemptAt: null});
    expect(JSON.stringify(view)).not.toContain(FAKE_SECRET);
    expect(JSON.stringify(await t.db.select().from(azureConnections))).not.toContain(FAKE_SECRET);
    const azure = fakeAzure({resources: ESTATE});
    await syncAzure(t.db, t.workspaceId, azure.send);
    expect(azure.calls.map((call) => `${call.method} ${call.url.split('?')[0]}`)).toEqual([
      `POST ${AZURE_LOGIN_URL}/${FAKE_TENANT}/oauth2/v2.0/token`,
      `POST ${AZURE_MANAGEMENT_URL}/providers/Microsoft.ResourceGraph/resources`,
      `POST ${AZURE_MANAGEMENT_URL}/providers/Microsoft.ResourceGraph/resources`,
    ]);
    expect(new URLSearchParams(azure.calls[0].body).get('client_secret')).toBe(FAKE_SECRET);
    expect(azure.calls.slice(1).some((call) => call.body.includes(FAKE_SECRET) || JSON.stringify(call.headers).includes(FAKE_SECRET))).toBe(false);
    expect((await t.db.select().from(auditEvents)).map((row) => row.toValue)).toContain('connected');
  });

  it('AC2: a read across the subscriptions lists App Services, Function Apps, Container Apps and databases with their runtimes', async () => {
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    const result = await syncAzure(t.db, t.workspaceId, fakeAzure({resources: ESTATE}).send);
    expect(result).toMatchObject({isOk: true, resources: 6, skipped: 1});
    expect((await getAzureConnection(t.db, t.workspaceId))!.skippedCount).toBe(1);
    const rows = await t.db.select({name: azureResources.name, kind: azureResources.kind, runtime: azureResources.runtime, environment: azureResources.environment, subscription: azureResources.subscriptionName}).from(azureResources).orderBy(azureResources.name);
    expect(rows).toEqual([
      {name: 'app-crew-rota-prod', kind: 'app_service', runtime: 'Python 3.12', environment: 'production', subscription: 'Harbour Production'},
      {name: 'bookings', kind: 'database', runtime: 'Azure SQL Database', environment: null, subscription: 'Harbour Production'},
      {name: 'fleet-telemetry', kind: 'container_app', runtime: 'contoso.azurecr.io/fleet-telemetry', environment: null, subscription: 'Harbour Production'},
      {name: 'harbour-bookings-staging', kind: 'app_service', runtime: 'ghcr.io/contoso/harbour-bookings', environment: 'staging', subscription: 'Harbour Production'},
      {name: 'psql-harbour', kind: 'database', runtime: 'PostgreSQL 16', environment: null, subscription: 'Harbour Production'},
      {name: 'quay-tracker-prod', kind: 'function_app', runtime: 'Node.js 18', environment: 'production', subscription: 'Harbour Production'},
    ]);
  });

  it('AC3: a tag links a resource and its runtime change is a fact; a repository or name match becomes a proposal; accepting adds the environment', async () => {
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: ESTATE}).send, new Date(Date.now() - DAY))).toMatchObject({linked: 1, proposed: 2, facts: 0});
    const later = ESTATE.map((row) => (row.name === 'quay-tracker-prod' ? quayTracker('NODE|20-lts') : row));
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: later}).send)).toMatchObject({proposed: 0, facts: 1});
    const facts = await t.db.select().from(changeLogEntries);
    expect(facts.map((fact) => ({app: fact.appId, source: fact.source, kind: fact.kind, subject: fact.subject, from: fact.fromValue, to: fact.toValue}))).toEqual([
      {app: app.quay, source: SYNC_SOURCE.azure, kind: CHANGE_KIND.runtimeChanged, subject: 'quay-tracker-prod', from: 'Node.js 18', to: 'Node.js 20'},
    ]);

    const changes = await listChanges(t.db, t.workspaceId);
    const byKind = Object.fromEntries(changes.proposals.map((row) => [row.kind, row]));
    expect(byKind[PROPOSAL_KIND.azureEnvironment]).toMatchObject({app: {id: app.bookings}, subjectName: 'harbour-bookings-staging', subjectDetail: 'staging App Service', evidence: expect.stringMatching(/same repository as Harbour Bookings/)});
    expect(byKind[PROPOSAL_KIND.azureLink]).toMatchObject({app: {id: app.crew}, subjectName: 'app-crew-rota-prod', evidence: expect.stringMatching(/name matches Crew Rota/)});

    await decideProposal(t.db, t.workspaceId, byKind[PROPOSAL_KIND.azureEnvironment].id, PROPOSAL_DECISION.accept, ACTOR);
    const [staging] = await t.db.select().from(azureResources).where(eqName('harbour-bookings-staging'));
    expect({app: staging.appId, by: staging.linkedBy}).toEqual({app: app.bookings, by: 'person'});
    expect((await t.db.select().from(appEnvironments)).filter((row) => row.appId === app.bookings).map((row) => row.environment).sort()).toEqual(['production', 'staging']);
    // Ignored, it is never proposed again; a resource nothing points at waits on Sources, unlinked.
    await decideProposal(t.db, t.workspaceId, byKind[PROPOSAL_KIND.azureLink].id, PROPOSAL_DECISION.ignore, ACTOR);
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: later}).send)).toMatchObject({proposed: 0});
    expect((await getAzureConnection(t.db, t.workspaceId))!.unlinked.map((row) => row.name)).toEqual(['app-crew-rota-prod', 'bookings', 'fleet-telemetry', 'psql-harbour']);
  });

  it('AC4: an expired secret, no access or no subscription is a failure with how to fix it, never "nothing found", and keeps what was read before', async () => {
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: ESTATE}).send);
    const good = (await getAzureConnection(t.db, t.workspaceId))!;
    const cases: [Parameters<typeof fakeAzure>[0], RegExp][] = [
      [{signInErrorCodes: [7000222]}, /client secret has expired.*Certificates & secrets/],
      [{signInErrorCodes: [7000215]}, /secret's Value, not its Secret ID/],
      [{graphStatus: 403}, /Reader role/],
      [{subscriptions: [], resources: []}, /can see no subscription: give it the Reader role/],
    ];
    for (const [azure, message] of cases) {
      expect(await syncAzure(t.db, t.workspaceId, fakeAzure(azure).send)).toMatchObject({isOk: false, error: expect.stringMatching(message)});
      const view = (await getAzureConnection(t.db, t.workspaceId))!;
      expect(view).toMatchObject({lastError: expect.stringMatching(message), lastSuccessAt: good.lastSuccessAt, resourceCount: 6, subscriptionCount: 1});
    }
  });

  it('security: nothing of another workspace is read or written, and the secret never reaches a log or an error', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: ESTATE}).send);
    expect(await getAzureConnection(t.db, other)).toBeNull();
    expect(await syncAzure(t.db, other, fakeAzure({resources: ESTATE}).send)).toBeNull();
    // A tag naming another workspace's app, by id or by name, links nothing.
    const stranger = await createPerson(t.db, other, {name: 'Blake Other', email: 'blake@example.test'});
    const foreign = await createApp(t.db, other, {name: 'Foreign App', kind: APP_KIND.inHouse, ownerId: stranger.id});
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('foreign-app', {appTag: foreign.id}), siteRow('foreign-name', {appTag: 'Foreign App'})]}).send);
    expect((await t.db.select().from(azureResources).where(eq(azureResources.appId, foreign.id)))).toEqual([]);
    expect(await t.db.select().from(proposals).where(eq(proposals.workspaceId, other))).toEqual([]);
    // A damaged secret fails by name only.
    await t.db.update(azureConnections).set({secretTag: Buffer.alloc(16).toString('base64')});
    const failed = await syncAzure(t.db, t.workspaceId, fakeAzure().send);
    expect(failed).toMatchObject({isOk: false});
    expect(JSON.stringify([failed, errors.mock.calls])).not.toContain(FAKE_SECRET);
    await disconnectAzure(t.db, t.workspaceId, ACTOR);
    expect(JSON.stringify(await t.db.select().from(azureConnections))).toBe('[]');
    errors.mockRestore();
  });

  it('edge: pages are followed; an estate larger than the page limit, or a runtime Azure no longer reports, changes nothing', async () => {
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: ESTATE, pageSize: 2}).send)).toMatchObject({isOk: true, resources: 6});
    const many = Array.from({length: 11}, (_, index) => siteRow(`many-${index}`));
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: many, pageSize: 1}).send)).toMatchObject({isOk: false, error: expect.stringMatching(/more than/)});
    expect(await t.db.select().from(azureResources).where(eqName('many-0'))).toEqual([]);
    const silent = ESTATE.map((row) => (row.name === 'quay-tracker-prod' ? quayTracker('') : row));
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: silent}).send)).toMatchObject({isOk: true, facts: 0});
    expect((await t.db.select().from(azureResources).where(eqName('quay-tracker-prod')))[0].runtime).toBe('Node.js 18');
  });

  it('edge: tag names match in any case, and a new container image tag is a deploy, not a runtime change', async () => {
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    const image = (tag: string) => siteRow('boxed-ledger', {kind: 'app,linux,container', linuxFxVersion: `DOCKER|ghcr.io/contoso/ledger:${tag}`, tags: {'App-Register': 'Crew Rota', ENV: 'staging'}});
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [image('411')]}).send, new Date(Date.now() - DAY));
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [image('412')]}).send)).toMatchObject({isOk: true, linked: 1, facts: 0});
    const [row] = await t.db.select().from(azureResources).where(eqName('boxed-ledger'));
    expect({app: row.appId, environment: row.environment, runtime: row.runtime}).toEqual({app: app.crew, environment: 'staging', runtime: 'ghcr.io/contoso/ledger'});
  });

  it('edge: a read past its deadline fails as too long, writes nothing and keeps the last good read', async () => {
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: ESTATE}).send, new Date(Date.now() - DAY));
    const azure = fakeAzure({resources: [...ESTATE, siteRow('late-arrival')]});
    // Azure answers the subscriptions only once the read's time is up.
    const slow: typeof fetch = async (input, init) => {
      const answer = await azure.send(input, init);
      if (String(init?.body).includes('resourcecontainers')) {
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + AZURE_READ_DEADLINE_MS);
      }
      return answer;
    };
    const result = await syncAzure(t.db, t.workspaceId, slow);
    vi.restoreAllMocks();
    expect(result).toMatchObject({isOk: false, error: expect.stringMatching(/took too long.*Read now/)});
    expect(await t.db.select().from(azureResources).where(eqName('late-arrival'))).toEqual([]);
    expect((await getAzureConnection(t.db, t.workspaceId))!).toMatchObject({resourceCount: 6, lastError: expect.stringMatching(/took too long/)});
  });

  it('edge: an Admin links a resource by hand and its open proposal closes; a proposal for a resource another app holds is refused', async () => {
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: ESTATE}).send);
    const resource = async (name: string) => (await t.db.select().from(azureResources).where(eqName(name)))[0];
    const proposal = async (name: string) => (await t.db.select().from(proposals).where(eq(proposals.subjectName, name)))[0];
    await linkAzureResource(t.db, t.workspaceId, (await resource('app-crew-rota-prod')).id, {appId: app.crew}, ACTOR);
    expect([(await resource('app-crew-rota-prod')).appId, (await proposal('app-crew-rota-prod')).status]).toEqual([app.crew, PROPOSAL_STATUS.ignored]);
    expect((await t.db.select().from(auditEvents)).map((row) => row.toValue)).toContain('linked');
    await expect(linkAzureResource(t.db, t.workspaceId, (await resource('app-crew-rota-prod')).id, {appId: app.quay}, ACTOR)).rejects.toThrow(/linked to another application/);
    // Something linked it elsewhere while its proposal stayed open: accepting adds nothing to the app that lost it.
    await t.db.update(azureResources).set({appId: app.crew, linkedBy: 'tag'}).where(eqName('harbour-bookings-staging'));
    await expect(decideProposal(t.db, t.workspaceId, (await proposal('harbour-bookings-staging')).id, PROPOSAL_DECISION.accept, ACTOR)).rejects.toThrow(/no longer applies/);
    expect((await t.db.select().from(appEnvironments).where(eq(appEnvironments.appId, app.bookings))).map((row) => row.environment)).toEqual(['production']);
  });

  it('edge: a name two apps share proposes nothing, and a connection replaced during a read keeps the read from being written', async () => {
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Sam Okafor', email: 'sam@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Crew-Rota', kind: APP_KIND.inHouse, ownerId: owner.id});
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('crew-rota')]}).send)).toMatchObject({proposed: 0});
    const azure = fakeAzure({resources: ESTATE});
    const replacing: typeof fetch = async (input, init) => {
      if (String(input).startsWith(AZURE_LOGIN_URL)) {
        await connectAzure(t.db, t.workspaceId, {...CONNECTION, clientSecret: `${FAKE_SECRET}2`}, ACTOR);
      }
      return azure.send(input, init);
    };
    expect(await syncAzure(t.db, t.workspaceId, replacing)).toMatchObject({isOk: false, error: expect.stringMatching(/changed while it was being read/)});
    expect(await t.db.select().from(proposals)).toEqual([]);
  });
});

const eqName = (name: string) => eq(azureResources.name, name);
