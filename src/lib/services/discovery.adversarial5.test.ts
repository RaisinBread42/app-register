import {randomBytes} from 'node:crypto';
import {and, eq, isNull} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, CANDIDATE_LEFT_OUT_REASON, PROPOSAL_DECISION, SOURCE_PROVIDER} from '@/lib/constants';
import {appRepositories, apps, azureResources} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {connectAzure} from './azure-sync';
import {decideProposal} from './change-log';
import {addCandidates, findApplications, getDiscovery, linkCandidate} from './discovery';
import {connectEntra, syncEntra} from './entra-sync';
import {createPerson} from './people';
import {addCredential} from './source-sync';
import {fakeAzure, FAKE_CLIENT, FAKE_SECRET, FAKE_TENANT, siteRow} from './test/fake-azure';
import {fakeCodeHosts} from './test/fake-code-hosts';
import {CLIENT_ID, CLIENT_SECRET, fakeEntra, servicePrincipal, TENANT_ID} from './test/fake-entra';

/**
 * [84] Adversarial, fifth round: only what round 4 changed (same-name rows refused with advice naming the app, SaaS rows
 * by [87]'s exact name, repositories offered whatever their name). Fictional organisations, tenants and people only.
 */
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const TOKEN = 'azdo_pat_fictional_0123456789abcdef';
const HUBSPOT = 'aaaaaaaa-0000-4000-8000-0000000000a1';
const HUB_SPOT = 'aaaaaaaa-0000-4000-8000-0000000000a2';

