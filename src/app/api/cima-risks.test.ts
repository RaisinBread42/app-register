import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaRisksPage from '@/app/(register)/governance/cima/[entityId]/risks/page';
import {
  ARRANGEMENT_CRITICALITY,
  ARRANGEMENT_GAP,
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  DEFAULT_ENTITY_TIME_ZONE,
  DEFAULT_REVIEW_MONTHS,
  DUE_DILIGENCE_AREA,
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_NOTE,
  DUE_DILIGENCE_RESULT,
  DUE_DILIGENCE_STATUS,
  ENTITY_ROLE,
  ENV,
  EXCEPTION_STATUS,
  LICENCE_TYPE,
  MATERIALITY,
  MEMBER_ROLE,
  PERSON_STATUS,
  REMOVED_PERSON_NAME,
  RISK_APPROVAL_NOTE,
  RISK_GAP,
  RISK_TREATMENT,
  dueDiligenceAreaNote,
  DUE_DILIGENCE_AREA_FIELD,
} from '@/lib/constants';
import {callApi, fetchFromRoutes} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, cimaArrangements, cimaDueDiligenceExceptions, cimaRisks, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {todayIn} from '@/lib/contract-dates';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {addMonthsIso} from '@/lib/services/cima-risks';
import {personFootprint} from '@/lib/services/leavers';
import {createPerson, updatePerson} from '@/lib/services/people';
import {removePersonalData} from '@/lib/services/personal-data';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
let cookieToken = '';
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: cookieToken}), set: vi.fn(), delete: vi.fn()})}));

/** [99] The CIMA risk register and due diligence through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const NOT_FOUND_PAGE = 'NEXT_HTTP_ERROR_FALLBACK;404';
const DAY_MS = 24 * 60 * 60 * 1000;
/** A day `days` after `iso`, as YYYY-MM-DD. */
const daysAfter = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** Today in the entity's time zone (the default, the Cayman Islands): the day every [99] date is checked against. */
const entityToday = () => todayIn(DEFAULT_ENTITY_TIME_ZONE, new Date());

