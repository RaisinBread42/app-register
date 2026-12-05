import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  AUDIT_ACTION,
  CHANGE_KIND,
  ENTRA_LOGIN_URL,
  ENTRA_MAX_APP_PAGES,
  MICROSOFT_GRAPH_URL,
  PROPOSAL_DECISION,
  PROPOSAL_KIND,
  PROPOSAL_STATUS,
  SYNC_SOURCE,
} from '@/lib/constants';
import {apps, auditEvents, changeLogEntries, entraApps, entraConnections, proposals, users} from '@/lib/db/schema';
import {newId} from '@/lib/db/ids';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {decideProposal, listChanges} from './change-log';
import {connectEntra, disconnectEntra, getEntraConnection, syncEntra} from './entra-sync';
import {createPerson} from './people';
import {CLIENT_ID, CLIENT_SECRET, FIGMA, fakeEntra, servicePrincipal, signIns, SLACK, TENANT_APPS, TENANT_ID} from './test/fake-entra';

/** [87] The Microsoft Entra ID connector against a fake Microsoft: credentials, the nightly read, proposals, facts. Fictional data only. */

const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NIGHT = new Date('2026-12-05T05:17:00Z');
const NEXT_NIGHT = new Date('2026-12-06T05:17:00Z');
const CREDENTIALS = {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET};

