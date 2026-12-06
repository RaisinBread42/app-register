import {randomBytes} from 'node:crypto';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {EntraSection} from '@/app/(register)/settings/EntraSection';
import type {EntraConnection} from '@/lib/ui/api-client';
import {APP_KIND, ENTRA_LOGIN_URL, MICROSOFT_GRAPH_URL, PERSON_STATUS, PLAN, PLAN_LIMIT_ERROR, PROPOSAL_DECISION, PROPOSAL_KIND, PROPOSAL_STATUS} from '@/lib/constants';
import {apps, entraApps, people, proposals, workspaces} from '@/lib/db/schema';
import {newId} from '@/lib/db/ids';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {OPERATOR_ACTOR} from './actor';
import {archiveApp, createApp} from './apps';
import {decideProposal, listChanges} from './change-log';
import {connectEntra, disconnectEntra, getEntraConnection, syncEntra} from './entra-sync';
import {createPerson} from './people';
import {setWorkspacePlan} from './plans';
import {CLIENT_ID, CLIENT_SECRET, FIGMA, fakeEntra, servicePrincipal, signIns, SLACK, TENANT_APPS, TENANT_ID} from './test/fake-entra';

vi.mock('@/app/(register)/actions', () => ({connectEntraAction: vi.fn(), disconnectEntraAction: vi.fn(), syncEntraAction: vi.fn()}));

/**
 * ADV87: adversarial tests for the [87] Microsoft Entra ID connector (PR #189). Fictional tenants, apps and people only;
 * every call goes to the fake Microsoft in ./test/fake-entra.
 */

const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NIGHT = new Date('2026-12-05T05:17:00Z');
const NEXT_NIGHT = new Date('2026-12-06T05:17:00Z');
const THIRD_NIGHT = new Date('2026-12-07T05:17:00Z');
const CREDENTIALS = {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET};
const OTHER_TENANT = '22222222-3333-4444-8555-666666666666';

