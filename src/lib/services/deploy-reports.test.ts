import {randomBytes} from 'node:crypto';
import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  AUDIT_ACTION,
  CHANGE_KIND,
  DEPENDENCY_SOURCE,
  DEPLOY_REPORT_MAX_PACKAGES,
  GITHUB_API_URL,
  PROPOSAL_DECISION,
  PROPOSAL_STATUS,
  SYNC_SOURCE,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import * as schema from '@/lib/db/schema';
import {appDependencies, appNoticeMatches, auditEvents, changeLogEntries, deployReports, proposals} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {decideProposal, listChanges} from './change-log';
import {checkDeployedVersions, receiveDeployReport} from './deploy-reports';
import {applyIndirectPackages, listIndirectPackages} from './indirect-packages';
import {createPerson} from './people';
import {listRelationships} from './relationships';
import {fakeRegistry} from './test/fake-registry';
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

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const packagesNow = async () =>
    (await t.db.select({name: appDependencies.name, version: appDependencies.currentVersion}).from(appDependencies).where(eq(appDependencies.appId, appId))).sort((a, b) => a.name.localeCompare(b.name));
  const factsOf = async (buildId: string) =>
    (await t.db.select({kind: changeLogEntries.kind, subject: changeLogEntries.subject, from: changeLogEntries.fromValue, to: changeLogEntries.toValue}).from(changeLogEntries).where(eq(changeLogEntries.buildId, buildId))).sort((a, b) =>
      `${a.kind}${a.subject}`.localeCompare(`${b.kind}${b.subject}`),
    );

  it('AC2: a production deploy is compared with the app: what was added, removed and changed is a fact, the packages follow, the follow-up check closes a notice the new version no longer has and cites the build, and the same build twice changes nothing', async () => {
    const GHSA = 'GHSA-4r6h-8v6p-xvw6';
    vi.stubGlobal('fetch', fakeRegistry({latest: {xlsx: '0.20.4'}, advisories: {'xlsx@0.20.3': [{id: GHSA, severity: 'CRITICAL'}]}}).fetch);
    const old = await receiveDeployReport(t.db, t.workspaceId, appId, report('411', [npm('moment', '2.29.4'), npm('xlsx', '0.20.3'), npm('express', '4.21.2')]), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, old.report.id);
    const openMatches = async () => (await t.db.select({resolvedAt: appNoticeMatches.resolvedAt}).from(appNoticeMatches)).filter((row) => row.resolvedAt === null);
    expect(await openMatches()).toHaveLength(1);

    const later = new Date('2026-12-05T08:00:00Z');
    const first = await receiveDeployReport(t.db, t.workspaceId, appId, report('412', [npm('twilio', '5.3.0'), npm('xlsx', '0.20.4'), npm('express', '4.21.2')]), {now: later});
    expect(first.isNew).toBe(true);
    expect(first.report.changes).toEqual({added: 1, removed: 1, changed: 1, noticesResolved: 0});
    expect(await openMatches(), 'the deploy alone closes nothing').toHaveLength(1);
    await checkDeployedVersions(t.db, t.workspaceId, first.report.id);
    expect(await openMatches(), 'the check found 0.20.4 is not affected').toEqual([]);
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
    const [resolved] = (await listChanges(t.db, t.workspaceId, new Date())).resolved;
    expect(resolved).toMatchObject({buildId: '412', subject: 'xlsx', toValue: '0.20.4', notice: {externalId: GHSA, severity: 'critical'}});

    const counts = async () => ({facts: (await t.db.select().from(changeLogEntries)).length, reports: (await t.db.select().from(deployReports)).length, proposals: (await t.db.select().from(proposals)).length});
    const before = await counts();
    const again = await receiveDeployReport(t.db, t.workspaceId, appId, report('412', [npm('left-pad', '1.3.0')]), {now: new Date('2026-12-05T09:00:00Z')});
    expect(again).toEqual({isNew: false, report: {...first.report, changes: {...first.report.changes, noticesResolved: 1}}});
    expect(await counts()).toEqual(before);
    expect((await packagesNow()).map((row) => row.name)).toEqual(['express', 'twilio', 'xlsx']);
  }, 60_000);

  it('ADV85-3: a report for another environment is recorded as facts and changes nothing; a report removes only what its own component reported', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    await receiveDeployReport(t.db, t.workspaceId, appId, {...report('1', [npm('express', '4.21.2'), npm('pg', '8.12.0')]), component: 'api'}, {now: NOW});
    await receiveDeployReport(t.db, t.workspaceId, appId, {...report('2', [npm('react', '19.0.0')]), component: 'web'}, {now: NOW});
    expect((await packagesNow()).map((row) => row.name), "web's report removes none of api's packages").toEqual(['express', 'pg', 'react']);

    const staging = await receiveDeployReport(t.db, t.workspaceId, appId, {...report('3', [npm('express', '5.0.0')]), environment: 'staging', component: 'api'}, {now: NOW});
    expect(staging.report).toMatchObject({environment: 'staging', component: 'api', changes: {changed: 1, removed: 1}});
    expect(await packagesNow(), 'staging changes nothing').toEqual([
      {name: 'express', version: '4.21.2'},
      {name: 'pg', version: '8.12.0'},
      {name: 'react', version: '19.0.0'},
    ]);
    const [group] = (await listChanges(t.db, t.workspaceId, NOW)).facts.filter((fact) => fact.buildId === '3');
    expect(group).toMatchObject({environment: 'staging'});

    const noEnvironment = await receiveDeployReport(t.db, t.workspaceId, appId, {buildId: '4', commit: '9f2c4e1', packages: [npm('express', '4.21.3'), npm('pg', '8.12.0')], component: 'api'}, {now: NOW});
    expect(noEnvironment.report).toMatchObject({environment: 'production', changes: {changed: 1}});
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

  it('while production deploys report on an app, the nightly re-read only adds packages it lacks: it never changes a version or removes one', async () => {
    vi.stubGlobal('fetch', fakeRegistry({latest: {}}).fetch);
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    await receiveDeployReport(t.db, t.workspaceId, appId, report('412', [npm('pg', '8.13.1'), npm('moment', '2.29.4')]), {now: NOW});
    const credential = await addCredential(t.db, t.workspaceId, {label: 'Read-only bookings token', token: 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop'}, ACTOR);
    await linkRepository(t.db, t.workspaceId, appId, {owner: 'harbour-digital', name: 'bookings', credentialId: credential.id});
    const lockfile = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {pg: '^8.12.0', zod: '^3.23.8'}}, 'node_modules/pg': {version: '8.12.0'}, 'node_modules/zod': {version: '3.23.8'}}});
    const github = (async (input: string | URL) => {
      const path = String(input).replace(GITHUB_API_URL, '');
      if (path === '/repos/harbour-digital/bookings') return Response.json({default_branch: 'main', pushed_at: '2026-12-04T22:00:00Z', archived: false});
      return path.endsWith('package-lock.json?ref=main') ? new Response(lockfile) : new Response('{}', {status: 404});
    }) as unknown as typeof fetch;
    await syncRepository(t.db, t.workspaceId, appId, github, new Date('2026-12-05T02:00:00Z'));
    expect(await packagesNow()).toEqual([
      {name: 'moment', version: '2.29.4'},
      {name: 'pg', version: '8.13.1'},
      {name: 'zod', version: '3.23.8'},
    ]);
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

describe('[130] deploy reports and indirect packages', () => {
  let t: TestDb;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    appId = (await createApp(t.db, t.workspaceId, {name: 'Harbour Bookings', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
  });

  afterEach(() => vi.unstubAllGlobals());

  const indirect = (name: string, version: string, via = ['express']) => ({...npm(name, version), via, viaCount: via.length});
  const withIndirect = (buildId: string, packages: unknown[], environment = 'production') => ({...report(buildId, [npm('express', '4.21.2')]), environment, indirectPackages: packages});
  const indirectNow = async () => (await listIndirectPackages(t.db, t.workspaceId, appId)).map((row) => `${row.name}@${row.version}`).sort();
  const factsOf = async (buildId: string) =>
    (await t.db.select({kind: changeLogEntries.kind, subject: changeLogEntries.subject, from: changeLogEntries.fromValue, to: changeLogEntries.toValue}).from(changeLogEntries).where(eq(changeLogEntries.buildId, buildId))).sort((a, b) =>
      `${a.kind}${a.subject}`.localeCompare(`${b.kind}${b.subject}`),
    );

  it('AC9: the optional indirect list changes indirect packages on a production report only; a report without it, or for another environment, leaves them as they are', async () => {
    await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('411', [indirect('body-parser', '1.20.3'), indirect('debug', '2.6.9')]), {now: NOW});
    expect(await indirectNow()).toEqual(['body-parser@1.20.3', 'debug@2.6.9']);

    await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('412', [indirect('body-parser', '1.20.4')], 'staging'), {now: NOW});
    expect(await factsOf('412'), 'staging is compared, as one fact, and changes nothing').toEqual([{kind: CHANGE_KIND.indirectPackagesChanged, subject: 'indirect packages', from: null, to: '2'}]);
    // An action pinned before [130] sends no indirect list: the body is accepted as it always was.
    await receiveDeployReport(t.db, t.workspaceId, appId, report('413', [npm('express', '4.21.2')]), {now: NOW});
    expect(await indirectNow()).toEqual(['body-parser@1.20.3', 'debug@2.6.9']);

    await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('414', [indirect('body-parser', '1.20.4'), indirect('debug', '2.6.9')]), {now: NOW});
    expect(await indirectNow()).toEqual(['body-parser@1.20.4', 'debug@2.6.9']);
  }, 60_000);

  it('[154] AC1: a production report replaces the indirect versions a repository read stored, so a fixed version clears the old one', async () => {
    // As a repository read or a package file stores them: no pipeline component.
    await applyIndirectPackages(t.db, t.workspaceId, appId, [indirect('cross-spawn', '7.0.6'), indirect('ws', '8.21.0'), indirect('ws', '8.21.3')], {}, NOW);
    await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('421', [indirect('cross-spawn', '7.1.2'), indirect('ws', '8.23.1')]), {now: NOW});
    expect(await indirectNow()).toEqual(['cross-spawn@7.1.2', 'ws@8.23.1']);
  });

  it('[154] AC2: indirect packages another pipeline component reported stay when one component reports', async () => {
    await applyIndirectPackages(t.db, t.workspaceId, appId, [indirect('ws', '8.21.3')], {deployComponent: 'worker'}, NOW);
    await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('422', [indirect('ws', '8.23.1')]), {now: NOW});
    expect(await indirectNow()).toEqual(['ws@8.21.3', 'ws@8.23.1']);
  });

  it('AC10: a production deploy records one summary fact, plus a fact for each counted advisory (Critical, High or unrated) on an indirect package it closed or newly found', async () => {
    vi.stubGlobal(
      'fetch',
      fakeRegistry({
        latest: {express: '4.21.2'},
        advisories: {
          'body-parser@1.20.3': [{id: 'GHSA-bdyp-2222-bbbb', severity: 'CRITICAL', summary: 'Prototype pollution in body-parser'}],
          'qs@6.11.0': [{id: 'GHSA-qsqs-4444-dddd', severity: 'HIGH', summary: 'Prototype pollution in qs'}],
          'ms@2.0.0': [{id: 'GHSA-msms-3333-cccc', severity: 'MODERATE', summary: 'Inefficient parsing in ms'}],
        },
      }).fetch,
    );
    const first = await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('411', [indirect('body-parser', '1.20.3'), indirect('ms', '2.0.0')]), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, first.report.id);

    const next = await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('412', [indirect('body-parser', '1.20.4'), indirect('qs', '6.11.0'), indirect('ms', '2.0.0')]), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, next.report.id);
    expect(await factsOf('412')).toEqual([
      {kind: CHANGE_KIND.advisoryFound, subject: 'qs', from: '6.11.0', to: 'GHSA-qsqs-4444-dddd'},
      {kind: CHANGE_KIND.indirectPackagesChanged, subject: 'indirect packages', from: null, to: '2'},
      {kind: CHANGE_KIND.noticeResolved, subject: 'body-parser', from: '1.20.3', to: '1.20.4'},
    ]);
  }, 60_000);

  it('edge: a direct package the deploy removed is recorded resolved once, as a direct one, while an indirect package it removed outright still records its advisory closed', async () => {
    vi.stubGlobal(
      'fetch',
      fakeRegistry({
        latest: {express: '4.21.2', 'old-lodash': '4.17.21'},
        advisories: {
          'old-lodash@4.17.20': [{id: 'GHSA-lodh-5555-eeee', severity: 'CRITICAL', summary: 'Prototype pollution in old-lodash'}],
          'body-parser@1.20.3': [{id: 'GHSA-bdyp-2222-bbbb', severity: 'CRITICAL', summary: 'Prototype pollution in body-parser'}],
        },
      }).fetch,
    );
    const first = await receiveDeployReport(t.db, t.workspaceId, appId, {...withIndirect('411', [indirect('body-parser', '1.20.3'), indirect('debug', '2.6.9')]), packages: [npm('express', '4.21.2'), npm('old-lodash', '4.17.20')]}, {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, first.report.id);

    // The next build drops old-lodash, and body-parser with it.
    const next = await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('412', [indirect('debug', '2.6.9')]), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, next.report.id);
    expect((await factsOf('412')).filter((fact) => fact.kind === CHANGE_KIND.noticeResolved)).toEqual([
      {kind: CHANGE_KIND.noticeResolved, subject: 'body-parser', from: '1.20.3', to: null},
      {kind: CHANGE_KIND.noticeResolved, subject: 'old-lodash', from: '4.17.20', to: null},
    ]);
  }, 60_000);

  it('edge: a deploy that fixes an indirect package whose name is also a direct package at another version records the advisory closed, once, and its note names both versions in use', async () => {
    const DEBUG_ADVISORY = {id: 'GHSA-dbug-2222-bbbb', severity: 'HIGH', summary: 'ReDoS in debug'};
    vi.stubGlobal('fetch', fakeRegistry({latest: {express: '4.21.2', debug: '4.3.4'}, advisories: {'debug@2.6.9': [DEBUG_ADVISORY]}}).fetch);
    // The app uses debug 4.3.4 itself; express brings in debug 2.6.9.
    const build = (buildId: string, debug: string) => ({...withIndirect(buildId, [indirect('debug', debug)]), packages: [npm('express', '4.21.2'), npm('debug', '4.3.4')]});
    const first = await receiveDeployReport(t.db, t.workspaceId, appId, build('501', '2.6.9'), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, first.report.id);
    expect((await factsOf('501')).filter((fact) => fact.kind === CHANGE_KIND.advisoryFound)).toEqual([{kind: CHANGE_KIND.advisoryFound, subject: 'debug', from: '2.6.9', to: DEBUG_ADVISORY.id}]);

    const next = await receiveDeployReport(t.db, t.workspaceId, appId, build('502', '2.6.10'), {now: NOW});
    await checkDeployedVersions(t.db, t.workspaceId, next.report.id);

    expect(await factsOf('502')).toEqual([
      {kind: CHANGE_KIND.indirectPackagesChanged, subject: 'indirect packages', from: null, to: '1'},
      {kind: CHANGE_KIND.noticeResolved, subject: 'debug', from: '2.6.9', to: '2.6.10'},
    ]);
    const [closed] = await t.db.select({note: auditEvents.note}).from(auditEvents).where(and(eq(auditEvents.appId, appId), eq(auditEvents.action, AUDIT_ACTION.noticeResolved)));
    expect(closed.note).toContain('now uses debug 4.3.4, which OSV does not list as affected, and debug 2.6.10 as an indirect package');
  }, 60_000);

  it('edge: a production report whose 3,000 kept indirect packages each change how many packages bring them in is applied in a few statements, never one per package or per count', async () => {
    const list = (shift: number) => Array.from({length: 3000}, (_, n) => ({...indirect(`harbor-lib-${n}`, '1.0.0'), viaCount: 1 + ((n + shift) % 3000)}));
    await receiveDeployReport(t.db, t.workspaceId, appId, withIndirect('601', list(0)), {now: NOW});
    let statements = 0;
    const counted = drizzle(t.client, {schema, logger: {logQuery: () => statements++}}) as unknown as AppDatabase;

    await receiveDeployReport(counted, t.workspaceId, appId, withIndirect('602', list(1)), {now: NOW});

    expect(statements).toBeLessThan(100);
    const viaCounts = (await listIndirectPackages(t.db, t.workspaceId, appId)).filter((row) => ['harbor-lib-0', 'harbor-lib-2999'].includes(row.name)).map((row) => [row.name, row.viaCount]);
    expect(viaCounts.sort()).toEqual([['harbor-lib-0', 2], ['harbor-lib-2999', 1]]);
  }, 120_000);

  it('edge: an indirect list that is not a list, is over the cap, names a package twice or has a bad "brought in by" is refused whole, and nothing changes', async () => {
    const huge = Array.from({length: DEPLOY_REPORT_MAX_PACKAGES + 1}, (_, index) => indirect(`pkg-${index}`, '1.0.0'));
    const refused = [
      {...report('96', [npm('express', '4.21.2')]), indirectPackages: {'body-parser': '1.20.3'}},
      withIndirect('97', huge),
      withIndirect('98', [indirect('debug', '2.6.9'), indirect('Debug', '2.6.9')]),
      withIndirect('99', [{...indirect('debug', '2.6.9'), via: ['not a package name']}]),
      withIndirect('100', [{...indirect('debug', '2.6.9', ['express', 'pg']), viaCount: 1}]),
    ];
    for (const body of refused) {
      await expect(receiveDeployReport(t.db, t.workspaceId, appId, body, {now: NOW})).rejects.toThrow(/indirectPackages|twice|via|viaCount/);
    }
    expect(await t.db.select({buildId: deployReports.buildId}).from(deployReports)).toEqual([]);
    expect(await indirectNow()).toEqual([]);
  }, 60_000);
});
