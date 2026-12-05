import {randomBytes} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {DISCOVERY_MAX_REPOSITORIES, GITHUB_API_URL, LEFT_OUT_REASON, SOURCE_PROVIDER} from '@/lib/constants';
import {appRepositories, apps} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addCandidates, findApplications, getDiscovery} from './discovery';
import {createPerson} from './people';
import {addCredential} from './source-sync';
import {fakeCodeHosts, type FakeRepository} from './test/fake-code-hosts';

/**
 * [84] Adversarial: "Find my applications" and "Add N applications" against fake code hosts (PGlite). Fictional data only.
 * Expected values come from the acceptance criteria of issue #161 and the builder's stated decisions:
 * - AC3: obvious non-apps (archived or fork repositories, test repositories) start unticked with a reason;
 *   "Add N applications" adds them in one go.
 * - "Only the first 100 repositories per organisation or project are read" (DISCOVERY_MAX_REPOSITORIES: "Most
 *   repositories one organisation or project is read for").
 */

const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const TOKEN = 'github_pat_fictional_0123456789abcdef';

describe('[84] adversarial: find and add', () => {
  let t: TestDb;
  let priya: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    priya = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  const connectAzure = () => addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Contoso', token: TOKEN, organization: 'contoso', project: 'Portal'}, ACTOR);
  const connectGitHub = (organization: string) => addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.github, label: organization, token: TOKEN, organization}, ACTOR);

  it('ADV84-05 an Azure DevOps project with 150 repositories is read for at most the first 100, as a GitHub organisation is', async () => {
    await connectAzure();
    const many: FakeRepository[] = Array.from({length: 150}, (_, index) => ({name: `service-${String(index).padStart(3, '0')}`, author: null, dependencies: null}));
    const [outcome] = await findApplications(t.db, t.workspaceId, fakeCodeHosts(many).send, NOW);
    const {candidates} = await getDiscovery(t.db, t.workspaceId);
    expect({found: outcome.found, candidates: candidates.length}).toEqual({found: DISCOVERY_MAX_REPOSITORIES, candidates: DISCOVERY_MAX_REPOSITORIES});
  }, 120_000);

  it('ADV84-06 AC3: an Azure DevOps test repository named with spaces ("Portal Tests", a name Azure DevOps allows) starts unticked with the test reason', async () => {
    await connectAzure();
    await findApplications(t.db, t.workspaceId, fakeCodeHosts([{name: 'Portal Tests', author: null, dependencies: null}, {name: 'Portal.Tests', author: null, dependencies: null}]).send, NOW);
    const {candidates} = await getDiscovery(t.db, t.workspaceId);
    expect(candidates.map((row) => [row.name, row.leftOutReason]).sort()).toEqual([
      ['Portal Tests', LEFT_OUT_REASON.test],
      ['Portal.Tests', LEFT_OUT_REASON.test],
    ]);
  });

  // Expected value changed to the lead's decision (5 Dec): two ticked rows of one name are refused, all or nothing, naming them.
  it('ADV84-07 AC3: two repositories of the same name in two connected organisations, both ticked: the add refuses, adds nothing, and names the clash; "Found in" tells them apart', async () => {
    await connectGitHub('harbour-digital');
    await connectGitHub('fabrikam-labs');
    await findApplications(t.db, t.workspaceId, fakeCodeHosts([{name: 'portal', author: 'priya@example.test', dependencies: {react: '^19.0.0'}}]).send, NOW);
    const {candidates} = await getDiscovery(t.db, t.workspaceId);
    expect(candidates.map((row) => [row.name, row.location]).sort()).toEqual([
      ['portal', 'fabrikam-labs'],
      ['portal', 'harbour-digital'],
    ]);
    const refused = await addCandidates(t.db, t.workspaceId, {items: candidates.map((row) => ({id: row.id}))}, ACTOR).then(
      () => null,
      (error: Error) => error.message,
    );
    const added = await t.db.select({id: apps.id}).from(apps);
    const linked = await t.db.select({owner: appRepositories.owner}).from(appRepositories);
    expect({refused, apps: added.length, linked: linked.length}).toEqual({
      // The lead's decision (round 2): advice a person can follow, since an app holds one repository.
      refused: "Two ticked rows are both named 'portal'. Untick one. To monitor this repository too, add an application with another name from Applications and link this repository to it.",
      apps: 0,
      linked: 0,
    });
  }, 60_000);

  it('ADV84-08 a disabled GitHub repository starts unticked, as the code says ("Archived (or disabled) ... starts unticked") and as a disabled Azure DevOps one does', async () => {
    await connectGitHub('harbour-digital');
    const hosts = fakeCodeHosts([{name: 'legacy-billing', author: null, dependencies: null}]);
    // GitHub's list answers `disabled: true` for a repository GitHub has disabled; the rest is the shared fake.
    const send = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.origin === GITHUB_API_URL && /^\/orgs\/[^/]+\/repos$/.test(url.pathname)) {
        return Response.json([{name: 'legacy-billing', description: null, archived: false, disabled: true, fork: false, default_branch: 'main'}]);
      }
      return hosts.send(input, init);
    }) as typeof fetch;
    await findApplications(t.db, t.workspaceId, send, NOW);
    const [row] = (await getDiscovery(t.db, t.workspaceId)).candidates;
    expect(row.leftOutReason).not.toBeNull();
  });

  it('ADV84-09 edge: an explicit empty ownerId on a row that has a guessed owner adds with the guess (ownerId defaults to the guessed owner)', async () => {
    await connectGitHub('harbour-digital');
    await findApplications(t.db, t.workspaceId, fakeCodeHosts([{name: 'quay-tracker', author: 'priya@example.test', dependencies: null}]).send, NOW);
    const [row] = (await getDiscovery(t.db, t.workspaceId)).candidates;
    expect(row.guessedOwner?.id).toBe(priya);
    const outcome = await addCandidates(t.db, t.workspaceId, {items: [{id: row.id, ownerId: ''}]}, ACTOR).then(
      (result) => ({added: result.counts.added, error: null}),
      (error: Error) => ({added: 0, error: error.message}),
    );
    expect(outcome).toEqual({added: 1, error: null});
  });
});