describe('[84] adversarial 5: same-name rows and their advice', () => {
  let t: TestDb;
  let priya: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    priya = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  /** ADV84B-01's setup: "portal" in two projects of one Azure DevOps organisation; Alpha's is added, so "portal" holds it. */
  async function portalWithAlpha() {
    const credentials: Record<string, string> = {};
    for (const project of ['Alpha', 'Beta']) {
      credentials[project] = (await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: `Contoso ${project}`, token: TOKEN, organization: 'contoso', project}, ACTOR)).id;
    }
    await findApplications(t.db, t.workspaceId, fakeCodeHosts([{name: 'portal', author: 'priya@example.test', dependencies: {express: '^5.0.0'}}]).send, NOW);
    const {candidates} = await getDiscovery(t.db, t.workspaceId);
    const alpha = candidates.find((row) => row.location === 'contoso / Alpha')!;
    const beta = candidates.find((row) => row.location === 'contoso / Beta')!;
    const {appIds} = await addCandidates(t.db, t.workspaceId, {items: [{id: alpha.id, ownerId: priya}]}, ACTOR);
    return {portal: appIds[0], beta};
  }

  /** Where each "portal" repository is: linked to an app (by project), or still waiting in the review. */
  async function whereRepositories() {
    const linked = await t.db.select({project: appRepositories.project}).from(appRepositories).where(eq(appRepositories.workspaceId, t.workspaceId));
    const inReview = (await getDiscovery(t.db, t.workspaceId)).candidates.map((row) => row.location);
    return {linked: linked.map((row) => row.project).sort(), inReview};
  }

  // Changed by the lead's decision (round 5): the advice never tells anyone to unlink. The row says the app already has a
  // repository linked, offers no Link, and the Link route refuses it too; Alpha's repository stays linked.
  it('ADV84E-01 a refused repository whose app already holds one: no advice to unlink, no Link to it, and no repository is dropped from the register', async () => {
    const {portal, beta} = await portalWithAlpha();
    const refused = await addCandidates(t.db, t.workspaceId, {items: [{id: beta.id, ownerId: priya}]}, ACTOR).then(() => null, (error: Error) => error.message);
    expect(refused).toBe('portal already has a repository linked: untick this row.');
    const row = (await getDiscovery(t.db, t.workspaceId)).candidates.find((candidate) => candidate.id === beta.id)!;
    expect({leftOut: row.leftOutReason, app: row.registerApp?.name}).toEqual({leftOut: CANDIDATE_LEFT_OUT_REASON.appHasRepository, app: 'portal'});

    const linked = await linkCandidate(t.db, t.workspaceId, beta.id, {appId: portal}, ACTOR).then(() => null, (error: Error) => error.message);
    expect(linked).toBe('portal already has a repository linked');
    expect(await whereRepositories()).toEqual({linked: ['Alpha'], inReview: ['contoso / Beta']});

    // Round 6 (lead's decision 3): the row's Ignore (the decision route's ignore) takes it off the review; Alpha stays.
    await decideProposal(t.db, t.workspaceId, beta.id, PROPOSAL_DECISION.ignore, ACTOR);
    expect(await whereRepositories()).toEqual({linked: ['Alpha'], inReview: []});
  });

  it('ADV84E-02 accepting a same-name repository through the decision route (POST /api/proposals/:id/decision): refused like the bulk add, never joined to the app and left unlinked', async () => {
    const {portal, beta} = await portalWithAlpha();

    const accepted = await decideProposal(t.db, t.workspaceId, beta.id, PROPOSAL_DECISION.accept, ACTOR, {ownerId: priya}).then(
      (proposal) => ({joined: proposal.app?.id === portal, status: proposal.status}),
      (error: Error) => error.message,
    );
    const where = await whereRepositories();
    // Round 2's decision, kept in round 4: "never joined to that app and silently left unlinked". The text is round 5's.
    expect({accepted, ...where}).toEqual({
      accepted: 'portal already has a repository linked: untick this row.',
      linked: ['Alpha'],
      inReview: ['contoso / Beta'],
    });
  });

  // Changed by the lead's decision (round 5): the advice is the review's own "Link to ‹App›", which links the whole group,
  // so Settings' list of 20 unlinked resources is no longer where the Admin is sent.
  it('ADV84E-03 a refused Azure group in a subscription with more than 20 unlinked resources: Link to its app, from the review, links every resource', async () => {
    await connectAzure(t.db, t.workspaceId, {tenantId: FAKE_TENANT, clientId: FAKE_CLIENT, clientSecret: FAKE_SECRET}, ACTOR);
    // 21 other applications' resources, each its own group, whose names sort before "app-web-portal-prod".
    const others = Array.from({length: 21}, (_, index) => siteRow(`app-billing${String(index + 10)}-prod`, {group: 'rg-tools'}));
    await findApplications(t.db, t.workspaceId, fakeAzure({resources: [...others, siteRow('app-web-portal-prod', {group: 'rg-web'})]}).send, NOW);
    // Someone adds "Web Portal" by hand after the find.
    const webPortal = await createApp(t.db, t.workspaceId, {name: 'Web Portal', kind: APP_KIND.inHouse, ownerId: priya});
    const group = (await getDiscovery(t.db, t.workspaceId)).candidates.find((row) => row.name === 'web-portal')!;
    expect({leftOut: group.leftOutReason, app: group.registerApp}).toEqual({leftOut: CANDIDATE_LEFT_OUT_REASON.inRegister, app: {id: webPortal.id, name: 'Web Portal'}});

    const refused = await addCandidates(t.db, t.workspaceId, {items: [{id: group.id, ownerId: priya}]}, ACTOR).then(() => null, (error: Error) => error.message);
    expect(refused).toBe("'web-portal': Web Portal already has this name: untick this row and use Link to Web Portal.");

    // The advice, followed: Link to Web Portal on the row.
    await linkCandidate(t.db, t.workspaceId, group.id, {appId: webPortal.id}, ACTOR);
    const [resource] = await t.db.select({appId: azureResources.appId}).from(azureResources).where(and(eq(azureResources.workspaceId, t.workspaceId), eq(azureResources.name, 'app-web-portal-prod')));
    const names = (await getDiscovery(t.db, t.workspaceId)).candidates.map((row) => row.name);
    expect({linkedTo: resource.appId, stillInReview: names.includes('web-portal'), others: names.length}).toEqual({linkedTo: webPortal.id, stillInReview: false, others: 21});
  });

  it('ADV84E-04 two SaaS rows "HubSpot" and "Hub Spot" (two enterprise apps): ticking both is no stricter than adding them one after the other', async () => {
    await connectEntra(t.db, t.workspaceId, {tenantId: TENANT_ID, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}, ACTOR);
    await syncEntra(t.db, t.workspaceId, fakeEntra([servicePrincipal(HUBSPOT, 'HubSpot'), servicePrincipal(HUB_SPOT, 'Hub Spot')], []).send, NOW);
    const items = (await getDiscovery(t.db, t.workspaceId)).candidates.map((row) => ({id: row.id, ownerId: priya}));
    expect(items).toHaveLength(2);

    // Round 4 (decision 4): a SaaS row matches the register by [87]'s exact name, so one after the other both are added
    // ("HubSpot" is not "Hub Spot"; ADV84D-01 expects exactly that).
    const together = await addCandidates(t.db, t.workspaceId, {items}, ACTOR).then(
      ({appIds}) => appIds.length,
      (error: Error) => error.message,
    );
    const active = await t.db.select({name: apps.name}).from(apps).where(and(eq(apps.workspaceId, t.workspaceId), isNull(apps.archivedAt)));
    expect({together, apps: active.map((app) => app.name).sort()}).toEqual({together: 2, apps: ['Hub Spot', 'HubSpot']});
  });
});
