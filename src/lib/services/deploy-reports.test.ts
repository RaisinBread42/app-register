import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  ADVISORY_SEVERITY,
  ADVISORY_SOURCE,
  APP_KIND,
  CHANGE_KIND,
  DEPENDENCY_SOURCE,
  DEPLOY_REPORT_MAX_PACKAGES,
  GITHUB_API_URL,
  PROPOSAL_DECISION,
  PROPOSAL_STATUS,
  SYNC_SOURCE,
} from '@/lib/constants';
import {appDependencies, appNoticeMatches, changeLogEntries, deployReports, proposals} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {decideProposal, listChanges} from './change-log';
import {replaceAdvisories} from './dependency-advisories';
import {receiveDeployReport} from './deploy-reports';
import {syncAppNotices} from './notices';
import {createPerson} from './people';
import {listRelationships} from './relationships';
import {addCredential, linkRepository, syncRepository} from './source-sync';

/** [85] The sync engine: deploy reports compared with an app's packages, facts in the change log, proposals. Fictional data only. */

const ACTOR = {name: 'Avery Quinn', keyId: null, userId: null};
const NOW = new Date('2026-12-04T10:00:00Z');
const npm = (name: string, version: string) => ({ecosystem: 'npm', name, version});
const report = (buildId: string, packages: unknown[]) => ({buildId, environment: 'production', commit: '9f2c4e1', packages});

