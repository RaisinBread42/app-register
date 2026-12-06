import {and, eq} from 'drizzle-orm';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaAssessmentPage from '@/app/(register)/governance/cima/[entityId]/assessment/page';
import CimaEntityOverviewPage from '@/app/(register)/governance/cima/[entityId]/page';
import {
  APPLICABILITY,
  ASSESSMENT_CYCLE_STATE,
  ASSESSMENT_DOCUMENT_PURPOSE,
  ASSESSMENT_GAP,
  ASSESSMENT_STATUS,
  ATTESTATION_RESULT,
  AUDIT_ACTION,
  BOARD_ACTION_GAP,
  BOARD_ACTION_STATUS,
  CIMA_INCIDENT_MATERIALITY,
  CONTROL_STATUS,
  ENTITY_ROLE,
  ENV,
  EVIDENCE_STATE,
  FINDING_SEVERITY,
  LICENCE_TYPE,
  MEMBER_ROLE,
  PACK_KEY,
  READINESS_LEVEL,
  REMOVED_PERSON_NAME,
  SCAN_STATUS,
  type EntityRole,
} from '@/lib/constants';
import {callApi, fetchFromRoutes} from '@/lib/api/test/client';
import {cycleState, nextDueOn} from '@/lib/cima/assessment-cycle';
import {readiness as readinessOf, readinessLevel} from '@/lib/cima/readiness';
import {CIMA_CYBER_2023, type PackDefinition} from '@/lib/cima/packs';
import {todayIn} from '@/lib/contract-dates';
import {newId} from '@/lib/db/ids';
import {auditEvents, cimaAssessmentAttestations, cimaAssessmentSchedules, cimaAssessments, cimaBoardActions, evidenceVersions, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addDaysIso} from '@/lib/notice-alerts';
import {formatDate} from '@/lib/ui/register-view';
import {SYSTEM_ACTOR, userActor} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createPerson} from '@/lib/services/people';
import {removePersonalData} from '@/lib/services/personal-data';
import {loadControlPack, publishControlPack, reviewControlPack} from '@/lib/services/control-packs';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin, removeUser} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
let cookieToken = '';
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: cookieToken}), set: vi.fn(), delete: vi.fn()})}));

/** [101] CIMA annual self-assessments, attestations and the board through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const TIME_ZONE = 'America/Cayman';
const REVIEW_NOTE = 'Checked every clause against the April 2023 PDFs.';
/** An annual control (R2 5.3 sets the yearly baseline), one checked per event, and one the pack leaves to the entity to decide. */
const ANNUAL_REF = 'CIMA-R1-6.5.1';
const EVENT_REF = 'CIMA-R1-8.1';
const UNDECIDED_REF = 'CIMA-R1-2.2';
/** A small pack of three real controls, so a test can attest every one of them. */
const SMALL_PACK: PackDefinition = {...CIMA_CYBER_2023, controls: CIMA_CYBER_2023.controls.filter((control) => [ANNUAL_REF, EVENT_REF, UNDECIDED_REF].includes(control.controlRef))};
/** Words the register never uses about an entity: it keeps records, it does not judge them. */
const VERDICTS = /compliant|certified|CIMA-approved/i;

type Holder = 'owner' | 'contributor' | 'reviewer' | 'auditor';
const HOLDERS: [Holder, EntityRole, string, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner', 'olive@example.test'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor', 'casey@example.test'],
  ['reviewer', ENTITY_ROLE.independentReviewer, 'Ivy Reviewer', 'ivy@example.test'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor', 'ada@example.test'],
];

type Control = {id: string; controlRef: string; status: string; isApplicable: boolean};
type Assessment = {id: string; status: string; dueOn: string; controls: Control[]; gaps: string[]; participantUserIds: string[]; attestations: {controlRef: string; result: string}[]};

