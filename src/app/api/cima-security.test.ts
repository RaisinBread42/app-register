import {readFileSync} from 'node:fs';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  AUDIT_ACTION,
  CADENCE_BASIS,
  CONTROL_STATUS,
  CSV_CONTENT_TYPE,
  EVIDENCE_UPLOAD_RATE_LIMIT,
  ENTITY_ROLE,
  FINDING_SEVERITY,
  FINDING_STATUS,
  LICENCE_TYPE,
  MATCH_CONFIDENCE,
  MATCH_STATUS,
  MEMBER_ROLE,
  MONITORING_SOURCE_ID,
  NOTICE_CATEGORY,
  NOTICE_ORIGIN,
  NOTICE_REMEDIATION_GAP,
  NOTICE_SEVERITY,
  NOTICE_SOURCE,
  PACK_KEY,
  PERSON_STATUS,
  REMOVED_PERSON_NAME,
  RETEST_RESULT,
  SECURITY_AREA,
  SECURITY_AREAS,
  SECURITY_AREA_CONTROL,
  SECURITY_CLAUSE_CADENCE,
  SECURITY_POLICY_DEFAULT_MONTHS,
  SECURITY_ROW_ACTION,
  SECURITY_TASK_GAP,
  SECURITY_TASK_STATE,
  type EntityRole,
  type SecurityArea,
} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {CIMA_CYBER_2023} from '@/lib/cima/packs';
import {todayIn} from '@/lib/contract-dates';
import {parseCsv} from '@/lib/csv';
import {newId} from '@/lib/db/ids';
import {appDependencies, appNoticeMatches, auditEvents, evidenceVersions, findings, notices, people, securityResults, securityTasks, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addDaysIso} from '@/lib/notice-alerts';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {addMonthsIso} from '@/lib/services/cima-evidence';
import {createPerson} from '@/lib/services/people';
import {removePersonalData} from '@/lib/services/personal-data';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin, removeUser} from '@/lib/services/users';
import type {MonitoringSource} from '@/lib/ui/api-client';
import {noticeMonitoring} from '@/lib/ui/cima-security';
import {formatDate} from '@/lib/ui/register-view';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));

/** [103] Technical security evidence through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names, tools and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const REVIEW_NOTE = 'Checked every clause against the April 2023 PDFs.';
const TIME_ZONE = 'America/Cayman';
const CSV_HEADERS = {'content-type': CSV_CONTENT_TYPE};
const HEADER = 'area,tool,reference,scope,performed_on,result,severity,remediation';
const PEN_TEST_CONTROL = SECURITY_AREA_CONTROL[SECURITY_AREA.penetrationTest];
const TRAINING_CONTROL = SECURITY_AREA_CONTROL[SECURITY_AREA.training];
/** Words the register never uses about an entity: it keeps records, it does not judge them. */
const VERDICTS = /compliant|certified|CIMA-approved/i;
/** Nothing in an answer may say App Register ran a scan or a test itself. */
const RAN_A_SCAN = /scan (ran|completed)|we scanned|scanned by App Register|App Register (ran|scanned|tested)/i;

type Holder = 'owner' | 'contributor' | 'reviewer' | 'auditor';
const HOLDERS: [Holder, EntityRole, string, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner', 'olive@example.test'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor', 'casey@example.test'],
  ['reviewer', ENTITY_ROLE.independentReviewer, 'Ivy Reviewer', 'ivy@example.test'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor', 'ada@example.test'],
];

type FindingBody = {id: string; source: string; status: string; retests: unknown[]; [key: string]: unknown};
type TaskBody = {id: string; area: SecurityArea; state: string; gaps: string[]; cadenceMonths: number; cadenceBasis: string; openFindings: {id: string}[]; [key: string]: unknown};

