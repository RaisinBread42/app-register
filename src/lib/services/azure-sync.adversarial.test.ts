import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_ENVIRONMENT, APP_KIND, AZURE_LOGIN_URL, AZURE_MANAGEMENT_URL, PROPOSAL_DECISION, PROPOSAL_KIND, PROPOSAL_STATUS} from '@/lib/constants';
import {appEnvironments, azureResources, changeLogEntries, proposals} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {connectAzure, getAzureConnection, syncAzure} from './azure-sync';
import {decideProposal, listChanges} from './change-log';
import {createPerson} from './people';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_SUBSCRIPTION, FAKE_TENANT, siteRow} from './test/fake-azure';

/** [86] Adversarial: Azure connector, PGlite, fake Microsoft sign-in and Resource Graph. Fictional tenants, apps and resources only. */

const ACTOR = {name: 'Morgan Admin', keyId: null};
const CONNECTION = {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET};
const NEW_SECRET = 'Fict~ional.Replacement_9876543210NEW1';
const HOUR = 3_600_000;

const quay = (runtime: string) => siteRow('quay-tracker-prod', {kind: 'functionapp,linux', linuxFxVersion: runtime, appTag: 'Quay Tracker'});
const sqlDatabase = (server: string, name: string) => ({
  id: `/subscriptions/${FAKE_SUBSCRIPTION}/resourceGroups/rg-data/providers/Microsoft.Sql/servers/${server}/databases/${name}`,
  name,
  type: 'microsoft.sql/servers/databases',
  resourceGroup: 'rg-data',
  subscriptionId: FAKE_SUBSCRIPTION,
});