describe('[99] CIMA risk register and due diligence API', () => {
  let tokens: Record<'owner' | 'contributor' | 'reviewer' | 'auditor' | 'noRole', string>;
  let apiKey: string;
  let workspaceA: string;
  let entity: string;
  let ownerId: string;
  let provider: string;

  const base = () => `/api/cima/entities/${entity}`;
  const as = (who: keyof typeof tokens, method: string, url: string, body?: unknown) => callApi(tokens[who], method, url, {body});
  const addRisk = async (body: Record<string, unknown>) => {
    const call = await as('contributor', 'POST', `${base()}/risks`, body);
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.risk;
  };
  const addArrangement = async (body: Record<string, unknown> = {}) => {
    const call = await as('contributor', 'POST', `${base()}/providers/${provider}/arrangements`, {
      service: 'Hosting',
      materiality: MATERIALITY.material,
      materialityRationale: 'Client data',
      criticality: ARRANGEMENT_CRITICALITY.medium,
      ownerId,
      serviceCountries: ['KY'],
      dataLocations: ['KY'],
      exitPlan: 'Move to the standby region',
      contractUrl: 'https://contracts.example.test/hosting',
      ...body,
    });
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.arrangement;
  };
  const record = (arrangementId: string, area: string, result: string = DUE_DILIGENCE_RESULT.satisfactory, extra: Record<string, unknown> = {}) =>
    as('contributor', 'PATCH', `${base()}/arrangements/${arrangementId}/due-diligence`, {area, result, ...extra});
  const recordAll = async (arrangementId: string, areas: readonly string[] = DUE_DILIGENCE_AREAS) => {
    for (const area of areas) {
      const call = await record(arrangementId, area);
      expect(call.status, JSON.stringify(call.body)).toBe(200);
    }
  };
  const review = (arrangementId: string, who: keyof typeof tokens = 'reviewer') => as(who, 'POST', `${base()}/arrangements/${arrangementId}/due-diligence/review`);
  const arrangementNow = async (arrangementId: string) => {
    const {providers} = (await as('auditor', 'GET', `${base()}/providers`)).body;
    return providers[0].arrangements.find((arrangement: {id: string}) => arrangement.id === arrangementId);
  };
  const setPolicy = (body: Record<string, unknown>, who: keyof typeof tokens = 'owner') => as(who, 'PATCH', `${base()}/risk-policy`, body);

  beforeEach(async () => {
    t = await createTestDb();
    let adminId: string;
    ({workspaceId: workspaceA, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
    const member = (name: string, email: string) => addUser(t.db, workspaceA, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const ids = {
      contributor: await member('Casey Contributor', 'casey@example.test'),
      reviewer: await member('Ivy Reviewer', 'ivy@example.test'),
      auditor: await member('Ada Auditor', 'ada@example.test'),
    };
    await member('Noah Member', 'noah@example.test');
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {
      owner: await token('morgan@example.test'),
      contributor: await token('casey@example.test'),
      reviewer: await token('ivy@example.test'),
      auditor: await token('ada@example.test'),
      noRole: await token('noah@example.test'),
    };
    apiKey = (await createApiKey(t.db, workspaceA, 'Admin script')).key;
    ownerId = (await createPerson(t.db, workspaceA, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    entity = (await callApi(tokens.owner, 'POST', '/api/cima/entities', {body: {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: adminId}})).body.entity.id;
    for (const [who, role] of [['contributor', ENTITY_ROLE.contributor], ['reviewer', ENTITY_ROLE.independentReviewer], ['auditor', ENTITY_ROLE.readOnlyAuditor]] as const) {
      expect((await callApi(tokens.owner, 'POST', `${base()}/roles`, {body: {userId: ids[who], role}})).status).toBe(201);
    }
    provider = (await as('contributor', 'POST', `${base()}/providers`, {legalName: 'Northwind Cloud Ltd'})).body.provider.id;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC1: a risk records inherent and residual likelihood and impact (1–5), rationale, controls, treatment, owner, review date and approval; its score is likelihood × impact and every change is in its history', async () => {
    const reviewOn = addMonthsIso(entityToday(), 6);
    const fields = {
      title: 'Loss of the client portal hosting',
      inherentLikelihood: 3,
      inherentImpact: 5,
      residualLikelihood: 2,
      residualImpact: 4,
      rationale: 'Single region, client data',
      controls: 'Standby region, tested quarterly',
      treatment: RISK_TREATMENT.mitigate,
      ownerId,
      reviewOn,
    };
    const risk = await addRisk(fields);
    const {ownerId: owner, ...recorded} = fields;
    expect(risk).toMatchObject({...recorded, owner: {id: owner, name: 'Priya Natarajan'}, inherentScore: 15, residualScore: 8, approvedAt: null, gaps: [RISK_GAP.notApproved]});
    const approved = await as('reviewer', 'POST', `${base()}/risks/${risk.id}/approve`);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.risk).toMatchObject({approvedByName: 'Ivy Reviewer', gaps: []});
    expect(approved.body.risk.approvedAt).toEqual(expect.any(String));
    // Each change, from what to what; free text by name only, and nobody's name or email in any audit event.
    expect((await as('contributor', 'PATCH', `${base()}/risks/${risk.id}`, {treatment: RISK_TREATMENT.transfer, controls: 'Cyber insurance'})).status).toBe(200);
    const detail = (await as('auditor', 'GET', `${base()}/risks/${risk.id}`)).body.risk;
    expect(detail.history.map((event: {action: string; note: string | null; fromValue: string | null; toValue: string | null}) => [event.action, event.note, event.fromValue, event.toValue])).toEqual([
      [AUDIT_ACTION.riskChanged, RISK_APPROVAL_NOTE, expect.any(String), null],
      [AUDIT_ACTION.riskChanged, 'controls', null, null],
      [AUDIT_ACTION.riskChanged, 'treatment', RISK_TREATMENT.mitigate, RISK_TREATMENT.transfer],
      [AUDIT_ACTION.riskApproved, null, null, '8'],
      [AUDIT_ACTION.riskAdded, null, null, null],
    ]);
    expect(detail.gaps).toEqual([RISK_GAP.notApproved]);
    expect(JSON.stringify(await t.db.select().from(auditEvents))).not.toMatch(/Priya|priya@example\.test|Cyber insurance|Single region/);
  });

  it('T05: likelihood 4 × impact 5 scores 20; a rating outside 1 to 5 or not whole is refused, and an unknown rating is a gap', async () => {
    const risk = await addRisk({title: 'Ransomware on the file server', inherentLikelihood: 4, inherentImpact: 5});
    expect(risk).toMatchObject({inherentScore: 20, residualScore: null, isEscalated: null});
    expect(risk.gaps).toEqual(expect.arrayContaining([RISK_GAP.residualUnknown, RISK_GAP.treatmentMissing, RISK_GAP.ownerMissing, RISK_GAP.reviewDateMissing]));
    for (const rating of [0, 6, 2.5, '4']) {
      expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'Refused', inherentLikelihood: rating, inherentImpact: 3})).status).toBe(400);
    }
  });

  it('T05: a residual score above the approved tolerance escalates; without an approved tolerance it is not checked, never within', async () => {
    const above = await addRisk({title: 'Provider outage', inherentLikelihood: 5, inherentImpact: 4, residualLikelihood: 4, residualImpact: 4});
    const at = await addRisk({title: 'Phishing', inherentLikelihood: 4, inherentImpact: 4, residualLikelihood: 3, residualImpact: 4});
    expect([above.isEscalated, at.isEscalated]).toEqual([null, null]);
    // A tolerance needs the date and the decision that approved it, and is the entity's compliance owner's to set.
    expect((await setPolicy({tolerance: 12})).status).toBe(400);
    expect((await setPolicy({tolerance: 12, toleranceApprovedOn: daysAfter(entityToday(), 1), toleranceApproval: 'Board minute 2026-11'})).status).toBe(400);
    const approvedOn = daysAfter(entityToday(), -7);
    expect((await setPolicy({tolerance: 12, toleranceApprovedOn: approvedOn, toleranceApproval: 'Board minute 2026-11'}, 'contributor')).status).toBe(403);
    const set = await setPolicy({tolerance: 12, toleranceApprovedOn: approvedOn, toleranceApproval: 'Board minute 2026-11'});
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    const {risks} = (await as('auditor', 'GET', `${base()}/risks`)).body;
    expect(risks.map((risk: {title: string; residualScore: number; isEscalated: boolean}) => [risk.title, risk.residualScore, risk.isEscalated])).toEqual([
      ['Provider outage', 16, true],
      ['Phishing', 12, false],
    ]);
    // A new value is a new decision of the governing body: the earlier date and reference never approve it.
    expect((await setPolicy({tolerance: 25})).status).toBe(400);
    expect((await setPolicy({tolerance: 25, toleranceApprovedOn: approvedOn, toleranceApproval: 'Board minute 2026-11'})).status).toBe(400);
    expect((await setPolicy({tolerance: 25, toleranceApprovedOn: entityToday(), toleranceApproval: 'Board minute 2026-11'})).status).toBe(400);
    expect((await setPolicy({tolerance: 25, toleranceApprovedOn: entityToday(), toleranceApproval: 'Board minute 2026-12'})).status).toBe(200);
    const events = (await t.db.select().from(auditEvents)).filter((event) => event.action === AUDIT_ACTION.riskPolicyChanged);
    expect(events.map((event) => [event.note, event.fromValue, event.toValue])).toEqual(
      expect.arrayContaining([
        ['tolerance', '12', '25'],
        ['toleranceApprovedOn', approvedOn, entityToday()],
        ['toleranceApproval', 'Board minute 2026-11', 'Board minute 2026-12'],
      ]),
    );
  });

  it('T05: a provider without due diligence cannot be marked reviewed; once every area is recorded it can, and the arrangement takes its status from that review only', async () => {
    const arrangement = await addArrangement();
    expect(arrangement.gaps).toEqual([ARRANGEMENT_GAP.dueDiligenceMissing]);
    expect((await review(arrangement.id)).status).toBe(400);
    await recordAll(arrangement.id, DUE_DILIGENCE_AREAS.filter((area) => area !== DUE_DILIGENCE_AREA.exit));
    const refused = await review(arrangement.id);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain(DUE_DILIGENCE_AREA.exit);
    expect((await arrangementNow(arrangement.id)).dueDiligenceStatus).toBe(DUE_DILIGENCE_STATUS.inProgress);
    // One source of truth: the status and its dates are not set by hand on the arrangement.
    expect((await as('contributor', 'PATCH', `${base()}/arrangements/${arrangement.id}`, {dueDiligenceStatus: DUE_DILIGENCE_STATUS.complete})).status).toBe(400);
    expect((await as('contributor', 'POST', `${base()}/providers/${provider}/arrangements`, {service: 'Email', nextReviewOn: '2030-01-01'})).status).toBe(400);
    await recordAll(arrangement.id, [DUE_DILIGENCE_AREA.exit]);
    // Marking reviewed is an approval: not a contributor's, not an API key's.
    expect((await review(arrangement.id, 'contributor')).status).toBe(403);
    expect((await callApi(apiKey, 'POST', `${base()}/arrangements/${arrangement.id}/due-diligence/review`)).status).toBe(403);
    const reviewed = await review(arrangement.id);
    expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(200);
    expect(reviewed.body.arrangement).toMatchObject({
      dueDiligenceStatus: DUE_DILIGENCE_STATUS.complete,
      dueDiligenceOn: entityToday(),
      nextReviewOn: addMonthsIso(entityToday(), DEFAULT_REVIEW_MONTHS),
      gaps: [],
    });
    // Reviewing again is refused; recording a changed area reopens it for review.
    expect((await review(arrangement.id)).status).toBe(400);
    expect((await record(arrangement.id, DUE_DILIGENCE_AREA.security, DUE_DILIGENCE_RESULT.concern, {notes: 'Pen test findings open'})).status).toBe(200);
    expect(await arrangementNow(arrangement.id)).toMatchObject({dueDiligenceStatus: DUE_DILIGENCE_STATUS.inProgress, gaps: [ARRANGEMENT_GAP.dueDiligenceMissing]});
  });

  it('T05: an exception covers the gap only once someone else approves it, never erases it, and an expired exception reopens the gap', async () => {
    const arrangement = await addArrangement();
    const expiresOn = daysAfter(entityToday(), 2);
    // The compliance owner asks; they may approve, but not their own exception.
    const asked = await as('owner', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions`, {reason: 'Provider audit report due next month', expiresOn});
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const [exception] = asked.body.arrangement.dueDiligenceExceptions;
    expect(exception).toMatchObject({status: EXCEPTION_STATUS.pending, requestedByName: 'Morgan Admin', approvedAt: null, expiresOn});
    expect(asked.body.arrangement).toMatchObject({gaps: [ARRANGEMENT_GAP.dueDiligenceMissing], exceptedGaps: []});
    const approvePath = `${base()}/arrangements/${arrangement.id}/exceptions/${exception.id}/approve`;
    expect((await as('owner', 'POST', approvePath)).status).toBe(403);
    expect((await callApi(apiKey, 'POST', approvePath)).status).toBe(403);
    const approved = await as('reviewer', 'POST', approvePath);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.arrangement).toMatchObject({gaps: [ARRANGEMENT_GAP.dueDiligenceMissing], exceptedGaps: [ARRANGEMENT_GAP.dueDiligenceMissing]});
    expect(approved.body.arrangement.dueDiligenceExceptions[0]).toMatchObject({status: EXCEPTION_STATUS.inForce, approvedByName: 'Ivy Reviewer', coveredGaps: [ARRANGEMENT_GAP.dueDiligenceMissing]});
    expect((await as('reviewer', 'POST', approvePath)).status).toBe(400);
    // Its history keeps from and to.
    const history = (await as('auditor', 'GET', `${base()}/providers/${provider}`)).body.provider.history.map((event: {action: string; note: string; fromValue: string; toValue: string}) => [event.action, event.note, event.fromValue, event.toValue]);
    expect(history.slice(0, 2)).toEqual([
      [AUDIT_ACTION.dueDiligenceExceptionApproved, DUE_DILIGENCE_NOTE.exceptionStatus, EXCEPTION_STATUS.pending, EXCEPTION_STATUS.inForce],
      [AUDIT_ACTION.dueDiligenceExceptionRequested, DUE_DILIGENCE_NOTE.expiresOn, null, expiresOn],
    ]);
    // In force through its expiry day in the entity's time zone (the Cayman Islands, five hours behind UTC), not UTC's.
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date(`${daysAfter(expiresOn, 1)}T04:59:59Z`));
    expect((await arrangementNow(arrangement.id)).exceptedGaps).toEqual([ARRANGEMENT_GAP.dueDiligenceMissing]);
    // From the next day there: the gap is open again, and the exception cannot be approved back into force.
    vi.setSystemTime(new Date(`${daysAfter(expiresOn, 1)}T05:00:00Z`));
    const later = await arrangementNow(arrangement.id);
    expect(later).toMatchObject({gaps: [ARRANGEMENT_GAP.dueDiligenceMissing], exceptedGaps: []});
    expect(later.dueDiligenceExceptions[0].status).toBe(EXCEPTION_STATUS.expired);
  });

  it('T05: a high-risk provider can have a shorter review interval than the others', async () => {
    expect((await setPolicy({reviewMonths: 12, highRiskReviewMonths: 18})).status).toBe(400);
    expect((await setPolicy({highRiskReviewMonths: 6})).status).toBe(200);
    const critical = await addArrangement({service: 'Core banking hosting', criticality: ARRANGEMENT_CRITICALITY.critical});
    const low = await addArrangement({service: 'Office printing', criticality: ARRANGEMENT_CRITICALITY.low});
    for (const arrangement of [critical, low]) {
      await recordAll(arrangement.id);
      expect((await review(arrangement.id)).status).toBe(200);
    }
    expect((await arrangementNow(critical.id)).nextReviewOn).toBe(addMonthsIso(entityToday(), 6));
    expect((await arrangementNow(low.id)).nextReviewOn).toBe(addMonthsIso(entityToday(), 12));
    // Raised to critical after its review, it is due on the shorter interval from that review; lowered again, no later.
    for (const criticality of [ARRANGEMENT_CRITICALITY.critical, ARRANGEMENT_CRITICALITY.low]) {
      expect((await as('contributor', 'PATCH', `${base()}/arrangements/${low.id}`, {criticality})).status).toBe(200);
      expect((await arrangementNow(low.id)).nextReviewOn).toBe(addMonthsIso(entityToday(), 6));
    }
  });

  it('unknown is a gap: an arrangement marked complete before [99] with an area unrecorded or no next review shows its due diligence missing, and is not rewritten', async () => {
    const arrangement = await addArrangement();
    // As [97] let anyone write them: an active arrangement marked complete, with no area recorded and no next review.
    const legacy = {status: ARRANGEMENT_STATUS.active, dueDiligenceStatus: DUE_DILIGENCE_STATUS.complete, dueDiligenceOn: daysAfter(entityToday(), -30), nextReviewOn: null};
    await t.db.update(cimaArrangements).set(legacy).where(eq(cimaArrangements.id, arrangement.id));
    expect(await arrangementNow(arrangement.id)).toMatchObject({...legacy, dueDiligenceChecks: [], gaps: [ARRANGEMENT_GAP.dueDiligenceMissing]});
    // Every area recorded, still no next review: missing. A next review set as well: done.
    await recordAll(arrangement.id);
    await t.db.update(cimaArrangements).set(legacy).where(eq(cimaArrangements.id, arrangement.id));
    expect((await arrangementNow(arrangement.id)).gaps).toEqual([ARRANGEMENT_GAP.dueDiligenceMissing]);
    await t.db.update(cimaArrangements).set({nextReviewOn: addMonthsIso(entityToday(), 11)}).where(eq(cimaArrangements.id, arrangement.id));
    expect((await arrangementNow(arrangement.id)).gaps).toEqual([]);
  });

  it('review before approval: an arrangement starts proposed and becomes active only once its due diligence is reviewed or an approved exception is in force; one not material needs neither', async () => {
    const proposed = await addArrangement();
    expect(proposed.status).toBe(ARRANGEMENT_STATUS.proposed);
    const create = (body: Record<string, unknown>) => as('contributor', 'POST', `${base()}/providers/${provider}/arrangements`, {service: 'Email', status: ARRANGEMENT_STATUS.active, ...body});
    const refused = await create({materiality: MATERIALITY.material});
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/due diligence is reviewed/);
    expect((await create({})).status).toBe(400);
    expect((await create({materiality: MATERIALITY.notMaterial, materialityRationale: 'No client data'})).status).toBe(201);
    const activate = (arrangementId: string) => as('contributor', 'PATCH', `${base()}/arrangements/${arrangementId}`, {status: ARRANGEMENT_STATUS.active});
    expect((await activate(proposed.id)).status).toBe(400);
    // An exception asked for is not enough; approved by someone else and in force, it is.
    const asked = await as('contributor', 'POST', `${base()}/arrangements/${proposed.id}/exceptions`, {reason: 'Go-live before the audit report', expiresOn: daysAfter(entityToday(), 30)});
    expect((await activate(proposed.id)).status).toBe(400);
    expect((await as('reviewer', 'POST', `${base()}/arrangements/${proposed.id}/exceptions/${asked.body.arrangement.dueDiligenceExceptions[0].id}/approve`)).status).toBe(200);
    const live = await activate(proposed.id);
    expect(live.status, JSON.stringify(live.body)).toBe(200);
    expect(live.body.arrangement).toMatchObject({status: ARRANGEMENT_STATUS.active, gaps: [ARRANGEMENT_GAP.dueDiligenceMissing], exceptedGaps: [ARRANGEMENT_GAP.dueDiligenceMissing]});
    // Or once its review is done.
    const reviewedFirst = await addArrangement({service: 'Backup'});
    await recordAll(reviewedFirst.id);
    expect((await review(reviewedFirst.id)).status).toBe(200);
    expect((await activate(reviewedFirst.id)).status).toBe(200);
  });

  it('an exception covers only the gaps it was approved for, and ends once the review is done', async () => {
    const arrangement = await addArrangement();
    const ask = async (reason: string) => {
      const asked = await as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions`, {reason, expiresOn: addMonthsIso(entityToday(), 6)});
      expect(asked.status, JSON.stringify(asked.body)).toBe(201);
      return asked.body.arrangement.dueDiligenceExceptions[0].id;
    };
    const approve = (exceptionId: string) => as('reviewer', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions/${exceptionId}/approve`);
    expect((await approve(await ask('Waiting for the SOC 2 report'))).body.arrangement.exceptedGaps).toEqual([ARRANGEMENT_GAP.dueDiligenceMissing]);
    await recordAll(arrangement.id);
    const reviewed = (await review(arrangement.id)).body.arrangement;
    expect(reviewed).toMatchObject({gaps: [], exceptedGaps: []});
    expect(reviewed.dueDiligenceExceptions[0].status).toBe(EXCEPTION_STATUS.ended);
    // With no gap there is nothing to except.
    expect((await as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions`, {reason: 'Just in case', expiresOn: addMonthsIso(entityToday(), 6)})).status).toBe(400);
    // The next review falls due (its date set as if passed): an exception approved now covers being overdue only.
    await t.db.update(cimaArrangements).set({nextReviewOn: daysAfter(entityToday(), -1)}).where(eq(cimaArrangements.id, arrangement.id));
    const approved = (await approve(await ask('Provider audit moved to next quarter'))).body.arrangement;
    expect(approved).toMatchObject({gaps: [ARRANGEMENT_GAP.dueDiligenceOverdue], exceptedGaps: [ARRANGEMENT_GAP.dueDiligenceOverdue]});
    expect(approved.dueDiligenceExceptions[0].coveredGaps).toEqual([ARRANGEMENT_GAP.dueDiligenceOverdue]);
    // A concern reopens the review: a new gap, which that exception was not approved for.
    expect((await record(arrangement.id, DUE_DILIGENCE_AREA.security, DUE_DILIGENCE_RESULT.concern, {notes: 'Breach disclosed'})).status).toBe(200);
    const reopened = await arrangementNow(arrangement.id);
    expect(reopened).toMatchObject({gaps: [ARRANGEMENT_GAP.dueDiligenceMissing], exceptedGaps: []});
    expect(reopened.dueDiligenceExceptions[0].status).toBe(EXCEPTION_STATUS.inForce);
  });

  it('AC3: due diligence covers capability, financial viability, security, independent assurance, jurisdictions, subcontractors, data isolation, recovery and exit; an exception needs a reason and an expiry', async () => {
    expect(DUE_DILIGENCE_AREAS).toEqual(['capability', 'financial_viability', 'security', 'independent_assurance', 'jurisdictions', 'subcontractors', 'data_isolation', 'recovery', 'exit']);
    const arrangement = await addArrangement();
    // An area is one of the nine; a concern or not applicable says why; a check is not dated in the future.
    expect((await record(arrangement.id, 'marketing')).status).toBe(400);
    expect((await record(arrangement.id, DUE_DILIGENCE_AREA.recovery, DUE_DILIGENCE_RESULT.concern)).status).toBe(400);
    expect((await record(arrangement.id, DUE_DILIGENCE_AREA.recovery, DUE_DILIGENCE_RESULT.satisfactory, {checkedOn: daysAfter(entityToday(), 1)})).status).toBe(400);
    expect((await record(arrangement.id, DUE_DILIGENCE_AREA.recovery, DUE_DILIGENCE_RESULT.satisfactory, {checkedOn: '2026-02-30'})).status).toBe(400);
    const recorded = await record(arrangement.id, DUE_DILIGENCE_AREA.subcontractors, DUE_DILIGENCE_RESULT.notApplicable, {notes: 'No subcontractors used', checkedOn: '2026-11-02'});
    expect(recorded.status, JSON.stringify(recorded.body)).toBe(200);
    expect(recorded.body.arrangement.dueDiligenceChecks).toEqual([{area: DUE_DILIGENCE_AREA.subcontractors, result: DUE_DILIGENCE_RESULT.notApplicable, notes: 'No subcontractors used', checkedOn: '2026-11-02'}]);
    const history = (await as('auditor', 'GET', `${base()}/providers/${provider}`)).body.provider.history.map((event: {note: string; fromValue: string; toValue: string}) => [event.note, event.fromValue, event.toValue]);
    expect(history.slice(0, 4)).toEqual([
      ['dueDiligenceStatus', null, DUE_DILIGENCE_STATUS.inProgress],
      [dueDiligenceAreaNote(DUE_DILIGENCE_AREA.subcontractors, DUE_DILIGENCE_AREA_FIELD.notes), null, null],
      [dueDiligenceAreaNote(DUE_DILIGENCE_AREA.subcontractors, DUE_DILIGENCE_AREA_FIELD.checkedOn), null, '2026-11-02'],
      [dueDiligenceAreaNote(DUE_DILIGENCE_AREA.subcontractors, DUE_DILIGENCE_AREA_FIELD.result), null, DUE_DILIGENCE_RESULT.notApplicable],
    ]);
    // No reason, no expiry, an expiry of today or more than a year ahead: refused. An API key cannot ask.
    const ask = (body: Record<string, unknown>) => as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions`, body);
    expect((await ask({reason: '', expiresOn: daysAfter(entityToday(), 30)})).status).toBe(400);
    expect((await ask({reason: 'Audit report due'})).status).toBe(400);
    expect((await ask({reason: 'Audit report due', expiresOn: entityToday()})).status).toBe(400);
    expect((await ask({reason: 'Audit report due', expiresOn: addMonthsIso(daysAfter(entityToday(), 1), 12)})).status).toBe(400);
    expect((await callApi(apiKey, 'POST', `${base()}/arrangements/${arrangement.id}/exceptions`, {body: {reason: 'Audit report due', expiresOn: daysAfter(entityToday(), 30)}})).status).toBe(403);
    expect((await ask({reason: 'Audit report due', expiresOn: daysAfter(entityToday(), 30)})).status).toBe(201);
    // One at a time.
    expect((await ask({reason: 'Another', expiresOn: daysAfter(entityToday(), 30)})).status).toBe(400);
  });

  it('AC4: annual reassessment is the product default, labelled as policy, and the compliance owner can change it; each change keeps from and to', async () => {
    const {policy} = (await as('auditor', 'GET', `${base()}/risks`)).body;
    expect(policy).toEqual({tolerance: null, toleranceApprovedOn: null, toleranceApproval: null, reviewMonths: DEFAULT_REVIEW_MONTHS, highRiskReviewMonths: null, isProductDefault: true});
    for (const reviewMonths of [0, 37, 1.5]) {
      expect((await setPolicy({reviewMonths})).status).toBe(400);
    }
    expect((await setPolicy({reviewMonths: 24}, 'reviewer')).status).toBe(403);
    const changed = await setPolicy({reviewMonths: 24});
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body.policy).toMatchObject({reviewMonths: 24, isProductDefault: false});
    const events = await t.db.select().from(auditEvents);
    expect(events.filter((event) => event.action === AUDIT_ACTION.riskPolicyChanged).map((event) => [event.note, event.fromValue, event.toValue])).toEqual([['reviewMonths', String(DEFAULT_REVIEW_MONTHS), '24']]);
    // The Risks tab shows the policy to anyone with a role, and is the 404 page to anyone else.
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    const params = Promise.resolve({entityId: entity});
    cookieToken = tokens.auditor;
    const page = await CimaRisksPage({params});
    expect(page.props.register.policy.reviewMonths).toBe(24);
    expect([page.props.mayRecord, page.props.mayApprove, page.props.mayManage]).toEqual([false, false, false]);
    cookieToken = tokens.owner;
    const ownerPage = await CimaRisksPage({params});
    expect([ownerPage.props.mayRecord, ownerPage.props.mayApprove, ownerPage.props.mayManage]).toEqual([true, true, true]);
    cookieToken = tokens.noRole;
    await expect(CimaRisksPage({params})).rejects.toThrow(NOT_FOUND_PAGE);
  });

  it('four eyes: nobody approves a risk they changed since its last approval, an API key neither assesses nor approves one, and approving twice is refused', async () => {
    const fields = {title: 'Key person dependency', inherentLikelihood: 3, inherentImpact: 3, residualLikelihood: 2, residualImpact: 3, treatment: RISK_TREATMENT.accept, ownerId, reviewOn: addMonthsIso(entityToday(), 3)};
    expect((await callApi(apiKey, 'POST', `${base()}/risks`, {body: fields})).status).toBe(403);
    const risk = (await as('owner', 'POST', `${base()}/risks`, fields)).body.risk;
    const riskPath = `${base()}/risks/${risk.id}`;
    const approvePath = `${riskPath}/approve`;
    expect((await as('owner', 'POST', approvePath)).status).toBe(403);
    expect((await callApi(apiKey, 'POST', approvePath)).status).toBe(403);
    expect((await as('contributor', 'POST', approvePath)).status).toBe(403);
    // The assessor cannot pass their assessment through an API key: a key may rename a risk, never change its assessment.
    expect((await callApi(apiKey, 'PATCH', riskPath, {body: {residualImpact: 2}})).status).toBe(403);
    expect((await callApi(apiKey, 'PATCH', riskPath, {body: {title: 'Key person dependency (finance)'}})).status).toBe(200);
    // Nor through someone else's change: everyone who changed it since its last approval is out.
    expect((await as('contributor', 'PATCH', riskPath, {residualImpact: 2})).body.risk.assessorUserIds).toHaveLength(2);
    expect((await as('owner', 'POST', approvePath)).status).toBe(403);
    expect((await as('reviewer', 'POST', approvePath)).status).toBe(200);
    expect((await as('reviewer', 'POST', approvePath)).status).toBe(400);
    // Approval starts the list again: after the contributor's change, the owner may approve this time.
    expect((await as('reviewer', 'PATCH', riskPath, {residualLikelihood: 1})).status).toBe(403);
    const rerated = await as('contributor', 'PATCH', riskPath, {residualLikelihood: 1});
    expect(rerated.body.risk).toMatchObject({residualScore: 2, approvedAt: null, gaps: [RISK_GAP.notApproved], isReadyForApproval: true});
    expect(rerated.body.risk.assessorUserIds).toHaveLength(1);
    expect((await as('contributor', 'POST', approvePath)).status).toBe(403);
    expect((await as('owner', 'POST', approvePath)).status).toBe(200);
  });

  it('moving the review date or the owner of an approved risk withdraws its approval, and a review that fell due stays overdue until someone approves again', async () => {
    const risk = await addRisk({title: 'Key person dependency', inherentLikelihood: 3, inherentImpact: 3, residualLikelihood: 2, residualImpact: 3, treatment: RISK_TREATMENT.accept, ownerId, reviewOn: daysAfter(entityToday(), 1)});
    const riskPath = `${base()}/risks/${risk.id}`;
    expect((await as('reviewer', 'POST', `${riskPath}/approve`)).status).toBe(200);
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(Date.now() + 3 * DAY_MS);
    expect((await as('auditor', 'GET', riskPath)).body.risk.gaps).toEqual([RISK_GAP.reviewOverdue]);
    // Typing a later date is not the review: the approval goes, and the review that fell due stays overdue.
    const moved = await as('contributor', 'PATCH', riskPath, {reviewOn: addMonthsIso(entityToday(), 12)});
    expect(moved.body.risk).toMatchObject({approvedAt: null, gaps: [RISK_GAP.reviewOverdue, RISK_GAP.notApproved], isReadyForApproval: true});
    expect((await as('reviewer', 'POST', `${riskPath}/approve`)).body.risk.gaps).toEqual([]);
    // A new owner needs approving again too.
    const other = await createPerson(t.db, workspaceA, {name: 'Tomas Berg', email: 'tomas@example.test'});
    expect((await as('contributor', 'PATCH', riskPath, {ownerId: other.id})).body.risk).toMatchObject({approvedAt: null, gaps: [RISK_GAP.notApproved]});
  });

  it('a residual score above the inherent score, a review date in the past and an owner who is not a person are refused', async () => {
    expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'Odd', inherentLikelihood: 2, inherentImpact: 2, residualLikelihood: 3, residualImpact: 2})).status).toBe(400);
    expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'Late', reviewOn: '2020-01-01'})).status).toBe(400);
    expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'Nobody', ownerId: newId()})).status).toBe(400);
  });

  it('a terminated arrangement refuses due diligence and exceptions; an archived entity refuses every change', async () => {
    const arrangement = await addArrangement();
    expect((await as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/terminate`, {})).status).toBe(200);
    expect((await record(arrangement.id, DUE_DILIGENCE_AREA.exit)).status).toBe(400);
    expect((await as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions`, {reason: 'Late', expiresOn: daysAfter(entityToday(), 10)})).status).toBe(400);
    const risk = await addRisk({title: 'Provider outage'});
    expect((await callApi(tokens.owner, 'POST', `${base()}/archive`)).status).toBe(200);
    expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'After archive'})).status).toBe(400);
    expect((await as('contributor', 'PATCH', `${base()}/risks/${risk.id}`, {title: 'Changed'})).status).toBe(400);
    expect((await as('auditor', 'GET', `${base()}/risks`)).status).toBe(200);
  });

  it("a risk's owner is a person by name only: a leaver's risks are in their footprint, and once their personal data is removed the risk has no accountable owner", async () => {
    const risk = await addRisk({title: 'Provider outage', ownerId});
    await updatePerson(t.db, workspaceA, ownerId, {status: PERSON_STATUS.left, leftOn: '2026-11-30'});
    const footprint = await personFootprint(t.db, workspaceA, ownerId, {userId: null, isTenantAdmin: true});
    expect(footprint.risks).toEqual([{id: risk.id, entityId: entity, title: 'Provider outage'}]);
    // The leaver stays the owner while other fields change.
    expect((await as('contributor', 'PATCH', `${base()}/risks/${risk.id}`, {title: 'Provider outage (Northwind)'})).body.risk.owner).toMatchObject({id: ownerId});
    await removePersonalData(t.db, workspaceA, ownerId, SYSTEM_ACTOR);
    const {risks} = (await as('auditor', 'GET', `${base()}/risks`)).body;
    expect(risks[0].gaps).toContain(RISK_GAP.ownerMissing);
    expect(JSON.stringify(risks)).not.toMatch(/Priya|priya@example\.test/);
  });

  it("personal data: once a signed-in person's data is removed, their name copied onto a risk's approval and a due diligence exception is removed too", async () => {
    const risk = await addRisk({title: 'Key person dependency', inherentLikelihood: 3, inherentImpact: 3, residualLikelihood: 2, residualImpact: 3, treatment: RISK_TREATMENT.accept, ownerId, reviewOn: addMonthsIso(entityToday(), 3)});
    expect((await as('reviewer', 'POST', `${base()}/risks/${risk.id}/approve`)).status).toBe(200);
    const arrangement = await addArrangement();
    const asked = await as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions`, {reason: 'Audit report due', expiresOn: daysAfter(entityToday(), 30)});
    expect((await as('reviewer', 'POST', `${base()}/arrangements/${arrangement.id}/exceptions/${asked.body.arrangement.dueDiligenceExceptions[0].id}/approve`)).status).toBe(200);
    for (const email of ['ivy@example.test', 'casey@example.test']) {
      const person = await createPerson(t.db, workspaceA, {name: 'Copied Name', email});
      await removePersonalData(t.db, workspaceA, person.id, SYSTEM_ACTOR);
    }
    expect((await t.db.select().from(cimaRisks)).map((row) => row.approvedByName)).toEqual([REMOVED_PERSON_NAME]);
    expect((await t.db.select().from(cimaDueDiligenceExceptions)).map((row) => [row.requestedByName, row.approvedByName])).toEqual([[REMOVED_PERSON_NAME, REMOVED_PERSON_NAME]]);
  });

  it('S01: another workspace reaches no risk, policy or due diligence of this entity', async () => {
    const risk = await addRisk({title: 'Provider outage'});
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const other = (await signIn(t.db, {email: 'blake@example.test', password: PASSWORD})).token;
    expect((await callApi(other, 'GET', `${base()}/risks`)).status).toBe(404);
    expect((await callApi(other, 'GET', `${base()}/risks/${risk.id}`)).status).toBe(404);
    expect((await callApi(other, 'POST', `${base()}/risks/${risk.id}/approve`)).status).toBe(404);
    expect((await callApi(other, 'PATCH', `${base()}/risk-policy`, {body: {reviewMonths: 6}})).status).toBe(404);
  });
});