describe('ADV87 Microsoft Entra ID connector, adversarial', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Morgan Admin', email: 'morgan@example.test'})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  const connected = () => connectEntra(t.db, t.workspaceId, CREDENTIALS, ACTOR);
  const figmaProposal = async () => (await listChanges(t.db, t.workspaceId, THIRD_NIGHT)).proposals.find((proposal) => proposal.subjectName === 'Figma')!;

  // AC3: "A new SaaS app becomes a proposal ('add to the register', with how many people use it)".
  it('ADV87-01 AC3: once sign-ins can be counted, the open proposal says how many people use the app (not "could not be counted")', async () => {
    await connected();
    // First night: the AuditLog permission (or the P1 licence) is not there yet, so nothing is counted.
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, [], {signInsStatus: 403}).send, NIGHT);
    // Next night the admin granted it: 14 people signed in to Figma, and the connector stored that count.
    const counted = await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NEXT_NIGHT);
    expect(counted).toMatchObject({isOk: true, isCounted: true});
    const [stored] = await t.db.select({people: entraApps.signedInPeople}).from(entraApps).where(eq_(FIGMA));
    expect(stored.people).toBe(14);
    // The proposal the person decides on still says nobody could be counted.
    expect((await figmaProposal()).subjectDetail).toBe('14 people signed in in the last 30 days');
  }, 60_000);

  it('ADV87-02 AC3: an open proposal shows the latest count, not the one from the night it was first proposed', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 3)).send, NIGHT);
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 40)).send, NEXT_NIGHT);
    const [stored] = await t.db.select({people: entraApps.signedInPeople}).from(entraApps).where(eq_(FIGMA));
    expect(stored.people).toBe(40);
    expect((await figmaProposal()).subjectDetail).toBe('40 people signed in in the last 30 days');
  }, 60_000);

  // [83] AC2: the free plan allows 10 active applications; accepting a new SaaS app adds one.
  it('ADV87-03 [83] free plan: accepting a new SaaS app at exactly 10 active applications is refused with plan-limit-apps and writes nothing; at 9 it is added', async () => {
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
    for (let n = 1; n <= 9; n += 1) {
      await createApp(t.db, t.workspaceId, {name: `Fictional App ${n}`, kind: APP_KIND.inHouse, ownerId});
    }
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NIGHT);
    const [figma, slack] = ['Figma', 'Slack'].map(async (name) => (await t.db.select().from(proposals)).find((row) => row.subjectName === name)!);
    // 9 + Figma = 10: allowed.
    expect(await decideProposal(t.db, t.workspaceId, (await figma).id, PROPOSAL_DECISION.accept, ACTOR, {ownerId})).toMatchObject({status: PROPOSAL_STATUS.accepted});
    // 10 + Slack = 11: refused, the proposal stays open, no app and no link written.
    const refused = await decideProposal(t.db, t.workspaceId, (await slack).id, PROPOSAL_DECISION.accept, ACTOR, {ownerId}).catch((error: unknown) => error);
    expect(refused).toMatchObject({code: PLAN_LIMIT_ERROR.apps});
    expect((await t.db.select().from(apps)).length).toBe(10);
    const [slackRow] = await t.db.select().from(proposals).where(eqSubject(SLACK));
    expect({status: slackRow.status, appId: slackRow.appId}).toEqual({status: PROPOSAL_STATUS.open, appId: null});
    const [slackApp] = await t.db.select().from(entraApps).where(eq_(SLACK));
    expect(slackApp.appId).toBeNull();
  }, 60_000);

  it('ADV87-04 ownerId must be an active person of this workspace: another workspace\'s person, a person who left, a non-uuid and a number are all refused', async () => {
    const elsewhere = newId();
    await t.db.insert(workspaces).values({id: elsewhere, name: 'ADV87 other', slug: `adv87-${elsewhere}`});
    const stranger = (await createPerson(t.db, elsewhere, {name: 'Robin Elsewhere', email: 'robin@example.test'})).id;
    const leaver = (await createPerson(t.db, t.workspaceId, {name: 'Casey Left', email: 'casey@example.test'})).id;
    await t.db.update(people).set({status: PERSON_STATUS.left, leftOn: '2026-12-01'}).where(eqPerson(leaver));
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NIGHT);
    const figma = (await t.db.select().from(proposals)).find((row) => row.subjectName === 'Figma')!;
    for (const bad of [stranger, leaver, stranger.toUpperCase(), 'not-a-uuid', 42, '']) {
      await expect(decideProposal(t.db, t.workspaceId, figma.id, PROPOSAL_DECISION.accept, ACTOR, {ownerId: bad}), String(bad)).rejects.toThrow();
    }
    expect(await t.db.select().from(apps)).toEqual([]);
    const [still] = await t.db.select().from(proposals).where(eqSubject(FIGMA));
    expect(still.status).toBe(PROPOSAL_STATUS.open);
  }, 60_000);

  it('ADV87-05 outbound calls: tricky paging links never reach a host other than Microsoft sign-in and Graph', async () => {
    await connected();
    const hostile = [
      'https://graph.microsoft.com@evil.example/v1.0/servicePrincipals?page=1',
      'https://graph.microsoft.com:443@evil.example/v1.0/servicePrincipals',
      'https://graph.microsoft.com.evil.example/v1.0/servicePrincipals',
      'http://graph.microsoft.com/v1.0/servicePrincipals',
      'HTTPS://evil.example/v1.0/servicePrincipals',
      '//evil.example/v1.0/servicePrincipals',
      'https://graph.microsoft.com/\\evil.example/v1.0',
      'https://graph.microsoft.com/%2F%2Fevil.example/v1.0',
      'https://graph.microsoft.com\t.evil.example/v1.0',
    ];
    for (const nextLink of hostile) {
      const microsoft = fakeEntra(TENANT_APPS, [], {nextLink});
      await syncEntra(t.db, t.workspaceId, microsoft.send, NIGHT);
      for (const call of microsoft.calls) {
        expect([new URL(ENTRA_LOGIN_URL).host, new URL(MICROSOFT_GRAPH_URL).host], nextLink).toContain(new URL(call.url).host);
      }
    }
  }, 60_000);

  it('ADV87-06 reconnecting to another tenant: before the new tenant is ever read, Settings says "not read yet", not the old tenant\'s read', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    await disconnectEntra(t.db, t.workspaceId, ACTOR);
    const view = await connectEntra(t.db, t.workspaceId, {...CREDENTIALS, tenantId: OTHER_TENANT}, ACTOR);
    // What the code does: the new connection reports the old tenant's last read and its 2 apps.
    expect({lastSuccessAt: view.lastSuccessAt, signInsCountedAt: view.signInsCountedAt, apps: view.apps}).toEqual({lastSuccessAt: null, signInsCountedAt: null, apps: 0});
  }, 60_000);

  it('ADV87-07 an app added by hand after it was proposed: the open "add it to the register?" question goes away once Entra links it', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NIGHT);
    await createApp(t.db, t.workspaceId, {name: 'Figma', kind: APP_KIND.saas, ownerId});
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NEXT_NIGHT);
    const [link] = await t.db.select({appId: entraApps.appId}).from(entraApps).where(eq_(FIGMA));
    expect(link.appId).not.toBeNull();
    // What the code does: Figma is in the register and linked, yet New this week still asks to add it.
    expect((await listChanges(t.db, t.workspaceId, NEXT_NIGHT)).proposals.filter((proposal) => proposal.kind === PROPOSAL_KIND.saasApp).map((proposal) => proposal.subjectName)).toEqual(['Slack']);
  }, 60_000);

  it('ADV87-08 more than the sign-in page limit: counts are "could not count", the earlier counts kept, never zero', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    // A fake whose sign-in pages never end.
    const endless = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('auditLogs/signIns')) {
        return Response.json({value: [], '@odata.nextLink': `${MICROSOFT_GRAPH_URL}/v1.0/auditLogs/signIns?$skiptoken=${Math.random()}`});
      }
      return fakeEntra(TENANT_APPS, []).send(input, init);
    }) as unknown as typeof fetch;
    const result = await syncEntra(t.db, t.workspaceId, endless, NEXT_NIGHT);
    expect(result).toMatchObject({isOk: true, isCounted: false, error: expect.stringMatching(/more than 200 pages/)});
    const [figma] = await t.db.select({people: entraApps.signedInPeople}).from(entraApps).where(eq_(FIGMA));
    expect(figma.people).toBe(14);
  }, 60_000);

  it('ADV87-14 an accepted app later archived and added again by hand: its sign-in counts go to the active app, not the archived one', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    const figma = (await t.db.select().from(proposals)).find((row) => row.subjectName === 'Figma')!;
    const first = (await decideProposal(t.db, t.workspaceId, figma.id, PROPOSAL_DECISION.accept, ACTOR, {ownerId})).app!;
    await archiveApp(t.db, t.workspaceId, first.id, ACTOR);
    const again = await createApp(t.db, t.workspaceId, {name: 'Figma', kind: APP_KIND.saas, ownerId});
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 20)).send, NEXT_NIGHT);
    const [link] = await t.db.select({appId: entraApps.appId}).from(entraApps).where(eq_(FIGMA));
    // What the code does: the link stays on the archived app, so the 14 → 20 fact is recorded where New this week never shows it.
    expect(link.appId).toBe(again.id);
    expect((await listChanges(t.db, t.workspaceId, NEXT_NIGHT)).facts.map((fact) => `${fact.app.name} ${fact.fromValue}→${fact.toValue}`)).toEqual(['Figma 14→20']);
  }, 60_000);

  it('ADV87-17 replacing the secret of a failing connection does not turn Settings to "Up to date" before any read has worked', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, signIns(FIGMA, 14)).send, NIGHT);
    // The secret expired: the next night's read is refused, and Settings says Failing.
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, [], {tokenStatus: 401}).send, NEXT_NIGHT);
    // The admin pastes a new secret (a mistyped one, say). Nothing has been read with it yet.
    const view = await connectEntra(t.db, t.workspaceId, {...CREDENTIALS, clientSecret: 'Fake~Secret.Value_mistyped0123456789ABCD'}, ACTOR);
    const asJson = JSON.parse(JSON.stringify(view)) as EntraConnection;
    const html = renderToStaticMarkup(createElement(EntraSection, {connection: asJson, isKeySet: true, keys: {connect: 'k1', disconnect: 'k2'}}));
    expect(html).not.toContain('Up to date');
  }, 60_000);

  it('ADV87-09 an ignored new SaaS app is never proposed again, even after its name changes in Entra', async () => {
    await connected();
    await syncEntra(t.db, t.workspaceId, fakeEntra(TENANT_APPS, []).send, NIGHT);
    const figma = (await t.db.select().from(proposals)).find((row) => row.subjectName === 'Figma')!;
    await decideProposal(t.db, t.workspaceId, figma.id, PROPOSAL_DECISION.ignore, ACTOR);
    await syncEntra(t.db, t.workspaceId, fakeEntra([servicePrincipal(FIGMA, 'Figma Enterprise'), servicePrincipal(SLACK, 'Slack')], []).send, NEXT_NIGHT);
    expect((await t.db.select().from(proposals).where(eqSubject(FIGMA))).length).toBe(1);
  }, 60_000);
});

// Small where-helpers, kept local so the tests read as the rules they check.
import {eq} from 'drizzle-orm';
function eq_(entraAppId: string) {
  return eq(entraApps.entraAppId, entraAppId);
}
function eqSubject(entraAppId: string) {
  return eq(proposals.subjectKey, entraAppId);
}
function eqPerson(id: string) {
  return eq(people.id, id);
}