describe('[101] CIMA assessments, attestations and the board', () => {
  let workspaceA: string;
  let adminId: string;
  let tokens: Record<Holder | 'admin' | 'otherAdmin', string>;
  let userIds: Record<Holder, string>;
  let keyA: string;
  let harbour: string;
  let today: string;

  const base = (entity = harbour) => `/api/cima/entities/${entity}`;
  const register = async (token = tokens.auditor) => (await callApi(token, 'GET', `${base()}/assessments`)).body.register;
  const current = async (): Promise<Assessment> => (await register()).assessments[0];
  const controls = async () => (await callApi(tokens.owner, 'GET', `${base()}/controls`)).body;
  const controlOf = async (ref: string) => (await controls()).controls.find((row: {controlRef: string}) => row.controlRef === ref);
  const setSchedule = (body: object, token = tokens.owner) => callApi(token, 'POST', `${base()}/assessment-schedule`, {body});
  const start = (token = tokens.contributor) => callApi(token, 'POST', `${base()}/assessments`);
  const attest = (assessmentId: string, controlId: string, result: string, note?: string, token = tokens.contributor) =>
    callApi(token, 'POST', `${base()}/assessments/${assessmentId}/attestations`, {body: {controlId, result, note}});
  const step = (assessmentId: string, name: 'submit' | 'return' | 'approve', token: string, body: object = {}) => callApi(token, 'POST', `${base()}/assessments/${assessmentId}/${name}`, {body});
  const addEvidence = (body: object, token = tokens.contributor) => callApi(token, 'POST', `${base()}/evidence`, {body: {title: 'Backup restore test', collectedOn: today, expiresOn: addDaysIso(today, 365), ...body}});
  const recordDecision = (body: object, token = tokens.owner) => callApi(token, 'POST', `${base()}/board-decisions`, {body: {decidedOn: today, title: 'Fund a second backup site', ...body}});
  const signInPagesAs = (token: string) => {
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    cookieToken = token;
  };
  /** The primary buttons a person sees: closed dialogs (their Save buttons) left out. */
  const primaries = (html: string) =>
    [...html.replace(/<dialog\b(?![^>]*\sopen)[\s\S]*?<\/dialog>/g, '').matchAll(/data-variant="primary"[^>]*>(?:<span[^>]*>)*([^<]+)/g)].map((match) => match[1]);
  const eventsOf = async (action: string) => (await t.db.select().from(auditEvents).where(eq(auditEvents.action, action))).map(({fromValue, toValue, note, actor}) => ({fromValue, toValue, note, actor}));

  /** Loads, reviews and publishes the small pack as the compliance owner; the two controls that ask for something become applicable. */
  const activate = async () => {
    const owner = {userId: userIds.owner, isTenantAdmin: false};
    const actor = userActor('Olive Owner', userIds.owner);
    const definitions = {[PACK_KEY.cimaCyber2023]: SMALL_PACK};
    const loaded = await loadControlPack(t.db, workspaceA, harbour, {packKey: PACK_KEY.cimaCyber2023}, actor, owner, new Date(), definitions);
    await reviewControlPack(t.db, workspaceA, harbour, loaded.id, {note: REVIEW_NOTE}, actor, owner);
    await publishControlPack(t.db, workspaceA, harbour, loaded.id, {markObligationsApplicable: true}, actor, owner, new Date(), definitions);
  };
  /** The undecided control is decided as applicable, so every control of the pack is known. */
  const decideAll = async () => {
    const undecided = await controlOf(UNDECIDED_REF);
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${undecided.id}`, {body: {applicability: APPLICABILITY.applicable}})).status).toBe(200);
  };
  /** An approved schedule, an active pack with every control decided, and a started assessment. */
  const started = async (schedule: object = {}) => {
    await activate();
    await decideAll();
    expect((await setSchedule({firstDueOn: addDaysIso(today, 60), ...schedule})).status).toBe(200);
    expect((await start()).status).toBe(201);
    return current();
  };
  /** Every applicable control attested not satisfied (a note says why), by the contributor unless said otherwise. */
  const attestAll = async (assessment: Assessment, token = tokens.contributor) => {
    for (const control of assessment.controls.filter((row) => row.isApplicable)) {
      expect((await attest(assessment.id, control.id, ATTESTATION_RESULT.notSatisfied, 'Not tested this year', token)).status).toBe(200);
    }
  };

  beforeEach(async () => {
    t = await createTestDb();
    today = todayIn(TIME_ZONE, new Date());
    ({workspaceId: workspaceA, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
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
    vi.unstubAllGlobals();
  });

  it('AC1: an assessment holds policy documents, risk appetite, responsible personnel, control evidence, independent assurance and board decisions, with per-control attestations, an external assessment upload, findings and approval', async () => {
    const assessment = await started();
    expect(assessment).toMatchObject({status: ASSESSMENT_STATUS.draft, dueOn: addDaysIso(today, 60), packVersion: 1, requiresIndependence: true, startedByName: 'Casey Contributor'});
    // Nothing is recorded yet, and every missing part is a gap.
    expect(assessment.gaps).toEqual(
      expect.arrayContaining([ASSESSMENT_GAP.policyDocument, ASSESSMENT_GAP.riskAppetite, ASSESSMENT_GAP.personnel, ASSESSMENT_GAP.independentAssurance, ASSESSMENT_GAP.unattested]),
    );

    const annual = await controlOf(ANNUAL_REF);
    const policy = (await addEvidence({title: 'Information security policy v4', url: 'https://intranet.example.test/policies/infosec-v4'})).body.evidence.id;
    const assurance = (await addEvidence({title: 'Internal audit opinion 2026', url: 'https://audit.example.test/opinions/2026'})).body.evidence.id;
    const external = (await addEvidence({title: 'Penetration test report, Northwind Security', file: {name: 'pen-test.pdf', contentBase64: Buffer.from('%PDF-1.7\n%%EOF\n').toString('base64')}})).body.evidence.id;
    const restore = (await addEvidence({title: 'Quarterly restore test', url: 'https://backup.example.test/reports/q4', controlIds: [annual.id]})).body.evidence.id;
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${restore}/review`, {body: {version: 1}})).status).toBe(200);
    const changed = await callApi(tokens.contributor, 'PATCH', `${base()}/assessments/${assessment.id}`, {
      body: {
        riskAppetite: 'Low appetite for client data loss; moderate for service interruption under four hours.',
        documents: [
          {evidenceId: policy, purpose: ASSESSMENT_DOCUMENT_PURPOSE.policy},
          {evidenceId: assurance, purpose: ASSESSMENT_DOCUMENT_PURPOSE.independentAssurance},
          {evidenceId: external, purpose: ASSESSMENT_DOCUMENT_PURPOSE.externalAssessment},
        ],
        personnel: [{userId: userIds.owner, responsibility: 'Compliance owner'}],
      },
    });
    expect(changed.status).toBe(200);

    // Per-control attestations: satisfied where reviewed evidence stands behind it; a finding is opened where it does not.
    const byRef = Object.fromEntries((await current()).controls.map((row) => [row.controlRef, row]));
    expect((await attest(assessment.id, byRef[ANNUAL_REF].id, ATTESTATION_RESULT.satisfied)).status).toBe(200);
    const finding = await callApi(tokens.contributor, 'POST', `${base()}/findings`, {body: {title: 'No incident drill this year', severity: FINDING_SEVERITY.medium, source: 'Self-assessment', controlIds: [byRef[EVENT_REF].id]}});
    expect(finding.status).toBe(201);
    expect((await attest(assessment.id, byRef[EVENT_REF].id, ATTESTATION_RESULT.partiallySatisfied, 'Drill planned for March; finding opened')).status).toBe(200);
    expect((await attest(assessment.id, byRef[UNDECIDED_REF].id, ATTESTATION_RESULT.notSatisfied, 'Not yet in place', tokens.owner)).status).toBe(200);
    expect((await step(assessment.id, 'submit', tokens.contributor)).status).toBe(200);
    const approved = await step(assessment.id, 'approve', tokens.reviewer);
    expect(approved.status).toBe(200);

    const decision = await recordDecision({assessmentId: assessment.id, details: 'The board accepted the assessment and asked for the drill.'});
    expect(decision.status).toBe(201);
    const view = decision.body.register;
    const [held] = view.assessments;
    expect(held).toMatchObject({
      status: ASSESSMENT_STATUS.approved,
      riskAppetite: 'Low appetite for client data loss; moderate for service interruption under four hours.',
      personnel: [{user: {id: userIds.owner, name: 'Olive Owner'}, responsibility: 'Compliance owner'}],
      submittedByName: 'Casey Contributor',
      approvedByName: 'Ivy Reviewer',
      gaps: [],
    });
    expect(held.documents.map((row: {title: string; purpose: string}) => [row.purpose, row.title]).sort()).toEqual(
      [
        [ASSESSMENT_DOCUMENT_PURPOSE.externalAssessment, 'Penetration test report, Northwind Security'],
        [ASSESSMENT_DOCUMENT_PURPOSE.independentAssurance, 'Internal audit opinion 2026'],
        [ASSESSMENT_DOCUMENT_PURPOSE.policy, 'Information security policy v4'],
      ].sort(),
    );
    expect(held.attestations.map((row: {controlRef: string; result: string; evidenceState: string; isEvidenceReviewed: boolean}) => [row.controlRef, row.result, row.isEvidenceReviewed])).toEqual([
      [UNDECIDED_REF, ATTESTATION_RESULT.notSatisfied, false],
      [ANNUAL_REF, ATTESTATION_RESULT.satisfied, true],
      [EVENT_REF, ATTESTATION_RESULT.partiallySatisfied, false],
    ]);
    expect(view.latestApproved).toMatchObject({id: assessment.id, approvedByName: 'Ivy Reviewer'});
    expect(view.decisions).toMatchObject([{assessmentId: assessment.id, title: 'Fund a second backup site', recordedByName: 'Olive Owner'}]);
    // Every step is in the history; free text never is.
    expect(await eventsOf(AUDIT_ACTION.controlAttested)).toHaveLength(3);
    expect(await eventsOf(AUDIT_ACTION.assessmentApproved)).toEqual([{fromValue: ASSESSMENT_STATUS.submitted, toValue: ASSESSMENT_STATUS.approved, note: null, actor: 'Ivy Reviewer'}]);
    expect(JSON.stringify(await eventsOf(AUDIT_ACTION.assessmentChanged))).not.toContain('Low appetite');
    expect(JSON.stringify(view)).not.toMatch(VERDICTS);
  });

  it('T06: the annual assessment recurs from the approved schedule: once one is approved the next is due on its anniversary, and a cycle cannot be started twice', async () => {
    const assessment = await started({firstDueOn: addDaysIso(today, 10)});
    expect((await register()).cycle).toEqual({state: ASSESSMENT_CYCLE_STATE.dueSoon, dueOn: addDaysIso(today, 10)});
    // Due soon from 30 days before the due day, overdue the day after it.
    expect(['2027-02-28', '2027-03-01', '2027-03-31', '2027-04-01'].map((day) => cycleState('2027-03-31', day))).toEqual([
      ASSESSMENT_CYCLE_STATE.scheduled,
      ASSESSMENT_CYCLE_STATE.dueSoon,
      ASSESSMENT_CYCLE_STATE.dueSoon,
      ASSESSMENT_CYCLE_STATE.overdue,
    ]);
    // Each anniversary after the latest approved one; a schedule moved past it starts again from its own first date.
    expect([nextDueOn('2027-03-31', '2029-03-31'), nextDueOn('2030-06-30', '2029-03-31')]).toEqual(['2030-03-31', '2030-06-30']);
    const again = await start();
    expect(again.status).toBe(400);
    expect(again.body.error).toContain('already been started');
    await attestAll(assessment);
    expect((await step(assessment.id, 'submit', tokens.contributor)).status).toBe(200);
    expect((await step(assessment.id, 'approve', tokens.reviewer)).status).toBe(200);
    const nextYear = `${Number(addDaysIso(today, 10).slice(0, 4)) + 1}${addDaysIso(today, 10).slice(4)}`;
    expect((await register()).cycle).toEqual({state: ASSESSMENT_CYCLE_STATE.scheduled, dueOn: nextYear});
    const next = await start();
    expect(next.status).toBe(201);
    expect(next.body.register.assessments.map((row: Assessment) => [row.dueOn, row.status])).toEqual([
      [nextYear, ASSESSMENT_STATUS.draft],
      [addDaysIso(today, 10), ASSESSMENT_STATUS.approved],
    ]);
    // An assessment can only start once a person has approved a schedule.
    expect((await eventsOf(AUDIT_ACTION.assessmentScheduleSet)).map((event) => event.note).sort()).toEqual(['firstDueOn', 'hasMonthlyBoardPack', 'requiresIndependence']);
  });

  it('T06: an overdue assessment turns readiness red: its annual controls read overdue until the cycle is approved, while a per-event control does not', async () => {
    await activate();
    const before = await controls();
    expect(readinessLevel(before.readiness, ASSESSMENT_CYCLE_STATE.notScheduled)).toBe(READINESS_LEVEL.amber);
    expect((await setSchedule({firstDueOn: addDaysIso(today, -1)})).status).toBe(200);
    const view = await register();
    expect(view.cycle).toEqual({state: ASSESSMENT_CYCLE_STATE.overdue, dueOn: addDaysIso(today, -1)});
    const after = await controls();
    const statusOf = (ref: string) => after.controls.find((row: {controlRef: string}) => row.controlRef === ref).status;
    expect([statusOf(ANNUAL_REF), statusOf(EVENT_REF)]).toEqual([CONTROL_STATUS.overdue, CONTROL_STATUS.missingEvidence]);
    expect(after.readiness.byStatus[CONTROL_STATUS.overdue]).toBe(1);
    expect(readinessLevel(after.readiness, view.cycle.state)).toBe(READINESS_LEVEL.red);
    // Green only when every applicable control is verified and the cycle is on schedule; a control still to decide, or nothing applicable, is amber.
    const allVerified = readinessOf([CONTROL_STATUS.verified, CONTROL_STATUS.notApplicable]);
    expect(readinessLevel(allVerified, ASSESSMENT_CYCLE_STATE.scheduled)).toBe(READINESS_LEVEL.green);
    expect(readinessLevel(allVerified, ASSESSMENT_CYCLE_STATE.overdue)).toBe(READINESS_LEVEL.red);
    expect(readinessLevel(readinessOf([CONTROL_STATUS.verified, CONTROL_STATUS.pendingApplicability]), ASSESSMENT_CYCLE_STATE.scheduled)).toBe(READINESS_LEVEL.amber);
    expect(readinessLevel(readinessOf([CONTROL_STATUS.notApplicable]), ASSESSMENT_CYCLE_STATE.scheduled)).toBe(READINESS_LEVEL.amber);

    // Approving the overdue cycle moves the next one a year on, and the annual control reads its evidence again.
    await decideAll();
    expect((await start()).status).toBe(201);
    const assessment = await current();
    await attestAll(assessment);
    expect((await step(assessment.id, 'submit', tokens.contributor)).status).toBe(200);
    expect((await step(assessment.id, 'approve', tokens.owner)).status).toBe(200);
    expect((await register()).cycle.state).toBe(ASSESSMENT_CYCLE_STATE.scheduled);
    expect((await controlOf(ANNUAL_REF)).status).toBe(CONTROL_STATUS.missingEvidence);
  });

  it('T06: an uploaded file alone cannot satisfy a control: satisfied needs current evidence a person reviewed, and the control stays unverified until then', async () => {
    const assessment = await started();
    const annual = assessment.controls.find((row) => row.controlRef === ANNUAL_REF)!;
    const added = await addEvidence({title: 'Restore test export', file: {name: 'restore.pdf', contentBase64: Buffer.from('%PDF-1.7\n%%EOF\n').toString('base64')}, controlIds: [annual.id]});
    expect(added.status).toBe(201);
    // Even a clean, current file nobody has reviewed.
    await t.db.update(evidenceVersions).set({scanStatus: SCAN_STATUS.clean}).where(eq(evidenceVersions.evidenceId, added.body.evidence.id));
    expect((await controlOf(ANNUAL_REF)).status).toBe(CONTROL_STATUS.pendingReview);
    const refused = await attest(assessment.id, annual.id, ATTESTATION_RESULT.satisfied);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('an uploaded file alone does not satisfy a control');
    expect((await current()).attestations).toEqual([]);
    expect((await controlOf(ANNUAL_REF)).status).toBe(CONTROL_STATUS.pendingReview);

    expect((await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${added.body.evidence.id}/review`, {body: {version: 1}})).status).toBe(200);
    expect((await attest(assessment.id, annual.id, ATTESTATION_RESULT.satisfied)).status).toBe(200);
    expect((await current()).attestations).toMatchObject([{controlRef: ANNUAL_REF, result: ATTESTATION_RESULT.satisfied, evidenceState: EVIDENCE_STATE.current, isEvidenceReviewed: true}]);
  });

  it('T06: where independence is required nobody approves an assessment they took part in: not who started or submitted it, nor anyone who attested a control; an API key never approves', async () => {
    await activate();
    await decideAll();
    expect((await setSchedule({firstDueOn: addDaysIso(today, 60), requiresIndependence: true})).status).toBe(200);
    expect((await start(tokens.admin)).status).toBe(201);
    const assessment = await current();
    const [first, ...rest] = assessment.controls;
    expect((await attest(assessment.id, first.id, ATTESTATION_RESULT.notSatisfied, 'Not tested', tokens.owner)).status).toBe(200);
    await attestAll({...assessment, controls: rest});
    expect((await step(assessment.id, 'submit', tokens.contributor)).status).toBe(200);
    expect((await current()).participantUserIds.sort()).toEqual([adminId, userIds.owner, userIds.contributor].sort());

    const startedIt = await step(assessment.id, 'approve', tokens.admin);
    expect(startedIt.status).toBe(403);
    expect(startedIt.body.error).toContain('You started or submitted this assessment');
    const attestedIt = await step(assessment.id, 'approve', tokens.owner);
    expect(attestedIt.status).toBe(403);
    expect(attestedIt.body.error).toContain('Independence is required');
    expect((await step(assessment.id, 'approve', keyA)).status).toBe(403);
    expect((await current()).status).toBe(ASSESSMENT_STATUS.submitted);
    // The page hides Approve from everyone who took part; the reviewer's one primary step is Approve.
    const page = async (token: string) => {
      signInPagesAs(token);
      return renderToStaticMarkup(await CimaAssessmentPage({params: Promise.resolve({entityId: harbour})}));
    };
    for (const token of [tokens.admin, tokens.owner]) {
      const html = await page(token);
      expect(primaries(html)).toEqual([]);
      expect(html).toContain('You took part in this assessment, so someone else approves it.');
    }
    expect(primaries(await page(tokens.reviewer))).toEqual(['Approve']);
    expect((await step(assessment.id, 'approve', tokens.reviewer)).status).toBe(200);
    // A repeat of a one-way step is refused, not a silent success.
    expect((await step(assessment.id, 'approve', tokens.reviewer)).status).toBe(400);
  });

  it('T06: a board action stays open until someone other than whoever completed it verifies it', async () => {
    const decision = (await recordDecision({decidedOn: addDaysIso(today, -10)})).body.register.decisions[0];
    const added = await callApi(tokens.contributor, 'POST', `${base()}/board-decisions/${decision.id}/actions`, {body: {title: 'Price two backup sites', ownerUserId: userIds.owner, dueOn: addDaysIso(today, -1)}});
    expect(added.status).toBe(201);
    const actionOf = async () => (await register()).decisions[0].actions[0];
    const action = await actionOf();
    expect(action).toMatchObject({status: BOARD_ACTION_STATUS.open, isOpen: true, owner: {id: userIds.owner, name: 'Olive Owner'}, gaps: [BOARD_ACTION_GAP.overdue]});

    expect((await callApi(tokens.reviewer, 'POST', `${base()}/board-actions/${action.id}/verify`)).status).toBe(400);
    expect((await callApi(tokens.owner, 'POST', `${base()}/board-actions/${action.id}/complete`, {body: {note: 'Two quotes received'}})).status).toBe(200);
    expect(await actionOf()).toMatchObject({status: BOARD_ACTION_STATUS.completed, isOpen: true, completedByName: 'Olive Owner'});
    const own = await callApi(tokens.owner, 'POST', `${base()}/board-actions/${action.id}/verify`);
    expect(own.status).toBe(403);
    expect(own.body.error).toContain('someone else must verify it');
    expect((await callApi(keyA, 'POST', `${base()}/board-actions/${action.id}/verify`)).status).toBe(403);
    expect((await actionOf()).isOpen).toBe(true);

    expect((await callApi(tokens.reviewer, 'POST', `${base()}/board-actions/${action.id}/verify`)).status).toBe(200);
    expect(await actionOf()).toMatchObject({status: BOARD_ACTION_STATUS.verified, isOpen: false, verifiedByName: 'Ivy Reviewer', gaps: []});
    // Closed means closed.
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/board-actions/${action.id}/verify`)).status).toBe(400);
    expect((await callApi(tokens.owner, 'POST', `${base()}/board-actions/${action.id}/complete`, {body: {}})).status).toBe(400);
    expect(await eventsOf(AUDIT_ACTION.boardActionVerified)).toEqual([{fromValue: BOARD_ACTION_STATUS.completed, toValue: BOARD_ACTION_STATUS.verified, note: null, actor: 'Ivy Reviewer'}]);
  });

  it('AC4: the monthly board pack is an optional product default; switching it off does not remove the annual assessment', async () => {
    expect((await setSchedule({firstDueOn: addDaysIso(today, 60)})).status).toBe(200);
    const on = await register();
    expect(on.schedule).toMatchObject({hasMonthlyBoardPack: true, approvedByName: 'Olive Owner'});
    expect(on.monthlyBoardPackDueOn).not.toBeNull();
    const off = await setSchedule({hasMonthlyBoardPack: false});
    expect(off.status).toBe(200);
    expect(off.body.register).toMatchObject({schedule: {hasMonthlyBoardPack: false, firstDueOn: addDaysIso(today, 60)}, monthlyBoardPackDueOn: null, cycle: {state: ASSESSMENT_CYCLE_STATE.scheduled, dueOn: addDaysIso(today, 60)}});
    await activate();
    await decideAll();
    expect((await start()).status).toBe(201);
    expect(await eventsOf(AUDIT_ACTION.assessmentScheduleSet)).toContainEqual({fromValue: 'true', toValue: 'false', note: 'hasMonthlyBoardPack', actor: 'Olive Owner'});
  });

  it('AC3: the Overview leads with urgent incidents, then overdue actions and missing evidence, then what is coming up and the latest approved assessment; readiness shows pending applicability apart, application health stays separate, and there is one primary action', async () => {
    const assessment = await started({firstDueOn: addDaysIso(today, 10)});
    await attestAll(assessment);
    expect((await step(assessment.id, 'submit', tokens.contributor)).status).toBe(200);
    expect((await step(assessment.id, 'approve', tokens.reviewer)).status).toBe(200);
    // One control goes back to undecided: readiness shows it apart.
    const undecided = await controlOf(UNDECIDED_REF);
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${undecided.id}`, {body: {applicability: APPLICABILITY.pending}})).status).toBe(200);
    const decision = (await recordDecision({decidedOn: addDaysIso(today, -10)})).body.register.decisions[0];
    const actions = `${base()}/board-decisions/${decision.id}/actions`;
    expect((await callApi(tokens.contributor, 'POST', actions, {body: {title: 'Price two backup sites', ownerUserId: userIds.owner, dueOn: addDaysIso(today, -1)}})).status).toBe(201);
    expect((await callApi(tokens.contributor, 'POST', actions, {body: {title: 'Visit the second site', ownerUserId: userIds.owner, dueOn: addDaysIso(today, 5)}})).status).toBe(201);

    signInPagesAs(tokens.auditor);
    const calm = renderToStaticMarkup(await CimaEntityOverviewPage({params: Promise.resolve({entityId: harbour})}));
    const order = ['need attention', 'Overdue: Board action overdue: Price two backup sites', 'missing or stale evidence', 'Regulatory readiness', 'Coming up', 'Latest approved assessment', 'Application health'];
    expect(order.map((text) => calm.indexOf(text)).every((at, index, all) => at > -1 && (index === 0 || at > all[index - 1]))).toBe(true);
    expect(calm).toContain('1 still to decide whether they apply');
    expect(calm).toContain(`Annual assessment due ${formatDate(addDaysIso(today, 10))}`);
    expect(calm).toContain('Board action: Visit the second site');
    expect(calm).toContain('It is not part of regulatory readiness');
    expect(primaries(calm)).toEqual(['Review board actions']);
    expect(calm).not.toMatch(VERDICTS);

    // An urgent incident comes before everything else.
    const incident = await callApi(tokens.contributor, 'POST', `${base()}/incidents`, {body: {title: 'Ransomware on the file server', discoveredAt: '2026-12-01T10:00', materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial}});
    expect(incident.status).toBe(201);
    const urgent = renderToStaticMarkup(await CimaEntityOverviewPage({params: Promise.resolve({entityId: harbour})}));
    expect(urgent.indexOf('regulator notification for Ransomware on the file server')).toBeGreaterThan(-1);
    expect(urgent.indexOf('regulator notification for Ransomware on the file server')).toBeLessThan(urgent.indexOf('need attention'));
  });

  it('S02: attesting, signing off and setting the schedule need a signed-in person: an Admin API key gets 403 and changes nothing', async () => {
    const assessment = await started();
    const control = assessment.controls[0];
    expect((await attest(assessment.id, control.id, ATTESTATION_RESULT.notSatisfied, 'Not tested', keyA)).status).toBe(403);
    expect((await setSchedule({hasMonthlyBoardPack: false}, keyA)).status).toBe(403);
    expect((await step(assessment.id, 'submit', keyA)).status).toBe(403);
    expect((await recordDecision({}, keyA)).status).toBe(403);
    expect((await current()).attestations).toEqual([]);
    expect((await register()).schedule.hasMonthlyBoardPack).toBe(true);
    // A read-only auditor reads it all and changes nothing.
    expect((await attest(assessment.id, control.id, ATTESTATION_RESULT.notSatisfied, 'Not tested', tokens.auditor)).status).toBe(403);
    expect((await callApi(keyA, 'GET', `${base()}/assessments`)).status).toBe(200);
  });

  it('edge: an assessment with a control still to decide, or an applicable control not attested, cannot be submitted; a returned one goes back to draft with the reviewer’s note', async () => {
    await activate();
    expect((await setSchedule({firstDueOn: addDaysIso(today, 60)})).status).toBe(200);
    expect((await start()).status).toBe(201);
    let assessment = await current();
    expect(assessment.gaps).toContain(ASSESSMENT_GAP.pendingApplicability);
    await attestAll(assessment);
    const undecided = await step(assessment.id, 'submit', tokens.contributor);
    expect(undecided.status).toBe(400);
    expect(undecided.body.error).toContain('1 controls still to decide whether they apply, 0 applicable controls not attested');
    await decideAll();
    assessment = await current();
    expect((await step(assessment.id, 'submit', tokens.contributor)).body.error).toContain('0 controls still to decide whether they apply, 1 applicable controls not attested');
    await attestAll(assessment);
    expect((await step(assessment.id, 'submit', tokens.contributor)).status).toBe(200);
    expect((await attest(assessment.id, assessment.controls[0].id, ATTESTATION_RESULT.notSatisfied, 'Changed my mind')).status).toBe(400);
    expect((await step(assessment.id, 'return', tokens.reviewer, {})).status).toBe(400);
    expect((await step(assessment.id, 'return', tokens.reviewer, {note: 'Attach the drill report'})).status).toBe(200);
    expect(await current()).toMatchObject({status: ASSESSMENT_STATUS.draft, returnNote: 'Attach the drill report'});
  });

  it('edge: board dates make sense: no decision in the future, no action due before its decision, and an owner who leaves the workspace is a gap', async () => {
    expect((await recordDecision({decidedOn: addDaysIso(today, 1)})).status).toBe(400);
    expect((await recordDecision({decidedOn: '2026-02-30'})).status).toBe(400);
    const decision = (await recordDecision({decidedOn: addDaysIso(today, -10)})).body.register.decisions[0];
    const actions = `${base()}/board-decisions/${decision.id}/actions`;
    expect((await callApi(tokens.contributor, 'POST', actions, {body: {title: 'Price two sites', dueOn: addDaysIso(today, -11)}})).status).toBe(400);
    expect((await callApi(tokens.contributor, 'POST', actions, {body: {title: 'Price two sites', ownerUserId: userIds.auditor, dueOn: addDaysIso(today, 30)}})).status).toBe(201);
    await removeUser(t.db, workspaceA, userIds.auditor, SYSTEM_ACTOR);
    const [action] = (await register(tokens.owner)).decisions[0].actions;
    expect(action).toMatchObject({owner: null, gaps: [BOARD_ACTION_GAP.owner]});
  });

  it("[41] removing a person's personal data replaces their copied name on the schedule, assessments, attestations and board records, and keeps the user ids", async () => {
    const assessment = await started();
    await attestAll(assessment);
    expect((await step(assessment.id, 'submit', tokens.contributor)).status).toBe(200);
    expect((await step(assessment.id, 'approve', tokens.reviewer)).status).toBe(200);
    const decision = (await recordDecision({assessmentId: assessment.id})).body.register.decisions[0];
    expect((await callApi(tokens.contributor, 'POST', `${base()}/board-decisions/${decision.id}/actions`, {body: {title: 'Price two backup sites'}})).status).toBe(201);
    const [action] = (await register(tokens.owner)).decisions[0].actions;
    expect((await callApi(tokens.contributor, 'POST', `${base()}/board-actions/${action.id}/complete`, {body: {note: 'Two quotes received'}})).status).toBe(200);
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/board-actions/${action.id}/verify`)).status).toBe(200);
    for (const [, , name, email] of HOLDERS.slice(0, 3)) {
      const person = await createPerson(t.db, workspaceA, {name, email});
      await removePersonalData(t.db, workspaceA, person.id, SYSTEM_ACTOR);
    }
    const everything = JSON.stringify((await callApi(tokens.admin, 'GET', `${base()}/assessments`)).body);
    for (const [, , name] of HOLDERS.slice(0, 3)) {
      expect(everything).not.toContain(name);
    }
    const [schedule] = await t.db.select().from(cimaAssessmentSchedules).where(eq(cimaAssessmentSchedules.entityId, harbour));
    expect(schedule).toMatchObject({approvedByUserId: userIds.owner, approvedByName: REMOVED_PERSON_NAME});
    const [row] = await t.db.select().from(cimaAssessments).where(eq(cimaAssessments.id, assessment.id));
    expect(row).toMatchObject({startedByUserId: userIds.contributor, startedByName: REMOVED_PERSON_NAME, submittedByName: REMOVED_PERSON_NAME, approvedByUserId: userIds.reviewer, approvedByName: REMOVED_PERSON_NAME});
    const attestations = await t.db.select().from(cimaAssessmentAttestations).where(eq(cimaAssessmentAttestations.assessmentId, assessment.id));
    expect(attestations.map((entry) => [entry.attestedByUserId, entry.attestedByName])).toEqual(attestations.map(() => [userIds.contributor, REMOVED_PERSON_NAME]));
    const [verified] = await t.db.select().from(cimaBoardActions).where(eq(cimaBoardActions.id, action.id));
    expect(verified).toMatchObject({completedByUserId: userIds.contributor, completedByName: REMOVED_PERSON_NAME, verifiedByUserId: userIds.reviewer, verifiedByName: REMOVED_PERSON_NAME});
  });

  it('edge: an archived entity refuses every assessment and board change, and an assessment of another entity is not found', async () => {
    const assessment = await started();
    const cedar = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Mutual Fund', licenceType: LICENCE_TYPE.mutualFund}})).body.entity.id;
    expect((await callApi(tokens.admin, 'PATCH', `${base(cedar)}/assessments/${assessment.id}`, {body: {riskAppetite: 'Moved across'}})).status).toBe(404);
    expect((await callApi(tokens.admin, 'POST', `${base(cedar)}/board-decisions`, {body: {decidedOn: today, title: 'Moved', assessmentId: assessment.id}})).status).toBe(400);
    expect((await callApi(tokens.admin, 'POST', `${base()}/archive`)).status).toBe(200);
    const refused = await callApi(tokens.admin, 'PATCH', `${base()}/assessments/${assessment.id}`, {body: {riskAppetite: 'After archiving'}});
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('archived');
    expect((await recordDecision({}, tokens.admin)).status).toBe(400);
    const [row] = await t.db.select().from(auditEvents).where(and(eq(auditEvents.action, AUDIT_ACTION.assessmentChanged), eq(auditEvents.subjectId, assessment.id)));
    expect(row).toBeUndefined();
  });
});
