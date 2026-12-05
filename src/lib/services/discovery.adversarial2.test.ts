import {randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {SOURCE_PROVIDER} from '@/lib/constants';
import {appRepositories, apps} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addCandidates, findApplications, getDiscovery} from './discovery';
import {createPerson} from './people';
import {addCredential} from './source-sync';
import {fakeCodeHosts} from './test/fake-code-hosts';

/**
 * [84] Adversarial, second round: code the first round never saw (the review fixes and the Azure candidates).
 * Fictional organisations, projects, repositories and people only.
 */
const ACTOR = {name: 'Morgan Admin', keyId: null, userId: null};
const NOW = new Date('2026-12-05T09:00:00Z');
const TOKEN = 'azdo_pat_fictional_0123456789abcdef';

describe('[84] adversarial 2: find and add', () => {
  let t: TestDb;
  let priya: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    priya = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });

  afterEach(() => vi.unstubAllEnvs());

  it('ADV84B-01 an app added without its repository is reported, never silent: also when the repository it joined has the same name in another project of the same Azure DevOps organisation', async () => {
    // Two projects of one Azure DevOps organisation, each with a repository called "portal" (Azure DevOps allows this).
    for (const project of ['Alpha', 'Beta']) {
      await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: `Contoso ${project}`, token: TOKEN, organization: 'contoso', project}, ACTOR);
    }
    await findApplications(t.db, t.workspaceId, fakeCodeHosts([{name: 'portal', author: 'priya@example.test', dependencies: {express: '^5.0.0'}}]).send, NOW);
    const {candidates} = await getDiscovery(t.db, t.workspaceId);
    const alpha = candidates.find((row) => row.location === 'contoso / Alpha')!;
    const beta = candidates.find((row) => row.location === 'contoso / Beta')!;
    expect([alpha.name, beta.name]).toEqual(['portal', 'portal']);

    // Ticking both is refused: the Admin adds Alpha's, later ticks Beta's.
    await addCandidates(t.db, t.workspaceId, {items: [{id: alpha.id, ownerId: priya}]}, ACTOR);
    const second = await addCandidates(t.db, t.workspaceId, {items: [{id: beta.id, ownerId: priya}]}, ACTOR).then(
      () => null,
      (error: Error) => error.message,
    );

    // The lead's decision (round 2, changed from "reported in withoutRepository"): a row named like an active application
    // is refused, all or nothing, with advice that can be followed; never joined to that app and silently left unlinked.
    expect(second).toBe(
      "An application named 'portal' already exists. Untick this row. To monitor this repository too, add an application with another name from Applications and link this repository to it.",
    );
    const links = await t.db.select({project: appRepositories.project}).from(appRepositories).innerJoin(apps, eq(apps.id, appRepositories.appId)).where(eq(apps.name, 'portal'));
    expect(links).toEqual([{project: 'Alpha'}]);
    // Beta's repository is still waiting in the review, to be added under another name.
    expect((await getDiscovery(t.db, t.workspaceId)).candidates.map((row) => row.location)).toEqual(['contoso / Beta']);
  });
});