describe('[87] Microsoft Entra ID connector', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Morgan Admin', email: 'morgan@example.test'})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  const connected = () => connectEntra(t.db, t.workspaceId, CREDENTIALS, ACTOR);
  /** Every text value stored anywhere in the workspace's tables, for what must never be stored. */
  const everythingStored = async () => JSON.stringify((await t.client.query(`select * from entra_apps`)).rows) + JSON.stringify((await t.client.query(`select * from entra_connections`)).rows) + JSON.stringify((await t.client.query(`select * from proposals`)).rows) + JSON.stringify((await t.client.query(`select * from change_log_entries`)).rows) + JSON.stringify((await t.client.query(`select * from audit_events`)).rows);

  it('AC1: an Admin connects an app registration; the client secret is stored only encrypted, shown by its last four characters, and never logged', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const view = await connected();
    expect(view).toMatchObject({tenantId: TENANT_ID, clientId: CLIENT_ID, hint: 'WXYZ', isConnected: true, lastSuccessAt: null});
    expect(JSON.stringify(view)).not.toContain(CLIENT_SECRET);
    const [row] = await t.db.select().from(entraConnections);
    expect(JSON.stringify(row)).not.toContain(CLIENT_SECRET);
    const [event] = await t.db.select().from(auditEvents);
    expect(event).toMatchObject({action: AUDIT_ACTION.sourceCredentialChanged, toValue: 'connected', actor: 'Morgan Admin'});

    const microsoft = fakeEntra(TENANT_APPS, []);
    await syncEntra(t.db, t.workspaceId, microsoft.send, NIGHT);
    // The secret is sent only to Microsoft's sign-in host, in the token request.
    expect(microsoft.calls.filter((call) => new URLSearchParams(call.body).get('client_secret') === CLIENT_SECRET || call.url.includes(CLIENT_SECRET) || JSON.stringify(call.headers).includes(CLIENT_SECRET)).map((call) => call.url)).toEqual([`${ENTRA_LOGIN_URL}/${TENANT_ID}/oauth2/v2.0/token`]);
    expect(logs.flatMap((spy) => spy.mock.calls).flat().join(' ')).not.toContain(CLIENT_SECRET);
    await expect(connectEntra(t.db, t.workspaceId, {...CREDENTIALS, tenantId: 'contoso.example'}, ACTOR)).rejects.toThrow(/tenantId/);
    await expect(connectEntra(t.db, t.workspaceId, {...CREDENTIALS, clientSecret: 'short'}, ACTOR)).rejects.toThrow(/clientSecret/);
  }, 60_000);

  it('AC2: the nightly read lists the enterprise applications and counts the people who signed in in the last 30 days, without Microsoft first-party apps; read-only and only on Microsoft hosts', async () => {
    await connected();
    const microsoft = fakeEntra(TENANT_APPS, [...signIns(FIGMA, 14), ...signIns(SLACK, 3, 100)]);
    expect(await syncEntra(t.db, t.workspaceId, microsoft.send, NIGHT)).toEqual({isOk: true, apps: 2, proposed: 2, facts: 0, isCounted: true, error: null});
    const listed = await t.db.select({name: entraApps.name, people: entraApps.signedInPeople}).from(entraApps).orderBy(entraApps.name);
    expect(listed).toEqual([
      {name: 'Figma', people: 14},
      {name: 'Slack', people: 3},
    ]);
    expect(microsoft.calls.map((call) => `${call.method} ${new URL(call.url).origin}${new URL(call.url).pathname}`)).toEqual([
      `POST ${ENTRA_LOGIN_URL}/${TENANT_ID}/oauth2/v2.0/token`,
      `GET ${MICROSOFT_GRAPH_URL}/v1.0/servicePrincipals`,
      `GET ${MICROSOFT_GRAPH_URL}/v1.0/auditLogs/signIns`,
    ]);
    const signInQuery = new URL(microsoft.calls[2].url).searchParams.get('$filter');
    expect(signInQuery).toBe('createdDateTime ge 2026-11-05T05:17:00.000Z and status/errorCode eq 0');
    expect(await getEntraConnection(t.db, t.workspaceId)).toMatchObject({lastSuccessAt: NIGHT, signInsCountedAt: NIGHT, lastError: null, apps: 2, appsInRegister: 0});
  }, 60_000);

  it('AC3: a new SaaS app becomes a proposal with how many people use it; accepting adds it to the register; a changed count is then a fact', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    const changes = await listChanges(t.db, t.workspaceId, NIGHT);
    const figma = changes.proposals.find((proposal) => proposal.subjectName === 'Figma')!;
    expect(figma).toMatchObject({app: null, source: SYNC_SOURCE.entraId, sourceLabel: 'Microsoft Entra ID', kind: PROPOSAL_KIND.saasApp, subjectDetail: '14 people signed in in the last 30 days', status: PROPOSAL_STATUS.open});

    const accepted = await decideProposal(t.db, t.workspaceId, figma.id, PROPOSAL_DECISION.accept, ACTOR, {ownerId});
    const [app] = await t.db.select().from(apps);
    expect(app).toMatchObject({name: 'Figma', kind: APP_KIND.saas, ownerId});
    expect(accepted).toMatchObject({app: {id: app.id, name: 'Figma'}, status: PROPOSAL_STATUS.accepted, decidedBy: 'Morgan Admin'});

    // The next night 17 people signed in: a fact on Figma, nothing to decide; Slack (not in the register) gets none.
    const next = await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, [...signIns(FIGMA, 17), ...signIns(SLACK, 2)]).send, NEXT_NIGHT);
    expect(next).toMatchObject({proposed: 0, facts: 1});
    expect(await t.db.select({appId: changeLogEntries.appId, kind: changeLogEntries.kind, subject: changeLogEntries.subject, from: changeLogEntries.fromValue, to: changeLogEntries.toValue}).from(changeLogEntries)).toEqual([
      {appId: app.id, kind: CHANGE_KIND.signInPeopleChanged, subject: 'Figma', from: '14', to: '17'},
    ]);
    // The same count again records nothing.
    expect(await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 17)).send, NEXT_NIGHT)).toMatchObject({facts: 0});
  }, 60_000);

  it('AC4: the register stores counts only: no user id, name or email of anyone who signed in', async () => {
    await connected();
    const seen = signIns(FIGMA, 3);
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, seen).send, NIGHT);
    const stored = await everythingStored();
    for (const signIn of seen) {
      expect(stored).not.toContain(signIn.userId);
      expect(stored).not.toContain(signIn.userPrincipalName);
      expect(stored).not.toContain(signIn.userDisplayName);
    }
    expect(Object.keys(entraApps)).not.toEqual(expect.arrayContaining(['userId']));
  }, 60_000);

  it('a failed read shows as stale and changes nothing: no proposal, the counts kept, never "nothing found"', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    const before = await t.db.select().from(entraApps).orderBy(entraApps.name);

    const refused = await syncEntra(t.db, t.workspaceId, fakeEntra([servicePrincipal('aaaaaaaa-0000-4000-8000-0000000000ff', 'Miro')], [], {tokenStatus: 401}).send, NEXT_NIGHT);
    expect(refused).toMatchObject({isOk: false, apps: null, error: expect.stringMatching(/refused the app registration \(401\)/)});
    expect(refused!.error).not.toContain(CLIENT_ID);
    const down = await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, [], {appsStatus: 503}).send, NEXT_NIGHT);
    expect(down).toMatchObject({isOk: false, error: 'Microsoft Graph answered 503 when listing enterprise applications'});
    expect(await t.db.select().from(entraApps).orderBy(entraApps.name)).toEqual(before);
    expect((await t.db.select().from(proposals)).map((row) => row.subjectName).sort()).toEqual(['Figma', 'Slack']);
    expect(await getEntraConnection(t.db, t.workspaceId)).toMatchObject({lastAttemptAt: NEXT_NIGHT, lastSuccessAt: NIGHT, lastError: 'Microsoft Graph answered 503 when listing enterprise applications'});
  }, 60_000);

  it('where sign-ins are not permitted the apps are still listed: the counts say "could not count", are never zero, and earlier counts are kept', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    const result = await syncEntra(t.db, t.workspaceId, fakeEntra([...TENANT_APPS, servicePrincipal('aaaaaaaa-0000-4000-8000-0000000000ff', 'Miro')], [], {signInsStatus: 403}).send, NEXT_NIGHT);
    expect(result).toMatchObject({isOk: true, apps: 3, proposed: 1, isCounted: false, error: expect.stringMatching(/AuditLog\.Read\.All/)});
    const listed = await t.db.select({name: entraApps.name, people: entraApps.signedInPeople}).from(entraApps).orderBy(entraApps.name);
    expect(listed).toEqual([
      {name: 'Figma', people: 14},
      {name: 'Miro', people: null},
      {name: 'Slack', people: 0},
    ]);
    const miro = (await t.db.select().from(proposals)).find((row) => row.subjectName === 'Miro');
    expect(miro?.subjectDetail).toBeNull();
    expect(await getEntraConnection(t.db, t.workspaceId)).toMatchObject({lastSuccessAt: NEXT_NIGHT, signInsCountedAt: NIGHT, signInsError: expect.stringMatching(/AuditLog\.Read\.All/)});
  }, 60_000);

  it('an app already in the register by name is linked, not proposed; an ignored one is never proposed again', async () => {
    await createApp(t.db, t.workspaceId, {name: 'slack', kind: APP_KIND.saas, ownerId});
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NIGHT);
    const [figma] = await t.db.select().from(proposals);
    expect(figma.subjectName).toBe('Figma');
    expect((await getEntraConnection(t.db, t.workspaceId))?.appsInRegister).toBe(1);
    await decideProposal(t.db, t.workspaceId, figma.id, PROPOSAL_DECISION.ignore, ACTOR);
    expect(await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NEXT_NIGHT)).toMatchObject({proposed: 0});
    expect((await listChanges(t.db, t.workspaceId, NEXT_NIGHT)).proposals).toEqual([]);
  }, 60_000);

  it('accepting without an owner takes the person with the decider’s email, or asks who owns it', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NIGHT);
    const [figma] = (await t.db.select().from(proposals)).filter((row) => row.subjectName === 'Figma');
    await expect(decideProposal(t.db, t.workspaceId, figma.id, PROPOSAL_DECISION.accept, ACTOR)).rejects.toThrow(/Say who owns Figma/);
    const userId = newId();
    await t.db.insert(users).values({id: userId, name: 'Morgan Admin', email: 'morgan@example.test', passwordHash: 'not-a-real-hash'});
    await decideProposal(t.db, t.workspaceId, figma.id, PROPOSAL_DECISION.accept, {...ACTOR, userId});
    expect(await t.db.select({name: apps.name, ownerId: apps.ownerId}).from(apps)).toEqual([{name: 'Figma', ownerId}]);
  }, 60_000);

  it('security: a paging link to another host is not followed, a list over the page limit is refused whole, and names are cleaned', async () => {
    await connected();
    const elsewhere = fakeEntra(TENANT_APPS, [], {nextLink: 'https://graph.microsoft.com.evil.example/v1.0/servicePrincipals?page=1'});
    expect(await syncEntra(t.db, t.workspaceId, elsewhere.send, NIGHT)).toMatchObject({isOk: false, error: expect.stringMatching(/another host/)});
    expect(elsewhere.calls.some((call) => call.url.includes('evil'))).toBe(false);

    const endless = fakeEntra(Array.from({length: ENTRA_MAX_APP_PAGES + 1}, (_, index) => servicePrincipal(`dddddddd-0000-4000-8000-${String(index).padStart(12, '0')}`, `App ${index}`)), [], {appPages: ENTRA_MAX_APP_PAGES + 1});
    expect(await syncEntra(t.db, t.workspaceId, endless.send, NIGHT)).toMatchObject({isOk: false, error: expect.stringMatching(/more than 20 pages/)});
    expect(await t.db.select().from(entraApps)).toEqual([]);

    await syncEntra(t.db, t.workspaceId, fakeEntra([servicePrincipal(FIGMA, 'Fig\u0000ma\n<b>Pro</b>'), servicePrincipal('not-a-guid', 'Bad id')], []).send, NIGHT);
    expect(await t.db.select({name: entraApps.name, id: entraApps.entraAppId}).from(entraApps)).toEqual([{name: 'Fig ma <b>Pro</b>', id: FIGMA}]);
  }, 60_000);

  it('disconnecting wipes the secret for good and stops every read; what was read stays', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NIGHT);
    expect(await disconnectEntra(t.db, t.workspaceId, ACTOR)).toMatchObject({isConnected: false, apps: 2});
    const [row] = await t.db.select().from(entraConnections);
    expect({ciphertext: row.secretCiphertext, iv: row.secretIv, tag: row.secretTag}).toEqual({ciphertext: '', iv: '', tag: ''});
    const microsoft = fakeEntra(TENANT_APPS, []);
    expect(await syncEntra(t.db, t.workspaceId, microsoft.send, NEXT_NIGHT)).toBeNull();
    expect(microsoft.calls).toEqual([]);
  }, 60_000);
});