describe('[86] adversarial: Azure connector', () => {
  let t: TestDb;
  let app: {bookings: string; quay: string; crew: string};

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    const owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const make = async (name: string) => (await createApp(t.db, t.workspaceId, {name, kind: APP_KIND.inHouse, ownerId: owner.id, environments: [APP_ENVIRONMENT.production]})).id;
    app = {bookings: await make('Harbour Bookings'), quay: await make('Quay Tracker'), crew: await make('Crew Rota')};
    await connectAzure(t.db, t.workspaceId, CONNECTION, ACTOR);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('ADV86-01 a read that fails after the connection was replaced must not write its error onto the new connection', async () => {
    const expired = fakeAzure({signInErrorCodes: [7000222]});
    // The nightly read starts with the old secret; while Microsoft sign-in answers, the Admin pastes a new secret and its read works.
    const stale: typeof fetch = async (input, init) => {
      if (String(input).startsWith(AZURE_LOGIN_URL)) {
        await connectAzure(t.db, t.workspaceId, {...CONNECTION, clientSecret: NEW_SECRET}, ACTOR);
        expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [quay('NODE|20-lts')]}).send)).toMatchObject({isOk: true});
      }
      return expired.send(input, init);
    };
    await syncAzure(t.db, t.workspaceId, stale, new Date(Date.now() - HOUR));
    const view = (await getAzureConnection(t.db, t.workspaceId))!;
    expect(view.hint).toBe('NEW1');
    // syncAzure's own rule: "The connection may have been replaced or removed while Azure was being read: then this read belongs to nothing."
    expect(view.lastError).toBeNull();
  });

  it('ADV86-02 a resource its tag links to one app keeps no open name-match proposal to another app (tag first)', async () => {
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('harbour-bookings-staging')]}).send);
    expect((await listChanges(t.db, t.workspaceId)).proposals.map((row) => [row.kind, row.app?.id])).toEqual([[PROPOSAL_KIND.azureEnvironment, app.bookings]]);
    // Someone tags it in Azure for Crew Rota: the tag wins.
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('harbour-bookings-staging', {appTag: 'Crew Rota'})]}).send);
    const [resource] = await t.db.select().from(azureResources);
    expect({app: resource.appId, by: resource.linkedBy}).toEqual({app: app.crew, by: 'tag'});
    expect((await listChanges(t.db, t.workspaceId)).proposals).toEqual([]);
  });

  it('ADV86-03 accepting a stale "add as an environment" proposal for a resource its tag linked to another app adds nothing to the losing app', async () => {
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('harbour-bookings-staging')]}).send);
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('harbour-bookings-staging', {appTag: 'Crew Rota'})]}).send);
    // Lead decision 3: the tag closed the proposal (ignored by the system), so accepting it now is refused.
    const [stale] = await t.db.select().from(proposals).where(eq(proposals.subjectName, 'harbour-bookings-staging'));
    expect(stale.status).toBe(PROPOSAL_STATUS.ignored);
    await expect(decideProposal(t.db, t.workspaceId, stale.id, PROPOSAL_DECISION.accept, ACTOR)).rejects.toThrow();
    // azure-resources.ts: "unless something linked it meanwhile (its tag wins)". The resource is Crew Rota's; Harbour Bookings must not gain its environment.
    const bookingsEnvironments = (await t.db.select().from(appEnvironments).where(eq(appEnvironments.appId, app.bookings))).map((row) => row.environment);
    expect(bookingsEnvironments).toEqual([APP_ENVIRONMENT.production]);
  });

  it('ADV86-04 one resource is never asked about twice at once: "add as an environment" and "link" for the same resource', async () => {
    const staging = [siteRow('harbour-bookings-staging'), siteRow('func-harbour-bookings-staging', {kind: 'functionapp,linux'})];
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: staging}).send);
    const first = await listChanges(t.db, t.workspaceId);
    expect(first.proposals.map((row) => row.kind)).toEqual([PROPOSAL_KIND.azureEnvironment, PROPOSAL_KIND.azureEnvironment]);
    // Accepting one adds staging to Harbour Bookings; the next read asks again about the other one, under another kind.
    await decideProposal(t.db, t.workspaceId, first.proposals.find((row) => row.subjectName === 'harbour-bookings-staging')!.id, PROPOSAL_DECISION.accept, ACTOR);
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: staging}).send);
    const open = (await listChanges(t.db, t.workspaceId)).proposals.filter((row) => row.subjectName === 'func-harbour-bookings-staging');
    expect(open.map((row) => row.kind)).toHaveLength(1);
  });

  it('ADV86-05 an ignored resource is not proposed again when the app later gains its environment', async () => {
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('harbour-bookings-staging')]}).send);
    const [ignored] = (await listChanges(t.db, t.workspaceId)).proposals;
    await decideProposal(t.db, t.workspaceId, ignored.id, PROPOSAL_DECISION.ignore, ACTOR);
    // Harbour Bookings gets a staging environment some other way (another resource's proposal, or by hand).
    await t.db.insert(appEnvironments).values({workspaceId: t.workspaceId, appId: app.bookings, environment: APP_ENVIRONMENT.staging});
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [siteRow('harbour-bookings-staging')]}).send)).toMatchObject({proposed: 0});
  });

  it('ADV86-06 two reads at once: an older answer committed last must not record a runtime change that never happened, nor roll the runtime back', async () => {
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [quay('NODE|18-lts')]}).send, new Date(Date.now() - 2 * HOUR));
    // Read 1 (nightly job) gets Azure's answer while it still says Node 18, then its answer is slow to arrive.
    const before = fakeAzure({resources: [quay('NODE|18-lts')]});
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reached!: () => void;
    const atResources = new Promise<void>((resolve) => (reached = resolve));
    const slow: typeof fetch = async (input, init) => {
      const answer = await before.send(input, init);
      if (String(input).startsWith(AZURE_MANAGEMENT_URL) && String(init?.body).includes('microsoft.web/sites')) {
        reached();
        await gate;
      }
      return answer;
    };
    const first = syncAzure(t.db, t.workspaceId, slow, new Date(Date.now() - HOUR));
    await atResources;
    // Read 2 (Read now), after the deploy: Node 20.
    expect(await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [quay('NODE|20-lts')]}).send)).toMatchObject({isOk: true, facts: 1});
    release();
    await first;
    const facts = await t.db.select({from: changeLogEntries.fromValue, to: changeLogEntries.toValue}).from(changeLogEntries).orderBy(changeLogEntries.occurredAt);
    expect(facts).toEqual([{from: 'Node.js 18', to: 'Node.js 20'}]);
    const [row] = await t.db.select().from(azureResources).where(and(eq(azureResources.workspaceId, t.workspaceId), eq(azureResources.name, 'quay-tracker-prod')));
    expect(row.runtime).toBe('Node.js 20');
  });

  it.each([
    ['an environment tag "constructor"', siteRow('crew-rota-prod', {environmentTag: 'constructor'})],
    ['an environment tag "__proto__"', siteRow('crew-rota-prod', {environmentTag: '__proto__'})],
    ['a name ending in "-constructor"', siteRow('report-constructor')],
  ])('ADV86-13 one resource with %s (anyone who can tag or name a resource in Azure) does not stop the whole read', async (_, odd) => {
    const result = await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [quay('NODE|20-lts'), odd]}).send);
    // azure.ts: "every value that comes back is checked against its format before it is used: a row that fails is skipped and counted".
    expect(result?.error).toBeNull();
    expect(result).toMatchObject({isOk: true});
    expect((await t.db.select().from(azureResources).where(eq(azureResources.name, 'quay-tracker-prod'))).length).toBe(1);
  });

  it('ADV86-07 two databases of the same name on two servers of one subscription can be told apart on the Azure card', async () => {
    await syncAzure(t.db, t.workspaceId, fakeAzure({resources: [sqlDatabase('sql-harbour-prod', 'ledger'), sqlDatabase('sql-harbour-dev', 'ledger')]}).send);
    const {unlinked} = (await getAzureConnection(t.db, t.workspaceId))!;
    expect(unlinked).toHaveLength(2);
    // The card keys and shows each row by kind, name and subscription only (AzureSection.tsx): the two rows are identical.
    const keys = new Set(unlinked.map((row) => JSON.stringify(row)));
    expect(keys.size).toBe(2);
  });
});