describe('[85] sync engine', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
  });

  const packagesNow = async () =>
    (await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies).where(eq(appDependencies.appId, appId))).sort((a, b) => a.name.localeCompare(b.name));
  const factsOf = async (buildId: string) =>
    (await t.db.select({kind: changeLogEntries.kind, subject: changeLogEntries.subject, from: changeLogEntries.fromValue, to: changeLogEntries.toValue}).from(changeLogEntries).where(eq(changeLogEntries.buildId, buildId))).sort((a, b) =>
      `${a.kind}${a.subject}`.localeCompare(`${b.kind}${b.subject}`),
    );

  it('AC2: a deploy is compared with the app: what was added, removed and changed is a fact, the packages follow, a notice of a version no longer in use closes with the build as evidence, and the same build twice changes nothing', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('411', [npm('moment', '2.29.4'), npm('xlsx', '0.20.3'), npm('express', '4.21.2')]), {now: NOW});
    const [xlsx] = await t.db.select().from(appDependencies).where(and(eq(appDependencies.appId, appId), eq(appDependencies.name, 'xlsx')));
    await replaceAdvisories(t.db, {id: xlsx.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, [{id: 'GHSA-4r6h-8v6p-xvw6', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Prototype pollution in sheet parsing'}]);
    await syncAppNotices(t.db, t.workspaceId, appId, NOW);

    const later = new Date('2026-12-05T08:00:00Z');
    const first = await receiveDeployReport(t.db, t.workspaceId, appId, report('412', [npm('twilio', '5.3.0'), npm('xlsx', '0.20.4'), npm('express', '4.21.2')]), {now: later});
    expect(first.isNew).toBe(true);
    expect(first.report.changes).toEqual({added: 1, removed: 1, changed: 1, noticesResolved: 1});
    expect(await factsOf('412')).toEqual([
      {kind: CHANGE_KIND.noticeResolved, subject: 'xlsx', from: '0.20.3', to: '0.20.4'},
      {kind: CHANGE_KIND.packageAdded, subject: 'twilio', from: null, to: '5.3.0'},
      {kind: CHANGE_KIND.packageChanged, subject: 'xlsx', from: '0.20.3', to: '0.20.4'},
      {kind: CHANGE_KIND.packageRemoved, subject: 'moment', from: '2.29.4', to: null},
    ]);
    expect(await packagesNow()).toEqual([
      {name: 'express', version: '4.21.2'},
      {name: 'twilio', version: '5.3.0'},
      {name: 'xlsx', version: '0.20.4'},
    ]);
    expect(await t.db.select({resolvedAt: appNoticeMatches.resolvedAt}).from(appNoticeMatches)).toEqual([{resolvedAt: later}]);
    const [resolved] = (await listChanges(t.db, t.workspaceId, later)).resolved;
    expect(resolved).toMatchObject({buildId: '412', subject: 'xlsx', toValue: '0.20.4', notice: {externalId: 'GHSA-4r6h-8v6p-xvw6', severity: 'critical'}});

    const counts = async () => ({facts: (await t.db.select().from(changeLogEntries)).length, reports: (await t.db.select().from(deployReports)).length, proposals: (await t.db.select().from(proposals)).length});
    const before = await counts();
    const again = await receiveDeployReport(t.db, t.workspaceId, appId, report('412', [npm('left-pad', '1.3.0')]), {now: new Date('2026-12-05T09:00:00Z')});
    expect(again).toEqual({isNew: false, report: first.report});
    expect(await counts()).toEqual(before);
    expect((await packagesNow()).map((row) => row.name)).toEqual(['express', 'twilio', 'xlsx']);
  }, 60_000);

  it('AC2: a nightly repository re-read is compared the same way: its changes are facts from GitHub', async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Read-only bookings token', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'}, ACTOR);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'harbour-digital', name: 'bookings', credentialId: credential.id});
    const lockfile = (version: string) => JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {pg: `^${version}`}}, 'node_modules/pg': {version}}});
    const github = (version: string) =>
      (async (input: string | URL) => {
        const path = String(input).replace(GITHUB_API_URL, '');
        if (path === '/repos/harbour-digital/bookings') return Response.json({default_branch: 'main', pushed_at: '2026-12-04T22:00:00Z', archived: false});
        return path.endsWith('package-lock.json?ref=main') ? new Response(lockfile(version)) : new Response('{}', {status: 404});
      }) as unknown as typeof fetch;
    await syncRepository(t.db, t.workspaceId, appId, github('8.12.0'), NOW);
    await syncRepository(t.db, t.workspaceId, appId, github('8.13.1'), new Date('2026-12-05T02:00:00Z'));
    const facts = await t.db.select({source: changeLogEntries.source, kind: changeLogEntries.kind, from: changeLogEntries.fromValue, to: changeLogEntries.toValue}).from(changeLogEntries).orderBy(changeLogEntries.occurredAt);
    expect(facts).toEqual([
      {source: SYNC_SOURCE.github, kind: CHANGE_KIND.packageAdded, from: null, to: '8.12.0'},
      {source: SYNC_SOURCE.github, kind: CHANGE_KIND.packageChanged, from: '8.12.0', to: '8.13.1'},
    ]);
    vi.unstubAllEnvs();
  }, 60_000);

  it('AC3: a package of a known vendor is proposed, never applied: accepting records the service as a relationship with who decided, ignoring records nothing and it is not proposed again', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('412', [npm('twilio', '5.3.0'), npm('@sendgrid/mail', '8.1.4'), npm('express', '4.21.2')]), {now: NOW});
    const open = (await listChanges(t.db, t.workspaceId, NOW)).proposals;
    expect(open.map((proposal) => [proposal.subjectName, proposal.evidence, proposal.status, proposal.buildId]).sort()).toEqual([
      ['SendGrid', '@sendgrid/mail', PROPOSAL_STATUS.open, '412'],
      ['Twilio', 'twilio', PROPOSAL_STATUS.open, '412'],
    ]);
    expect((await listRelationships(t.db, t.workspaceId, appId)).dependsOn).toEqual([]);

    const twilio = open.find((proposal) => proposal.subjectName === 'Twilio')!;
    const accepted = await decideProposal(t.db, t.workspaceId, twilio.id, PROPOSAL_DECISION.accept, ACTOR);
    expect(accepted).toMatchObject({status: PROPOSAL_STATUS.accepted, decidedBy: 'Avery Quinn', decidedAt: expect.any(Date)});
    expect((await listRelationships(t.db, t.workspaceId, appId)).dependsOn).toMatchObject([{targetKind: 'service', targetName: 'Twilio', description: 'SMS and voice', verification: 'person', verifiedBy: 'Avery Quinn'}]);
    await expect(decideProposal(t.db, t.workspaceId, twilio.id, PROPOSAL_DECISION.ignore, ACTOR)).rejects.toThrow(/already accepted/);

    const sendgrid = open.find((proposal) => proposal.subjectName === 'SendGrid')!;
    expect(await decideProposal(t.db, t.workspaceId, sendgrid.id, PROPOSAL_DECISION.ignore, ACTOR)).toMatchObject({status: PROPOSAL_STATUS.ignored});
    await receiveDeployReport(t.db, t.workspaceId, appId, report('413', [npm('express', '4.21.2')]), {now: NOW});
    await receiveDeployReport(t.db, t.workspaceId, appId, report('414', [npm('@sendgrid/mail', '8.1.5'), npm('express', '4.21.2')]), {now: NOW});
    expect((await listChanges(t.db, t.workspaceId, NOW)).proposals).toEqual([]);
    expect((await listRelationships(t.db, t.workspaceId, appId)).dependsOn).toHaveLength(1);
  }, 60_000);

  it('edge: an empty report and one over the cap are refused whole, and nothing changes', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('96', [npm('express', '4.21.1')]), {now: NOW});
    await expect(receiveDeployReport(t.db, t.workspaceId, appId, report('97', []))).rejects.toThrow(/at least one/);
    const huge = Array.from({length: DEPLOY_REPORT_MAX_PACKAGES + 1}, (_, index) => npm(`pkg-${index}`, '1.0.0'));
    await expect(receiveDeployReport(t.db, t.workspaceId, appId, report('98', huge))).rejects.toThrow(/at most 5000/);
    expect(await packagesNow()).toEqual([{name: 'express', version: '4.21.1'}]);
    expect(await t.db.select({buildId: deployReports.buildId}).from(deployReports)).toEqual([{buildId: '96'}]);
  }, 60_000);

  it('edge: a renamed package is one removed and one added; a downgrade is a change from the newer version', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, report('96', [npm('lodash', '4.17.21'), npm('pg', '8.13.1')]), {now: NOW});
    await receiveDeployReport(t.db, t.workspaceId, appId, report('97', [npm('lodash-es', '4.17.21'), npm('pg', '8.12.0')]), {now: NOW});
    expect(await factsOf('97')).toEqual([
      {kind: CHANGE_KIND.packageAdded, subject: 'lodash-es', from: null, to: '4.17.21'},
      {kind: CHANGE_KIND.packageChanged, subject: 'pg', from: '8.13.1', to: '8.12.0'},
      {kind: CHANGE_KIND.packageRemoved, subject: 'lodash', from: '4.17.21', to: null},
    ]);
  }, 60_000);

  it('edge: a deploy never removes a package entered by hand or a dev dependency', async () => {
    await t.db.insert(appDependencies).values([
      {id: crypto.randomUUID(), workspaceId: t.workspaceId, appId, name: 'internal-sdk', currentVersion: '2.0.0'},
      {id: crypto.randomUUID(), workspaceId: t.workspaceId, appId, name: 'vitest', currentVersion: '3.2.4', isDev: true, source: DEPENDENCY_SOURCE.import},
    ]);
    await receiveDeployReport(t.db, t.workspaceId, appId, report('97', [npm('express', '4.21.2')]), {now: NOW});
    expect((await packagesNow()).map((row) => row.name)).toEqual(['express', 'internal-sdk', 'vitest']);
  }, 60_000);

  afterEach(() => vi.unstubAllEnvs());
});