describe('[103] CIMA technical security evidence', () => {
  let workspaceA: string;
  let tokens: Record<Holder | 'admin' | 'otherAdmin', string>;
  let userIds: Record<Holder, string>;
  let keyA: string;
  let harbour: string;
  let today: string;

  const base = (entity = harbour) => `/api/cima/entities/${entity}`;
  const security = (entity = harbour) => `${base(entity)}/security`;
  const overview = async (token = tokens.auditor) =>
    (await callApi(token, 'GET', security())).body as {tasks: TaskBody[]; results: Record<string, unknown>[]; notices: {id: string; apps: Record<string, unknown>[]}[]; noticeSource: MonitoringSource};
  const task = async (area: SecurityArea) => (await overview()).tasks.find((row) => row.area === area)!;
  const setUp = (token = tokens.contributor) => callApi(token, 'POST', `${security()}/tasks`);
  const change = (area: SecurityArea, body: object, token = tokens.contributor) => task(area).then((row) => callApi(token, 'PATCH', `${security()}/tasks/${row.id}`, {body}));
  const approve = (area: SecurityArea, token: string) => task(area).then((row) => callApi(token, 'POST', `${security()}/tasks/${row.id}/approve`));
  const csv = (...rows: string[]) => [HEADER, ...rows].join('\n');
  const dryRun = (file: string, token = tokens.contributor) => callApi(token, 'POST', `${security()}/results/import/dry-run`, {body: file, headers: CSV_HEADERS});
  /** The dry run, then the commit of exactly that plan. */
  const importFile = async (file: string, token = tokens.contributor) => {
    const plan = (await dryRun(file, token)).body.plan;
    return callApi(token, 'POST', `${security()}/results/import?planHash=${plan.planHash}`, {body: file, headers: CSV_HEADERS});
  };
  const finding = async (id: string) => ((await callApi(tokens.owner, 'GET', `${base()}/findings`)).body.findings as FindingBody[]).find((row) => row.id === id) as FindingBody;
  const controlStatus = async (ref: string) => ((await callApi(tokens.owner, 'GET', `${base()}/controls`)).body.controls as {controlRef: string; status: string}[]).find((row) => row.controlRef === ref)!.status;
  /** Loads, reviews and publishes the CIMA pack as the compliance owner; every control that asks for something becomes applicable. */
  const activate = async () => {
    const packId = (await callApi(tokens.owner, 'POST', `${base()}/packs`, {body: {packKey: PACK_KEY.cimaCyber2023}})).body.pack.id;
    expect((await callApi(tokens.owner, 'POST', `${base()}/packs/${packId}/review`, {body: {note: REVIEW_NOTE}})).status).toBe(200);
    expect((await callApi(tokens.owner, 'POST', `${base()}/packs/${packId}/publish`, {body: {markObligationsApplicable: true}})).status).toBe(200);
  };
  const eventsOf = async (subjectId: string) =>
    (await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, subjectId)).orderBy(auditEvents.occurredAt, auditEvents.id)).map(({action, fromValue, toValue, note}) => ({action, fromValue, toValue, note}));

  beforeEach(async () => {
    t = await createTestDb();
    today = todayIn(TIME_ZONE, new Date());
    ({workspaceId: workspaceA} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
    userIds = {} as Record<Holder, string>;
    for (const [holder, , name, email] of HOLDERS) {
      userIds[holder] = await addUser(t.db, workspaceA, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    }
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), otherAdmin: await token('blake@example.test')} as typeof tokens;
    for (const [holder, , , email] of HOLDERS) {
      tokens[holder] = await token(email);
    }
    keyA = (await createApiKey(t.db, workspaceA, 'Admin script')).key;
    harbour = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: userIds.owner}})).body.entity.id;
    for (const [holder, role] of HOLDERS.slice(1)) {
      expect((await callApi(tokens.admin, 'POST', `${base()}/roles`, {body: {userId: userIds[holder], role}})).status).toBe(201);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('AC1: tasks cover all thirteen areas; vulnerability assessments and penetration tests cite the verified R2 9.1(h) annual clause, and every other cadence is policy that counts only once someone other than its setter approves it', async () => {
    // The clause the two annual cadences cite is verified and still says "annually"; every area points at a real control.
    const [header, ...rows] = parseCsv(readFileSync(path.join(process.cwd(), 'docs/research/cima/catalog-r2.csv'), 'utf8'));
    const clause = rows.find((row) => row[header.indexOf('clause_ref')] === '9.1')!;
    expect(clause[header.indexOf('verification')]).toBe('verified');
    expect(clause[header.indexOf('clause_text')]).toContain('at a minimum, be carried out annually');
    const refs = CIMA_CYBER_2023.controls.map((row) => row.controlRef);
    for (const area of SECURITY_AREAS) {
      expect(refs).toContain(SECURITY_AREA_CONTROL[area]);
    }

    // Setting up proposes policy cadences, so only a person signed in can: every policy then has a setter who cannot approve it.
    expect((await setUp(keyA)).status).toBe(403);
    const made = await setUp();
    expect(made.status).toBe(201);
    expect(made.body.tasks.map((row: TaskBody) => row.area)).toEqual(SECURITY_AREAS);
    for (const row of made.body.tasks as TaskBody[]) {
      const clauseCadence = SECURITY_CLAUSE_CADENCE[row.area];
      expect(row.state).toBe(SECURITY_TASK_STATE.noEvidence);
      if (clauseCadence) {
        expect(row).toMatchObject({cadenceBasis: CADENCE_BASIS.clause, cadenceMonths: 12, cadenceInForceMonths: 12, cadenceClause: 'R2 9.1(h)', gaps: [SECURITY_TASK_GAP.owner]});
      } else {
        expect(row).toMatchObject({cadenceBasis: CADENCE_BASIS.policy, cadenceMonths: SECURITY_POLICY_DEFAULT_MONTHS, cadenceInForceMonths: SECURITY_POLICY_DEFAULT_MONTHS, cadenceClause: null, cadenceSetByName: 'Casey Contributor'});
        expect(row.gaps).toContain(SECURITY_TASK_GAP.cadenceUnapproved);
      }
    }
    expect((await setUp()).status).toBe(400);

    // A policy cadence is set by a person, never a key; whoever set it cannot approve it; a reader, a recorder and an API key cannot either.
    expect((await change(SECURITY_AREA.accessReview, {cadenceMonths: 4}, keyA)).status).toBe(403);
    expect((await change(SECURITY_AREA.accessReview, {cadenceMonths: 3}, tokens.owner)).body.task).toMatchObject({cadenceMonths: 3, cadenceInForceMonths: SECURITY_POLICY_DEFAULT_MONTHS, cadenceBasis: CADENCE_BASIS.policy, cadenceSetByName: 'Olive Owner'});
    expect((await approve(SECURITY_AREA.accessReview, tokens.owner)).status).toBe(403);
    expect((await approve(SECURITY_AREA.accessReview, tokens.contributor)).status).toBe(403);
    expect((await approve(SECURITY_AREA.accessReview, tokens.auditor)).status).toBe(403);
    expect((await approve(SECURITY_AREA.accessReview, keyA)).status).toBe(403);
    const approved = await approve(SECURITY_AREA.accessReview, tokens.reviewer);
    expect(approved.status).toBe(200);
    expect(approved.body.task).toMatchObject({cadenceApprovedByName: 'Ivy Reviewer', cadenceInForceMonths: 3, gaps: [SECURITY_TASK_GAP.owner]});
    expect((await approve(SECURITY_AREA.accessReview, tokens.reviewer)).status).toBe(400);
    // A clause cadence has no policy to approve.
    expect((await approve(SECURITY_AREA.penetrationTest, tokens.reviewer)).status).toBe(400);
    // Changing an approved cadence needs approving again; history keeps from and to.
    expect((await change(SECURITY_AREA.accessReview, {cadenceMonths: 6})).body.task).toMatchObject({cadenceInForceMonths: 3, gaps: expect.arrayContaining([SECURITY_TASK_GAP.cadenceUnapproved])});
    const accessReview = await task(SECURITY_AREA.accessReview);
    expect(await eventsOf(accessReview.id)).toEqual([
      {action: AUDIT_ACTION.securityTaskChanged, fromValue: '12', toValue: '3', note: 'cadenceMonths'},
      {action: AUDIT_ACTION.securityCadenceApproved, fromValue: null, toValue: '3', note: null},
      {action: AUDIT_ACTION.securityTaskChanged, fromValue: '3', toValue: '6', note: 'cadenceMonths'},
    ]);
  });

  it('AC2: outside results are imported from CSV with scope, date, result, severity and remediation, a retest is recorded as one, the dry run writes nothing and nothing says a scan ran', async () => {
    await activate();
    await setUp();
    // Before anything is imported, nothing reads as done.
    expect((await task(SECURITY_AREA.vulnerabilityAssessment)).state).toBe(SECURITY_TASK_STATE.noEvidence);
    const file = csv(
      `vulnerability_assessment,Nessus (fictional),VA-2026-11,"Client network, servers and laptops",${addDaysIso(today, -5)},pass,,`,
      `penetration_test,Harbour Pen Testers (fictional),PT-2026-1,Internet-facing VPN gateway,${addDaysIso(today, -3)},fail,high,Patch the VPN gateway firmware`,
    );
    const plan = await dryRun(file);
    expect(plan.status).toBe(200);
    expect(plan.body.plan.counts).toEqual({add: 2, retest: 0, duplicate: 0, error: 0});
    expect(await t.db.select().from(securityResults)).toEqual([]);
    expect(await t.db.select().from(findings)).toEqual([]);

    const imported = await importFile(file);
    expect(imported.status).toBe(200);
    expect(imported.body.import).toEqual({added: 2, updated: 0, unchanged: 0, removed: 0});
    const {results} = await overview();
    expect(results).toEqual([
      expect.objectContaining({area: SECURITY_AREA.penetrationTest, tool: 'Harbour Pen Testers (fictional)', reference: 'PT-2026-1', scope: 'Internet-facing VPN gateway', performedOn: addDaysIso(today, -3), result: 'fail', severity: FINDING_SEVERITY.high, remediation: 'Patch the VPN gateway firmware', isRetest: false, importedByName: 'Casey Contributor', findingId: expect.any(String)}),
      expect.objectContaining({area: SECURITY_AREA.vulnerabilityAssessment, tool: 'Nessus (fictional)', reference: 'VA-2026-11', scope: 'Client network, servers and laptops', performedOn: addDaysIso(today, -5), result: 'pass', severity: null, remediation: null, isRetest: false, findingId: null}),
    ]);

    // A later passing result with the same area and reference is a retest of that finding, recorded by a signed-in person.
    const retestFile = csv(`penetration_test,Harbour Pen Testers (fictional),PT-2026-1,Internet-facing VPN gateway,${today},pass,,`);
    expect((await dryRun(retestFile)).body.plan.rows).toEqual([{line: 2, area: SECURITY_AREA.penetrationTest, reference: 'PT-2026-1', result: 'pass', action: SECURITY_ROW_ACTION.retest, errors: []}]);
    expect((await importFile(retestFile)).body.import).toEqual({added: 0, updated: 1, unchanged: 0, removed: 0});
    const retest = (await overview()).results.find((row) => row.isRetest)!;
    expect(retest).toMatchObject({result: 'pass', performedOn: today, findingId: results[0].findingId});
    expect((await finding(results[0].findingId as string)).retests).toEqual([expect.objectContaining({result: RETEST_RESULT.pass, testedOn: today, recordedByName: 'Casey Contributor'})]);

    // The register keeps what the file says a tool found: it never says it ran a scan, nor judges the entity.
    const answer = JSON.stringify([await overview(), await finding(results[0].findingId as string)]);
    expect(answer).not.toMatch(RAN_A_SCAN);
    expect(answer).not.toMatch(VERDICTS);
    expect((await finding(results[0].findingId as string)).source).toBe(`Outside result imported from CSV: Harbour Pen Testers (fictional), performed ${addDaysIso(today, -3)}`);
    expect((await eventsOf(harbour)).filter((event) => event.action === AUDIT_ACTION.securityResultsImported).map((event) => event.note)).toEqual([
      'added 2, retests 0, already imported 0',
      'added 0, retests 1, already imported 0',
    ]);
  });

  it('T07: a failed outside result opens a finding about the area control, which then reads failed, as does the task', async () => {
    await activate();
    await setUp();
    expect((await change(SECURITY_AREA.penetrationTest, {ownerUserId: userIds.contributor})).status).toBe(200);
    await importFile(csv(`penetration_test,Harbour Pen Testers (fictional),PT-2026-1,Internet-facing VPN gateway,${today},fail,critical,Patch the VPN gateway firmware`));
    const [opened] = await t.db.select().from(findings);
    expect(await finding(opened.id)).toMatchObject({
      title: 'PT-2026-1 (Harbour Pen Testers (fictional))',
      severity: FINDING_SEVERITY.critical,
      action: 'Patch the VPN gateway firmware',
      owner: {id: userIds.contributor, name: 'Casey Contributor'},
      status: FINDING_STATUS.open,
      controlRefs: [PEN_TEST_CONTROL],
    });
    expect(await controlStatus(PEN_TEST_CONTROL)).toBe(CONTROL_STATUS.failed);
    expect(await task(SECURITY_AREA.penetrationTest)).toMatchObject({state: SECURITY_TASK_STATE.failed, openFindings: [{id: opened.id, severity: FINDING_SEVERITY.critical}]});
  });

  it('T07: a later passing retest is recorded on the linked finding only, which stays open until someone other than its recorder closes it', async () => {
    await activate();
    await setUp();
    await importFile(
      csv(
        `penetration_test,Harbour Pen Testers (fictional),PT-2026-1,VPN gateway,${addDaysIso(today, -2)},fail,high,Patch the gateway`,
        `vulnerability_assessment,Nessus (fictional),VA-2026-7,Client servers,${addDaysIso(today, -2)},fail,medium,Update the TLS settings`,
      ),
    );
    const penTest = (await task(SECURITY_AREA.penetrationTest)).openFindings[0].id;
    const vulnerability = (await task(SECURITY_AREA.vulnerabilityAssessment)).openFindings[0].id;
    // An API key cannot record a retest: the row is an error and nothing is applied.
    const passing = csv(`penetration_test,Harbour Pen Testers (fictional),PT-2026-1,VPN gateway,${today},pass,,`);
    expect((await dryRun(passing, keyA)).body.plan.rows[0]).toMatchObject({action: SECURITY_ROW_ACTION.error, errors: [expect.stringContaining('person signed in')]});

    expect((await importFile(passing, tokens.owner)).body.import.updated).toBe(1);
    expect((await finding(penTest)).retests).toHaveLength(1);
    expect((await finding(vulnerability)).retests).toEqual([]);
    // The pass does not close anything by itself.
    expect((await finding(penTest)).status).toBe(FINDING_STATUS.open);
    expect((await task(SECURITY_AREA.penetrationTest)).state).toBe(SECURITY_TASK_STATE.failed);
    // Whoever recorded the retest cannot close on it; an independent reviewer can.
    expect((await callApi(tokens.owner, 'POST', `${base()}/findings/${penTest}/close`)).status).toBe(403);
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/findings/${penTest}/close`)).status).toBe(200);
    expect(await task(SECURITY_AREA.penetrationTest)).toMatchObject({state: SECURITY_TASK_STATE.current, openFindings: [], lastEvidencedOn: today});
    expect((await finding(vulnerability)).status).toBe(FINDING_STATUS.open);
    expect((await task(SECURITY_AREA.vulnerabilityAssessment)).state).toBe(SECURITY_TASK_STATE.failed);
  });

  it('T07: a retest is dated from the failing result, not the day its finding was opened, so a back-dated history records its retest in one file or two', async () => {
    await setUp();
    const failedOn = addDaysIso(today, -20);
    const passedOn = addDaysIso(today, -10);
    // In one file, listed newest first: the fail still opens the finding and the pass retests it.
    const oneFile = csv(`penetration_test,Pen Testers (fictional),PT-7,VPN gateway,${passedOn},pass,,`, `penetration_test,Pen Testers (fictional),PT-7,VPN gateway,${failedOn},fail,high,Patch the gateway`);
    expect((await dryRun(oneFile)).body.plan.rows.map((row: {action: string}) => row.action)).toEqual([SECURITY_ROW_ACTION.retest, SECURITY_ROW_ACTION.add]);
    expect((await importFile(oneFile)).body.import).toEqual({added: 1, updated: 1, unchanged: 0, removed: 0});
    const penTest = (await task(SECURITY_AREA.penetrationTest)).openFindings[0].id;
    expect((await finding(penTest)).retests).toEqual([expect.objectContaining({result: RETEST_RESULT.pass, testedOn: passedOn})]);

    // In two files: the finding opened today still takes a retest performed after the failure.
    await importFile(csv(`vulnerability_assessment,Nessus (fictional),VA-7,Client servers,${failedOn},fail,medium,Update the TLS settings`));
    expect((await importFile(csv(`vulnerability_assessment,Nessus (fictional),VA-7,Client servers,${passedOn},pass,,`))).body.import.updated).toBe(1);
    const vulnerability = (await task(SECURITY_AREA.vulnerabilityAssessment)).openFindings[0].id;
    expect((await finding(vulnerability)).retests).toEqual([expect.objectContaining({result: RETEST_RESULT.pass, testedOn: passedOn})]);
    // A result before the failure cannot retest it.
    expect((await dryRun(csv(`vulnerability_assessment,Nessus (fictional),VA-7,Client servers,${addDaysIso(today, -25)},pass,,`))).body.plan.rows[0]).toMatchObject({action: SECURITY_ROW_ACTION.error, errors: [expect.stringContaining(`on or after ${failedOn}`)]});
  });

  it('T07: an outside source whose latest result is older than its cadence shows as stale, never as current', async () => {
    await setUp();
    const longAgo = addMonthsIso(today, -13);
    await importFile(csv(`vulnerability_assessment,Nessus (fictional),VA-2025-10,Client network,${longAgo},pass,,`));
    expect(await task(SECURITY_AREA.vulnerabilityAssessment)).toMatchObject({state: SECURITY_TASK_STATE.stale, lastEvidencedOn: longAgo, dueOn: addMonthsIso(longAgo, 12)});
    await importFile(csv(`vulnerability_assessment,Nessus (fictional),VA-2026-11,Client network,${today},pass,,`));
    expect(await task(SECURITY_AREA.vulnerabilityAssessment)).toMatchObject({state: SECURITY_TASK_STATE.current, lastEvidencedOn: today});
    // An area nothing was imported for is a gap, not a pass.
    expect((await task(SECURITY_AREA.patching)).state).toBe(SECURITY_TASK_STATE.noEvidence);
  });

  it('T07: staleness is judged by the cadence in force (the clause, the default or the last approved policy), never by a longer one waiting for approval', async () => {
    await setUp();
    const lapsed = addMonthsIso(today, -13);
    await importFile(csv(`patching,Patch tool (fictional),PA-2025-11,Servers,${lapsed},pass,,`));
    const lapsedTask = {state: SECURITY_TASK_STATE.stale, lastEvidencedOn: lapsed, dueOn: addMonthsIso(lapsed, SECURITY_POLICY_DEFAULT_MONTHS)};
    expect(await task(SECURITY_AREA.patching)).toMatchObject(lapsedTask);
    // A contributor proposing five years does not turn a lapsed task green.
    expect((await change(SECURITY_AREA.patching, {cadenceMonths: 60})).body.task).toMatchObject({...lapsedTask, cadenceMonths: 60, cadenceInForceMonths: SECURITY_POLICY_DEFAULT_MONTHS});
    // Once someone else approves it, it is the cadence in force.
    expect((await approve(SECURITY_AREA.patching, tokens.reviewer)).body.task).toMatchObject({state: SECURITY_TASK_STATE.current, cadenceInForceMonths: 60, dueOn: addMonthsIso(lapsed, 60)});
    // A clause cadence stays in force until a change to it is approved.
    expect((await change(SECURITY_AREA.penetrationTest, {cadenceMonths: 6})).body.task).toMatchObject({cadenceMonths: 6, cadenceInForceMonths: 12});
  });

  it('T07: only a passing result or reviewed evidence that has not expired counts, so an older pass or a closed failure never makes a task healthier', async () => {
    await setUp();
    const collectedOn = addDaysIso(today, -30);
    const evidenceId = (await callApi(tokens.contributor, 'POST', `${base()}/evidence`, {body: {title: 'Server patch report', collectedOn, expiresOn: addDaysIso(today, 5), url: 'https://it.example.test/patching/2026-11'}})).body.evidence.id;
    await change(SECURITY_AREA.patching, {evidenceIds: [evidenceId]});
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${evidenceId}/review`, {body: {version: 1}})).status).toBe(200);
    expect(await task(SECURITY_AREA.patching)).toMatchObject({state: SECURITY_TASK_STATE.current, lastEvidencedOn: collectedOn});
    // The evidence expires: it no longer evidences anything.
    await t.db.update(evidenceVersions).set({expiresOn: addDaysIso(today, -1)}).where(eq(evidenceVersions.evidenceId, evidenceId));
    expect(await task(SECURITY_AREA.patching)).toMatchObject({state: SECURITY_TASK_STATE.stale, lastEvidencedOn: null, dueOn: null});
    // Adding an older pass keeps it stale, judged by that pass alone.
    const older = addMonthsIso(today, -13);
    await importFile(csv(`patching,Patch tool (fictional),PA-2025-10,Servers,${older},pass,,`));
    expect(await task(SECURITY_AREA.patching)).toMatchObject({state: SECURITY_TASK_STATE.stale, lastEvidencedOn: older, dueOn: addMonthsIso(older, SECURITY_POLICY_DEFAULT_MONTHS)});

    // A failure closed on a rationale leaves the task with no evidence: a fail never evidences a task.
    await importFile(csv(`network_security,Firewall checker (fictional),NS-2026-1,Office firewall,${addDaysIso(today, -2)},fail,medium,Close the open admin port`));
    const failed = (await task(SECURITY_AREA.networkSecurity)).openFindings[0].id;
    expect((await callApi(tokens.owner, 'PATCH', `${base()}/findings/${failed}`, {body: {closureRationale: 'The admin port was closed when the firewall was replaced.'}})).status).toBe(200);
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/findings/${failed}/close`)).status).toBe(200);
    expect(await task(SECURITY_AREA.networkSecurity)).toMatchObject({state: SECURITY_TASK_STATE.noEvidence, openFindings: [], lastEvidencedOn: null, dueOn: null});
  });

  it('T07: a critical dependency notice lists the entity applications it affects with the remediation assigned on the notice, and an assignee who left is a gap', async () => {
    const person = await createPerson(t.db, workspaceA, {name: 'Avery Engineer', email: 'avery@example.test'});
    const app = async (name: string, isLinked: boolean) => {
      const created = (await callApi(keyA, 'POST', '/api/apps', {body: {name, kind: APP_KIND.saas, ownerId: person.id}})).body.app;
      if (isLinked) {
        expect((await callApi(tokens.contributor, 'POST', `${base()}/assets`, {body: {appId: created.id}})).status).toBe(201);
      }
      return created.id as string;
    };
    const portal = await app('Harbour Client Portal', true);
    const crm = await app('Harbour CRM', true);
    const archived = await app('Harbour Old Intranet', true);
    const elsewhere = await app('Cedar Wiki', false);
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${archived}/archive`)).status).toBe(200);
    const now = new Date();
    const notice = async (title: string, severity: string) => {
      const id = newId();
      await t.db.insert(notices).values({id, workspaceId: workspaceA, dedupeKey: `osv:${title}`, category: NOTICE_CATEGORY.security, severity, title, source: NOTICE_SOURCE.osv, sourceName: 'OSV', externalId: `GHSA-${title}`, origin: NOTICE_ORIGIN.external, firstSeenAt: now, lastSeenAt: now});
      return id;
    };
    const match = (noticeId: string, appId: string, values: Partial<typeof appNoticeMatches.$inferInsert> = {}) =>
      t.db.insert(appNoticeMatches).values({id: newId(), workspaceId: workspaceA, noticeId, appId, component: 'example-tls-lib', matchReason: 'Uses example-tls-lib 1.2', confidence: MATCH_CONFIDENCE.high, firstSeenAt: now, lastSeenAt: now, ...values});
    const critical = await notice('critical-tls', NOTICE_SEVERITY.critical);
    await match(critical, portal, {assigneeId: person.id, status: MATCH_STATUS.reviewing});
    await match(critical, crm);
    await match(critical, archived, {assigneeId: person.id});
    await match(critical, elsewhere, {assigneeId: person.id});
    await match(await notice('high-tls', NOTICE_SEVERITY.high), portal);
    await match(await notice('handled-tls', NOTICE_SEVERITY.critical), portal, {status: MATCH_STATUS.handled});

    expect((await overview()).notices).toEqual([
      {
        id: critical,
        title: 'critical-tls',
        externalId: 'GHSA-critical-tls',
        sourceUrl: null,
        apps: [
          {appId: crm, name: 'Harbour CRM', status: MATCH_STATUS.new, assignee: null, gap: NOTICE_REMEDIATION_GAP.unassigned},
          {appId: portal, name: 'Harbour Client Portal', status: MATCH_STATUS.reviewing, assignee: {id: person.id, name: 'Avery Engineer'}, gap: null},
        ],
      },
    ]);
    await t.db.update(people).set({status: PERSON_STATUS.left, leftOn: today}).where(eq(people.id, person.id));
    expect((await overview()).notices[0].apps[1]).toMatchObject({assignee: null, gap: NOTICE_REMEDIATION_GAP.assigneeLeft});
  });

  it('T07: no critical notice is only an all-clear while OSV.dev checks the entity applications and is up to date; otherwise it says not monitored or stale since when', async () => {
    const person = await createPerson(t.db, workspaceA, {name: 'Avery Engineer', email: 'avery@example.test'});
    const app = async (name: string) => (await callApi(keyA, 'POST', '/api/apps', {body: {name, kind: APP_KIND.saas, ownerId: person.id}})).body.app.id as string;
    const dependency = (appId: string, checkedAt: Date | null) => t.db.insert(appDependencies).values({id: newId(), workspaceId: workspaceA, appId, name: 'example-tls-lib', currentVersion: '1.2.0', checkedAt});
    const monitoring = async () => {
      const {notices: listed, noticeSource} = await overview();
      expect(listed).toEqual([]);
      expect(noticeSource.id).toBe(MONITORING_SOURCE_ID.osv);
      return noticeMonitoring(noticeSource, new Date()).title;
    };
    expect(await monitoring()).toBe('Not monitored');
    const portal = await app('Harbour Client Portal');
    expect((await callApi(tokens.contributor, 'POST', `${base()}/assets`, {body: {appId: portal}})).status).toBe(201);
    expect(await monitoring()).toBe('Not monitored');
    // Another entity's application, checked just now, says nothing about this one.
    await dependency(await app('Cedar Wiki'), new Date());
    await dependency(portal, null);
    expect(await monitoring()).toBe('Not monitored yet');
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await t.db.update(appDependencies).set({checkedAt: threeDaysAgo}).where(eq(appDependencies.appId, portal));
    expect(await monitoring()).toBe(`Stale since ${formatDate(threeDaysAgo.toISOString())}`);
    await t.db.update(appDependencies).set({checkedAt: new Date()}).where(eq(appDependencies.appId, portal));
    expect(await monitoring()).toBe('No open critical notices');
  });

  it('T07: a control only outside evidence can satisfy takes no imported result, opens no finding from one and stays pending until reviewed vault evidence is linked', async () => {
    await activate();
    await setUp();
    const file = csv(`training,Phishing simulator (fictional),TR-2026,All staff,${today},pass,,`, `data_protection,Privacy checker (fictional),DP-2026,Client files,${today},fail,high,Encrypt the archive`);
    const plan = (await dryRun(file)).body.plan;
    expect(plan.rows.map((row: {action: string; errors: string[]}) => [row.action, row.errors])).toEqual([
      [SECURITY_ROW_ACTION.error, [expect.stringContaining('This area needs evidence from the vault')]],
      [SECURITY_ROW_ACTION.error, [expect.stringContaining('This area needs evidence from the vault')]],
    ]);
    expect((await callApi(tokens.contributor, 'POST', `${security()}/results/import?planHash=${plan.planHash}`, {body: file, headers: CSV_HEADERS})).status).toBe(400);
    expect(await t.db.select().from(findings)).toEqual([]);
    expect(await task(SECURITY_AREA.training)).toMatchObject({isExternalOnly: true, state: SECURITY_TASK_STATE.noEvidence, lastEvidencedOn: null});
    expect(await controlStatus(TRAINING_CONTROL)).not.toBe(CONTROL_STATUS.verified);
    expect(await controlStatus(SECURITY_AREA_CONTROL[SECURITY_AREA.dataProtection])).not.toBe(CONTROL_STATUS.failed);

    const evidenceId = (await callApi(tokens.contributor, 'POST', `${base()}/evidence`, {body: {title: 'Security awareness training records', collectedOn: today, expiresOn: addDaysIso(today, 365), url: 'https://hr.example.test/training/2026'}})).body.evidence.id;
    expect((await change(SECURITY_AREA.training, {evidenceIds: [evidenceId]})).body.task).toMatchObject({state: SECURITY_TASK_STATE.noEvidence, evidence: [{id: evidenceId, isReviewed: false}]});
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${evidenceId}/review`, {body: {version: 1}})).status).toBe(200);
    expect(await task(SECURITY_AREA.training)).toMatchObject({state: SECURITY_TASK_STATE.current, lastEvidencedOn: today});
  });

  it('edge: importing the same results again, whatever the case of their tool and reference, adds nothing and opens no second finding, even once the first is closed', async () => {
    await setUp();
    const file = csv(`penetration_test,Pen Testers (fictional),PT-1,VPN gateway,${addDaysIso(today, -3)},fail,high,Patch the gateway`);
    await importFile(file);
    expect((await dryRun(file)).body.plan.counts).toEqual({add: 0, retest: 0, duplicate: 1, error: 0});
    expect((await importFile(file)).body.import).toEqual({added: 0, updated: 0, unchanged: 1, removed: 0});
    // Retested and closed, the same failure written in another case is still the one already imported.
    await importFile(csv(`penetration_test,Pen Testers (fictional),PT-1,VPN gateway,${addDaysIso(today, -1)},pass,,`));
    const [opened] = await t.db.select().from(findings);
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/findings/${opened.id}/close`)).status).toBe(200);
    expect((await importFile(file.replace('Pen Testers (fictional),PT-1', 'pen testers (fictional),pt-1'))).body.import).toEqual({added: 0, updated: 0, unchanged: 1, removed: 0});
    expect(await t.db.select().from(findings)).toHaveLength(1);
    expect(await t.db.select().from(securityResults)).toHaveLength(2);
  });

  it('edge: the dry run applies the rules the commit does to every cell, so a line break such as U+0085 in a reference or a NUL in a remediation is an error there and the commit refuses the file', async () => {
    await setUp();
    const file = csv(`penetration_test,Pen Testers (fictional),PT-\u00851,VPN gateway,${today},fail,high,Patch it`, `vulnerability_assessment,Nessus (fictional),VA-1,Client servers,${today},fail,high,Update\u0000 the TLS settings`);
    const plan = (await dryRun(file)).body.plan;
    expect(plan.rows.map((row: {action: string; errors: string[]}) => [row.action, row.errors])).toEqual([
      [SECURITY_ROW_ACTION.error, ['Reference must be one line of text']],
      [SECURITY_ROW_ACTION.error, ['Invalid remediation']],
    ]);
    expect((await callApi(tokens.contributor, 'POST', `${security()}/results/import?planHash=${plan.planHash}`, {body: file, headers: CSV_HEADERS})).status).toBe(400);
    expect(await t.db.select().from(securityResults)).toEqual([]);
    expect(await t.db.select().from(findings)).toEqual([]);
  });

  it('edge: a future date, a fail without a severity, a pass with one, an unknown area or two rows about one reference on one day are errors, and the commit refuses the file or a stale plan', async () => {
    await setUp();
    const file = csv(
      `penetration_test,Pen Testers (fictional),PT-1,VPN gateway,${addDaysIso(today, 1)},pass,,`,
      `penetration_test,Pen Testers (fictional),PT-2,VPN gateway,${today},fail,,`,
      `penetration_test,Pen Testers (fictional),PT-3,VPN gateway,${today},pass,high,`,
      `firewall_audit,Pen Testers (fictional),PT-4,VPN gateway,${today},pass,,`,
      `encryption,Key checker (fictional),EN-1,Laptops,2026-02-30,pass,,`,
      `encryption,Key checker (fictional),EN-2,Laptops,${today},pass,,`,
      `encryption,Key checker (fictional),en-2,Servers,${today},fail,low,`,
    );
    const plan = (await dryRun(file)).body.plan;
    expect(plan.rows.map((row: {action: string}) => row.action)).toEqual([...Array(5).fill(SECURITY_ROW_ACTION.error), SECURITY_ROW_ACTION.add, SECURITY_ROW_ACTION.error]);
    expect((await callApi(tokens.contributor, 'POST', `${security()}/results/import?planHash=${plan.planHash}`, {body: file, headers: CSV_HEADERS})).status).toBe(400);
    const good = csv(`encryption,Key checker (fictional),EN-2,Laptops,${today},pass,,`);
    const stale = (await dryRun(good)).body.plan.planHash;
    await importFile(csv(`encryption,Key checker (fictional),EN-3,Servers,${today},fail,low,`));
    expect((await callApi(tokens.contributor, 'POST', `${security()}/results/import?planHash=${stale}`, {body: csv(`encryption,Key checker (fictional),EN-3,Servers,${today},fail,low,`), headers: CSV_HEADERS})).status).toBe(400);
    expect(await t.db.select().from(securityResults)).toHaveLength(1);
  });

  it('edge: a clause cadence can only be made more frequent, and set back to the clause months it cites the clause again', async () => {
    await setUp();
    expect((await change(SECURITY_AREA.penetrationTest, {cadenceMonths: 18})).status).toBe(400);
    expect((await change(SECURITY_AREA.penetrationTest, {cadenceMonths: 6})).body.task).toMatchObject({cadenceBasis: CADENCE_BASIS.policy, cadenceMonths: 6, cadenceClause: null, gaps: expect.arrayContaining([SECURITY_TASK_GAP.cadenceUnapproved])});
    expect((await change(SECURITY_AREA.penetrationTest, {cadenceMonths: 12})).body.task).toMatchObject({cadenceBasis: CADENCE_BASIS.clause, cadenceClause: 'R2 9.1(h)', gaps: [SECURITY_TASK_GAP.owner]});
    expect((await change(SECURITY_AREA.patching, {cadenceMonths: 0})).status).toBe(400);
    expect((await change(SECURITY_AREA.patching, {cadenceMonths: 1.5})).status).toBe(400);
  });

  it('edge: an owner who left is a gap that does not block other changes, their name goes with their personal data, and an archived entity refuses every write', async () => {
    await setUp();
    expect((await change(SECURITY_AREA.patching, {ownerUserId: userIds.contributor})).body.task.owner).toEqual({id: userIds.contributor, name: 'Casey Contributor'});
    expect((await change(SECURITY_AREA.patching, {cadenceMonths: 1}, tokens.contributor)).status).toBe(200);
    await removeUser(t.db, workspaceA, userIds.contributor, SYSTEM_ACTOR);
    expect((await task(SECURITY_AREA.patching)).gaps).toContain(SECURITY_TASK_GAP.owner);
    expect((await change(SECURITY_AREA.patching, {cadenceMonths: 2}, tokens.owner)).status).toBe(200);
    expect((await t.db.select({name: securityTasks.cadenceSetByName}).from(securityTasks).where(eq(securityTasks.area, SECURITY_AREA.accessReview)))[0].name).toBe('Casey Contributor');
    const leaver = await createPerson(t.db, workspaceA, {name: 'Casey Contributor', email: 'casey@example.test'});
    await removePersonalData(t.db, workspaceA, leaver.id, SYSTEM_ACTOR);
    expect((await t.db.select({name: securityTasks.cadenceSetByName}).from(securityTasks).where(eq(securityTasks.area, SECURITY_AREA.accessReview)))[0].name).toBe(REMOVED_PERSON_NAME);

    expect((await callApi(tokens.admin, 'POST', `${base()}/archive`)).status).toBe(200);
    expect((await change(SECURITY_AREA.patching, {cadenceMonths: 3}, tokens.owner)).status).toBe(400);
    expect((await approve(SECURITY_AREA.patching, tokens.reviewer)).status).toBe(400);
    expect((await importFile(csv(`patching,Patch tool (fictional),PA-1,Servers,${today},pass,,`), tokens.owner)).status).toBe(400);
    expect((await overview()).tasks).toHaveLength(SECURITY_AREAS.length);
  });

  it('security: each person may send so many CSV files in a window, as for evidence uploads, counted before the file is read', async () => {
    await setUp();
    const notAFile = 'not,a,results,file';
    for (let sent = 0; sent < EVIDENCE_UPLOAD_RATE_LIMIT; sent += 1) {
      expect((await dryRun(notAFile)).status).toBe(400);
    }
    const refused = await dryRun(csv(`patching,Patch tool (fictional),PA-1,Servers,${today},pass,,`));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await callApi(tokens.contributor, 'POST', `${security()}/results/import?planHash=${'0'.repeat(64)}`, {body: notAFile, headers: CSV_HEADERS})).status).toBe(429);
    // Someone else is not held up by it.
    expect((await dryRun(csv(`patching,Patch tool (fictional),PA-1,Servers,${today},pass,,`), tokens.owner)).status).toBe(200);
  });
});
