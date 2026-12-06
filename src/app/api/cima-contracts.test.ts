import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaContractsPage from '@/app/(register)/governance/cima/[entityId]/contracts/page';
import {
  AGREEMENT_GAP,
  AUDIT_ACTION,
  CLAUSE_GAP,
  CLAUSE_SOURCE,
  CLAUSE_STATUS,
  CONTRACT_CLAUSE,
  CONTRACT_CLAUSES,
  ENTITY_ROLE,
  ENV,
  LICENCE_TYPE,
  MEMBER_ROLE,
  NOTICE_ALERT_OFFSET_DAYS,
  OBLIGATION_STATUS,
  PERSON_STATUS,
  REMOVED_PERSON_NAME,
  RENEWAL_TYPE,
} from '@/lib/constants';
import {callApi, fetchFromRoutes, ROUTES} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, cimaAgreementClauses, cimaAgreementObligations, cimaAgreements, cimaAgreementVersions, cimaContractReminderOffsets, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {listLeavers, personFootprint} from '@/lib/services/leavers';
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

/** [98] CIMA contract obligations and renewals through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const NOT_FOUND_PAGE = 'NEXT_HTTP_ERROR_FALLBACK;404';
const CONTRACT_TEMPLATES = Object.keys(ROUTES).filter((template) => ['/agreements', '/clauses', '/obligations', '/contract-reminders'].some((part) => template.includes(part)));
const methodsOf = (template: string) => (['GET', 'POST', 'PATCH', 'DELETE'] as const).filter((method) => typeof ROUTES[template][method] === 'function');
type Clause = {id: string; clause: string; status: string; source: string | null; gap: string | null; isVerified: boolean; reviewer: string | null; pageReference: string | null; evidence: string | null};

describe('[98] CIMA contract obligations and renewals API', () => {
  let tokens: Record<'admin' | 'contributor' | 'reviewer' | 'auditor' | 'noRole' | 'otherAdmin', string>;
  let workspaceA: string;
  let entity: string;
  let ownerId: string;
  let providerId: string;
  let hostingId: string;

  const base = () => `/api/cima/entities/${entity}`;
  const as = (who: keyof typeof tokens, method: string, url: string, body?: unknown) => callApi(tokens[who], method, url, {body});
  /** An agreement with Northwind for hosting, owned by Priya, unless the body says otherwise. */
  const addAgreement = async (body: Record<string, unknown> = {}) => {
    const call = await as('contributor', 'POST', `${base()}/agreements`, {providerId, title: 'Northwind master services agreement', ownerId, arrangementIds: [hostingId], ...body});
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.agreement;
  };
  const clauseOf = (agreement: {current: {clauses: Clause[]}}, clause: string) => agreement.current.clauses.find((row) => row.clause === clause)!;
  const record = async (who: keyof typeof tokens, clauseId: string, body: Record<string, unknown>) => as(who, 'PATCH', `${base()}/clauses/${clauseId}`, body);
  const historyOf = async (agreementId: string) =>
    (await as('auditor', 'GET', `${base()}/agreements/${agreementId}`)).body.agreement.history.map((event: {action: string; note: string | null; fromValue: string | null; toValue: string | null}) => [
      event.action,
      event.note,
      event.fromValue,
      event.toValue,
    ]);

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
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {
      admin: await token('morgan@example.test'),
      contributor: await token('casey@example.test'),
      reviewer: await token('ivy@example.test'),
      auditor: await token('ada@example.test'),
      noRole: await token('noah@example.test'),
      otherAdmin: await token('blake@example.test'),
    };
    ownerId = (await createPerson(t.db, workspaceA, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    entity = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: adminId}})).body.entity.id;
    for (const [who, role] of [['contributor', ENTITY_ROLE.contributor], ['reviewer', ENTITY_ROLE.independentReviewer], ['auditor', ENTITY_ROLE.readOnlyAuditor]] as const) {
      expect((await callApi(tokens.admin, 'POST', `${base()}/roles`, {body: {userId: ids[who], role}})).status).toBe(201);
    }
    // [97] The provider and the outsourced service the agreement covers.
    providerId = (await as('contributor', 'POST', `${base()}/providers`, {legalName: 'Northwind Cloud Ltd'})).body.provider.id;
    hostingId = (await as('contributor', 'POST', `${base()}/providers/${providerId}/arrangements`, {service: 'Hosting of the client portal'})).body.arrangement.id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC1: an agreement is versioned in order, linked to the provider’s arrangements (its services), and records currency and cost, accountable owner, notice period and renewal type; every change is in its history', async () => {
    const agreement = await addAgreement({reference: 'MSA-2026-014', startsOn: '2026-01-01', endsOn: '2027-12-31', renewalType: RENEWAL_TYPE.automatic, noticePeriodDays: 60, currency: 'kyd', annualCostCents: 4_850_000});
    expect(agreement).toMatchObject({
      providerName: 'Northwind Cloud Ltd',
      owner: {id: ownerId, name: 'Priya Natarajan'},
      arrangements: [{id: hostingId, service: 'Hosting of the client portal'}],
      versionCount: 1,
      current: {number: 1, reference: 'MSA-2026-014', renewalType: RENEWAL_TYPE.automatic, noticePeriodDays: 60, currency: 'KYD', annualCostCents: 4_850_000},
    });
    // A second version: what is left out is kept, what is sent replaces it; both stay, numbered in the order written.
    const renewed = (await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/versions`, {endsOn: '2029-12-31', annualCostCents: 5_100_000, currency: 'USD'})).body.agreement;
    expect(renewed.versions.map((version: {number: number; endsOn: string; currency: string; noticePeriodDays: number}) => [version.number, version.endsOn, version.currency, version.noticePeriodDays])).toEqual([
      [2, '2029-12-31', 'USD', 60],
      [1, '2027-12-31', 'KYD', 60],
    ]);
    const seqs = (await t.db.select({seq: cimaAgreementVersions.seq}).from(cimaAgreementVersions).orderBy(cimaAgreementVersions.seq)).map((row) => row.seq);
    expect(seqs[1]).toBeGreaterThan(seqs[0]);
    const moved = await as('contributor', 'PATCH', `${base()}/agreements/${agreement.id}`, {ownerId: null, title: 'Northwind MSA (renewed)'});
    expect(moved.body.agreement.gaps).toContain(AGREEMENT_GAP.ownerMissing);
    expect(await historyOf(agreement.id)).toEqual([
      [AUDIT_ACTION.agreementChanged, 'title', null, null],
      [AUDIT_ACTION.agreementChanged, 'ownerId', ownerId, null],
      [AUDIT_ACTION.agreementChanged, 'annualCostCents', '4850000', '5100000'],
      [AUDIT_ACTION.agreementChanged, 'currency', 'KYD', 'USD'],
      [AUDIT_ACTION.agreementChanged, 'endsOn', '2027-12-31', '2029-12-31'],
      [AUDIT_ACTION.agreementVersionAdded, null, null, '2'],
      [AUDIT_ACTION.agreementAdded, null, null, providerId],
    ]);
    // A person by id, never by name or email, and no title's text: no personal data in any audit event.
    expect(JSON.stringify(await t.db.select().from(auditEvents))).not.toMatch(/Priya|priya@example\.test|renewed\)/);
    expect(JSON.stringify((await as('noRole', 'GET', '/api/audit-events')).body)).not.toContain(agreement.id);
  });

  it('AC2: each version carries the nine-clause checklist, each clause present, missing, not applicable or pending, with its page reference, reviewer and evidence', async () => {
    const agreement = await addAgreement();
    expect(agreement.current.clauses.map((clause: Clause) => [clause.clause, clause.status, clause.gap])).toEqual(CONTRACT_CLAUSES.map((clause) => [clause, CLAUSE_STATUS.pending, CLAUSE_GAP.pending]));
    const statuses = [CLAUSE_STATUS.present, CLAUSE_STATUS.notApplicable, CLAUSE_STATUS.missing];
    let latest = agreement;
    for (const [index, clause] of [CONTRACT_CLAUSE.serviceLevels, CONTRACT_CLAUSE.privacy, CONTRACT_CLAUSE.backup].entries()) {
      const call = await record('contributor', clauseOf(agreement, clause).id, {status: statuses[index], pageReference: `Schedule ${index + 2}, p. 14`, evidence: 'Signed copy in the contracts folder'});
      expect(call.status, JSON.stringify(call.body)).toBe(200);
      latest = call.body.agreement;
    }
    expect(clauseOf(latest, CONTRACT_CLAUSE.serviceLevels)).toMatchObject({status: CLAUSE_STATUS.present, pageReference: 'Schedule 2, p. 14', evidence: 'Signed copy in the contracts folder', reviewer: 'Casey Contributor', isVerified: true, gap: null});
    expect(clauseOf(latest, CONTRACT_CLAUSE.privacy)).toMatchObject({status: CLAUSE_STATUS.notApplicable, gap: null});
    expect(clauseOf(latest, CONTRACT_CLAUSE.backup)).toMatchObject({status: CLAUSE_STATUS.missing, gap: CLAUSE_GAP.missing});
    expect((await record('contributor', clauseOf(agreement, CONTRACT_CLAUSE.security).id, {status: 'mostly'})).status).toBe(400);
    // The history keeps the status and who read it from and to; the page and evidence are named, never quoted.
    expect((await historyOf(agreement.id)).slice(0, 3)).toEqual([
      [AUDIT_ACTION.clauseRecorded, 'pageReference, evidence', null, null],
      [AUDIT_ACTION.clauseRecorded, 'source', null, CLAUSE_SOURCE.person],
      [AUDIT_ACTION.clauseRecorded, 'status', CLAUSE_STATUS.pending, CLAUSE_STATUS.missing],
    ]);
  });

  it('T04: a contract expiring 31 Dec with 60 days’ notice has a 1 Nov notice deadline, and its 90/60/30 reminders count from that date, not from the expiry', async () => {
    const agreement = await addAgreement({endsOn: '2027-12-31', noticePeriodDays: 60, renewalType: RENEWAL_TYPE.automatic});
    expect(agreement.noticeDeadline).toBe('2027-11-01');
    expect(NOTICE_ALERT_OFFSET_DAYS).toEqual([90, 60, 30]);
    expect(agreement.reminders).toEqual([
      {offsetDays: 90, dueOn: '2027-08-03'},
      {offsetDays: 60, dueOn: '2027-09-02'},
      {offsetDays: 30, dueOn: '2027-10-02'},
    ]);
    // The register lists it the same way, soonest notice deadline first.
    const later = await addAgreement({title: 'Northwind support plan', endsOn: '2028-06-30', noticePeriodDays: 30});
    expect((await as('auditor', 'GET', `${base()}/agreements`)).body.agreements.map((row: {id: string; noticeDeadline: string}) => [row.id, row.noticeDeadline])).toEqual([
      [agreement.id, '2027-11-01'],
      [later.id, '2028-05-31'],
    ]);
  });

  it('T04: a missing regulator-access clause is a gap on the clause and on the agreement', async () => {
    const agreement = await addAgreement({endsOn: '2027-12-31', noticePeriodDays: 60, renewalType: RENEWAL_TYPE.automatic, currency: 'KYD', annualCostCents: 100_000});
    let latest = agreement;
    for (const clause of CONTRACT_CLAUSES) {
      latest = (await record('contributor', clauseOf(agreement, clause).id, {status: CLAUSE_STATUS.present, pageReference: 'p. 3'})).body.agreement;
    }
    expect(latest.gaps).toEqual([]);
    const missing = (await record('contributor', clauseOf(agreement, CONTRACT_CLAUSE.auditAccess).id, {status: CLAUSE_STATUS.missing})).body.agreement;
    expect(clauseOf(missing, CONTRACT_CLAUSE.auditAccess).gap).toBe(CLAUSE_GAP.missing);
    expect(missing.gaps).toEqual([AGREEMENT_GAP.clausesOpen]);
  });

  it('T04: a new version does not overwrite the previous review: the earlier checklist stays as it was, and only the current one can change', async () => {
    const agreement = await addAgreement({endsOn: '2027-12-31'});
    const first = clauseOf(agreement, CONTRACT_CLAUSE.auditAccess);
    await record('contributor', first.id, {status: CLAUSE_STATUS.present, pageReference: 'Clause 18.2', evidence: 'Signed MSA'});
    const renewed = (await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/versions`, {endsOn: '2029-12-31'})).body.agreement;
    const [current, previous] = renewed.versions;
    expect(clauseOf({current}, CONTRACT_CLAUSE.auditAccess)).toMatchObject({status: CLAUSE_STATUS.pending, gap: CLAUSE_GAP.pending});
    expect(clauseOf({current: previous}, CONTRACT_CLAUSE.auditAccess)).toMatchObject({id: first.id, status: CLAUSE_STATUS.present, pageReference: 'Clause 18.2', reviewer: 'Casey Contributor'});
    // The earlier review is closed: recording or approving its clauses is refused, and it is unchanged.
    expect((await record('contributor', first.id, {status: CLAUSE_STATUS.missing})).status).toBe(400);
    expect((await t.db.select({status: cimaAgreementClauses.status}).from(cimaAgreementClauses).where(eq(cimaAgreementClauses.id, first.id)))[0].status).toBe(CLAUSE_STATUS.present);
  });

  it('T04: clauses an AI extracts stay unverified until a person approves them; nobody approves their own reading, an API key can neither record nor approve, and a contributor cannot approve', async () => {
    const agreement = await addAgreement();
    const audit = clauseOf(agreement, CONTRACT_CLAUSE.auditAccess);
    const extracted = (await record('contributor', audit.id, {status: CLAUSE_STATUS.present, pageReference: 'p. 22', source: CLAUSE_SOURCE.ai})).body.agreement;
    expect(clauseOf(extracted, CONTRACT_CLAUSE.auditAccess)).toMatchObject({status: CLAUSE_STATUS.present, isVerified: false, reviewer: null, gap: CLAUSE_GAP.unverified});
    expect(extracted.gaps).toContain(AGREEMENT_GAP.clausesOpen);
    // Relabelling it as a person's reading does not verify it.
    expect((await record('contributor', audit.id, {source: CLAUSE_SOURCE.person})).status).toBe(400);
    const approve = (who: keyof typeof tokens) => as(who, 'POST', `${base()}/clauses/${audit.id}/approve`);
    // A script's key (a tenant admin's rights, but no person) and a contributor are refused.
    const {key} = await createApiKey(t.db, workspaceA, 'Contract extractor');
    expect((await callApi(key, 'POST', `${base()}/clauses/${audit.id}/approve`)).status).toBe(403);
    expect((await approve('contributor')).status).toBe(403);
    // Nor can a key record a clause: an Admin cannot record through their key and then approve the reading signed in.
    const security = clauseOf(agreement, CONTRACT_CLAUSE.security);
    expect((await callApi(key, 'PATCH', `${base()}/clauses/${security.id}`, {body: {status: CLAUSE_STATUS.present, source: CLAUSE_SOURCE.ai}})).status).toBe(403);
    expect((await t.db.select({status: cimaAgreementClauses.status}).from(cimaAgreementClauses).where(eq(cimaAgreementClauses.id, security.id)))[0].status).toBe(CLAUSE_STATUS.pending);
    // The reviewer approves it; approving it again is refused.
    const approved = await approve('reviewer');
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(clauseOf(approved.body.agreement, CONTRACT_CLAUSE.auditAccess)).toMatchObject({isVerified: true, reviewer: 'Ivy Reviewer', gap: null});
    expect((await approve('reviewer')).status).toBe(400);
    // Whoever records an extraction cannot approve it themselves.
    const privacy = clauseOf(agreement, CONTRACT_CLAUSE.privacy);
    expect((await record('admin', privacy.id, {status: CLAUSE_STATUS.present, source: CLAUSE_SOURCE.ai})).status).toBe(200);
    expect((await as('admin', 'POST', `${base()}/clauses/${privacy.id}/approve`)).status).toBe(403);
  });

  it('T04: an AI’s reading stays unverified when its recorder changes only its evidence or page, and becomes a person’s own reading only with its status chosen afresh', async () => {
    const agreement = await addAgreement();
    const audit = clauseOf(agreement, CONTRACT_CLAUSE.auditAccess);
    await record('contributor', audit.id, {status: CLAUSE_STATUS.present, pageReference: 'p. 22', source: CLAUSE_SOURCE.ai});
    // The Record dialog sends only what changed: the evidence alone keeps it the AI's reading, still a gap.
    const touched = await record('contributor', audit.id, {evidence: 'Signed MSA in the contracts folder'});
    expect(touched.status).toBe(200);
    expect(clauseOf(touched.body.agreement, CONTRACT_CLAUSE.auditAccess)).toMatchObject({status: CLAUSE_STATUS.present, source: CLAUSE_SOURCE.ai, isVerified: false, gap: CLAUSE_GAP.unverified});
    // Relabelling it with a one-character page change is refused: a person's own reading takes its status.
    expect((await record('contributor', audit.id, {source: CLAUSE_SOURCE.person, pageReference: 'p. 22 '})).status).toBe(400);
    const own = await record('contributor', audit.id, {source: CLAUSE_SOURCE.person, status: CLAUSE_STATUS.present});
    expect(clauseOf(own.body.agreement, CONTRACT_CLAUSE.auditAccess)).toMatchObject({source: CLAUSE_SOURCE.person, isVerified: true, reviewer: 'Casey Contributor', gap: null});
  });

  it('T04: audit and regulator access marked not applicable is a gap until another person with the approve role approves it', async () => {
    const agreement = await addAgreement();
    const audit = clauseOf(agreement, CONTRACT_CLAUSE.auditAccess);
    const marked = (await record('admin', audit.id, {status: CLAUSE_STATUS.notApplicable, pageReference: 'Schedule 1'})).body.agreement;
    expect(clauseOf(marked, CONTRACT_CLAUSE.auditAccess)).toMatchObject({isVerified: false, gap: CLAUSE_GAP.unverified});
    expect(marked.gaps).toContain(AGREEMENT_GAP.clausesOpen);
    const approve = (who: keyof typeof tokens) => as(who, 'POST', `${base()}/clauses/${audit.id}/approve`);
    expect((await approve('admin')).status).toBe(403);
    expect((await approve('contributor')).status).toBe(403);
    const approved = await approve('reviewer');
    expect(clauseOf(approved.body.agreement, CONTRACT_CLAUSE.auditAccess)).toMatchObject({status: CLAUSE_STATUS.notApplicable, isVerified: true, reviewer: 'Ivy Reviewer', gap: null});
  });

  it('a notice deadline before the start date, and an automatic renewal whose end date has passed, are gaps until the dates or a new term are recorded', async () => {
    const short = await addAgreement({startsOn: '2027-01-01', endsOn: '2027-01-31', noticePeriodDays: 90, renewalType: RENEWAL_TYPE.none});
    expect(short.noticeDeadline).toBe('2026-11-02');
    expect(short.gaps).toContain(AGREEMENT_GAP.noticeBeforeStart);
    const lapsed = await addAgreement({title: 'Northwind support plan', startsOn: '2024-01-01', endsOn: '2025-12-31', renewalType: RENEWAL_TYPE.automatic, noticePeriodDays: 30});
    expect(lapsed.gaps).toContain(AGREEMENT_GAP.renewalDatePassed);
    expect(lapsed.gaps).not.toContain(AGREEMENT_GAP.noticeBeforeStart);
    const renewed = (await as('contributor', 'POST', `${base()}/agreements/${lapsed.id}/versions`, {startsOn: '2026-01-01', endsOn: '2099-12-31'})).body.agreement;
    expect(renewed.gaps).not.toContain(AGREEMENT_GAP.renewalDatePassed);
    // One that does not renew automatically has simply ended: no renewal to record.
    const ended = await addAgreement({title: 'Northwind migration project', startsOn: '2024-01-01', endsOn: '2025-12-31', renewalType: RENEWAL_TYPE.byAgreement, noticePeriodDays: 30});
    expect(ended.gaps).not.toContain(AGREEMENT_GAP.renewalDatePassed);
  });

  it('dates: a year outside 1900–2999, such as a typed 0999, is a 400 for an agreement and an obligation, never a 500, and the register stays readable', async () => {
    const good = await addAgreement({title: 'Northwind support plan', endsOn: '2027-12-31', noticePeriodDays: 60});
    const url = `${base()}/agreements`;
    for (const endsOn of ['0999-12-31', '3000-01-01']) {
      expect((await as('contributor', 'POST', url, {providerId, title: 'Northwind hosting schedule', endsOn, noticePeriodDays: 60})).status).toBe(400);
    }
    expect((await as('contributor', 'POST', `${url}/${good.id}/versions`, {startsOn: '1899-12-31'})).status).toBe(400);
    expect((await as('contributor', 'POST', `${url}/${good.id}/obligations`, {description: 'Annual service review', ownerId, dueOn: '0999-01-15'})).status).toBe(400);
    expect((await t.db.select({title: cimaAgreements.title}).from(cimaAgreements)).map((row) => row.title)).toEqual(['Northwind support plan']);
    expect((await as('auditor', 'GET', url)).status).toBe(200);
    expect((await as('auditor', 'GET', `${url}/${good.id}`)).body.agreement.versionCount).toBe(1);
  });

  it('moving an overdue obligation to a later date takes the approve role and a signed-in person; a contributor and an API key get 403, and the history keeps both dates', async () => {
    const agreement = await addAgreement();
    const added = (await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/obligations`, {description: 'Restore test of the client portal', ownerId, dueOn: '2026-01-15'})).body.agreement;
    const id = added.obligations[0].id;
    expect(added.gaps).toContain(AGREEMENT_GAP.obligationOverdue);
    const url = `${base()}/obligations/${id}`;
    expect((await as('contributor', 'PATCH', url, {dueOn: '2099-01-15'})).status).toBe(403);
    const {key} = await createApiKey(t.db, workspaceA, 'Contract scheduler');
    expect((await callApi(key, 'PATCH', url, {body: {dueOn: '2099-01-15'}})).status).toBe(403);
    // Moving it earlier, or changing another field, is still the contributor's to do.
    expect((await as('contributor', 'PATCH', url, {dueOn: '2026-01-10', description: 'Restore test of the client portal and the archive'})).status).toBe(200);
    expect((await t.db.select({dueOn: cimaAgreementObligations.dueOn}).from(cimaAgreementObligations).where(eq(cimaAgreementObligations.id, id)))[0].dueOn).toBe('2026-01-10');
    const moved = await as('admin', 'PATCH', url, {dueOn: '2099-01-15'});
    expect(moved.status).toBe(200);
    expect(moved.body.agreement.gaps).not.toContain(AGREEMENT_GAP.obligationOverdue);
    expect((await historyOf(agreement.id)).filter(([action, note]: string[]) => action === AUDIT_ACTION.obligationChanged && note === 'dueOn')).toEqual([
      [AUDIT_ACTION.obligationChanged, 'dueOn', '2026-01-10', '2099-01-15'],
      [AUDIT_ACTION.obligationChanged, 'dueOn', '2026-01-15', '2026-01-10'],
    ]);
  });

  it('AC4: reminder offsets are set per entity through the notice alerts’ default (90/60/30) by its compliance owner, and obligations need an owner and a due date', async () => {
    const agreement = await addAgreement({endsOn: '2027-12-31', noticePeriodDays: 60});
    expect((await as('auditor', 'GET', `${base()}/agreements`)).body.reminders).toEqual({offsetDays: [90, 60, 30], isDefault: true});
    expect((await as('contributor', 'PATCH', `${base()}/contract-reminders`, {offsetDays: [45, 14]})).status).toBe(403);
    expect((await as('admin', 'PATCH', `${base()}/contract-reminders`, {offsetDays: [0]})).status).toBe(400);
    const set = await as('admin', 'PATCH', `${base()}/contract-reminders`, {offsetDays: [14, 45, 14]});
    expect(set.body.reminders).toEqual({offsetDays: [45, 14], isDefault: false});
    expect((await as('auditor', 'GET', `${base()}/agreements/${agreement.id}`)).body.agreement.reminders).toEqual([
      {offsetDays: 45, dueOn: '2027-09-17'},
      {offsetDays: 14, dueOn: '2027-10-18'},
    ]);
    expect((await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.contractRemindersChanged))).map((event) => [event.fromValue, event.toValue])).toEqual([['90 60 30', '45 14']]);

    const url = `${base()}/agreements/${agreement.id}/obligations`;
    expect((await as('contributor', 'POST', url, {description: 'Annual assurance report from Northwind', dueOn: '2027-03-31'})).status).toBe(400);
    expect((await as('contributor', 'POST', url, {description: 'Annual assurance report from Northwind', ownerId})).status).toBe(400);
    const added = await as('contributor', 'POST', url, {description: 'Annual assurance report from Northwind', ownerId, dueOn: '2099-03-31'});
    expect(added.status).toBe(201);
    expect(added.body.agreement.obligations).toEqual([
      {id: expect.any(String), description: 'Annual assurance report from Northwind', owner: {id: ownerId, name: 'Priya Natarajan'}, dueOn: '2099-03-31', status: OBLIGATION_STATUS.open, metOn: null, isOverdue: false},
    ]);
    // One past its due date is overdue, a gap until it is met; met is one way, and a met obligation is closed.
    const overdue = (await as('contributor', 'POST', url, {description: 'Restore test of the client portal', ownerId, dueOn: '2026-01-15'})).body.agreement;
    expect(overdue.gaps).toContain(AGREEMENT_GAP.obligationOverdue);
    const late = overdue.obligations.find((row: {dueOn: string}) => row.dueOn === '2026-01-15');
    expect((await as('contributor', 'PATCH', `${base()}/obligations/${late.id}`, {status: OBLIGATION_STATUS.met, metOn: '2099-01-01'})).status).toBe(400);
    const met = await as('contributor', 'PATCH', `${base()}/obligations/${late.id}`, {status: OBLIGATION_STATUS.met, metOn: '2026-02-02'});
    expect(met.body.agreement.gaps).not.toContain(AGREEMENT_GAP.obligationOverdue);
    expect((await as('contributor', 'PATCH', `${base()}/obligations/${late.id}`, {status: OBLIGATION_STATUS.met})).status).toBe(400);
    expect((await as('contributor', 'PATCH', `${base()}/obligations/${late.id}`, {dueOn: '2026-03-01'})).status).toBe(400);
    expect((await t.db.select({status: cimaAgreementObligations.status, metOn: cimaAgreementObligations.metOn}).from(cimaAgreementObligations).where(eq(cimaAgreementObligations.id, late.id)))[0]).toEqual({status: OBLIGATION_STATUS.met, metOn: '2026-02-02'});
  });

  it('an agreement refuses a currency that is not ISO 4217, an end before its start, a date that is not strict ISO, and an arrangement of another provider or one terminated', async () => {
    const url = `${base()}/agreements`;
    const body = {providerId, title: 'Northwind MSA'};
    expect((await as('contributor', 'POST', url, {...body, currency: 'ABC'})).status).toBe(400);
    expect((await as('contributor', 'POST', url, {...body, startsOn: '2027-06-01', endsOn: '2027-05-31'})).status).toBe(400);
    expect((await as('contributor', 'POST', url, {...body, endsOn: '31/12/2027'})).status).toBe(400);
    expect((await as('contributor', 'POST', url, {...body, endsOn: '2027-02-30'})).status).toBe(400);
    const other = (await as('contributor', 'POST', `${base()}/providers`, {legalName: 'Tailspin Payroll Ltd'})).body.provider.id;
    const payroll = (await as('contributor', 'POST', `${base()}/providers/${other}/arrangements`, {service: 'Payroll'})).body.arrangement.id;
    expect((await as('contributor', 'POST', url, {...body, arrangementIds: [payroll]})).status).toBe(400);
    const ended = (await as('contributor', 'POST', `${base()}/providers/${providerId}/arrangements`, {service: 'Old archive'})).body.arrangement.id;
    await as('contributor', 'POST', `${base()}/arrangements/${ended}/terminate`, {});
    expect((await as('contributor', 'POST', url, {...body, arrangementIds: [ended]})).status).toBe(400);
    expect(await t.db.select().from(cimaAgreements)).toEqual([]);
  });

  it('an archived entity keeps its agreements readable and refuses every change', async () => {
    const agreement = await addAgreement();
    await callApi(tokens.admin, 'POST', `${base()}/archive`);
    expect((await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/versions`, {endsOn: '2029-12-31'})).status).toBe(400);
    expect((await record('contributor', clauseOf(agreement, CONTRACT_CLAUSE.backup).id, {status: CLAUSE_STATUS.present})).status).toBe(400);
    expect((await as('admin', 'PATCH', `${base()}/contract-reminders`, {offsetDays: [30]})).status).toBe(400);
    expect((await as('auditor', 'GET', `${base()}/agreements`)).body.agreements).toHaveLength(1);
    expect(await t.db.select().from(cimaContractReminderOffsets)).toEqual([]);
  });

  it("a leaver's agreements and open obligations show in their footprint, only to someone who may read the entity; once their personal data is removed they are no owner and no name is left", async () => {
    const agreement = await addAgreement();
    await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/obligations`, {description: 'Quarterly service review', ownerId, dueOn: '2099-03-31'});
    await updatePerson(t.db, workspaceA, ownerId, {status: PERSON_STATUS.left, leftOn: '2026-11-30'});
    const footprint = (await as('auditor', 'GET', `/api/people/${ownerId}/footprint`)).body.footprint;
    expect(footprint.agreements).toEqual([{id: agreement.id, entityId: entity, title: 'Northwind master services agreement', providerName: 'Northwind Cloud Ltd'}]);
    expect(footprint.obligations).toMatchObject([{entityId: entity, agreementId: agreement.id, description: 'Quarterly service review', dueOn: '2099-03-31'}]);
    expect((await as('admin', 'GET', '/api/leavers')).body.leavers).toMatchObject([{id: ownerId, agreements: 1, obligations: 1}]);
    expect((await as('noRole', 'GET', `/api/people/${ownerId}/footprint`)).body.footprint.agreements).toEqual([]);
    expect((await personFootprint(t.db, workspaceA, ownerId)).obligations).toEqual([]);
    expect((await listLeavers(t.db, workspaceA)).find((leaver) => leaver.id === ownerId)).toBeUndefined();
    // An owner who has left is kept when the title alone is changed.
    expect((await as('contributor', 'PATCH', `${base()}/agreements/${agreement.id}`, {title: 'Northwind MSA', ownerId})).status).toBe(200);

    // Their data removed ([41]): no accountable owner on the agreement or the obligation, and no name in any answer.
    await removePersonalData(t.db, workspaceA, ownerId, SYSTEM_ACTOR);
    const after = (await as('auditor', 'GET', `${base()}/agreements/${agreement.id}`)).body;
    expect(after.agreement.gaps).toEqual(expect.arrayContaining([AGREEMENT_GAP.ownerMissing, AGREEMENT_GAP.obligationOwnerMissing]));
    expect(JSON.stringify(after)).not.toMatch(/Priya|priya@example\.test/);

    // A user whose personal data is removed is named neither as a clause's reader nor as a version's author; their user id stays.
    await record('contributor', clauseOf(agreement, CONTRACT_CLAUSE.backup).id, {status: CLAUSE_STATUS.present});
    const casey = (await createPerson(t.db, workspaceA, {name: 'Casey Contributor', email: 'casey@example.test'})).id;
    await removePersonalData(t.db, workspaceA, casey, SYSTEM_ACTOR);
    const current = (await as('auditor', 'GET', `${base()}/agreements/${agreement.id}`)).body.agreement.current;
    expect(clauseOf({current}, CONTRACT_CLAUSE.backup)).toMatchObject({recordedBy: REMOVED_PERSON_NAME, reviewer: REMOVED_PERSON_NAME, isVerified: true});
    expect(current.createdBy).toBe(REMOVED_PERSON_NAME);
  });

  it("a leaver's agreements, open obligations and [97] arrangements on an archived entity leave their checklist and the leavers list, so the checklist can finish", async () => {
    const agreement = await addAgreement();
    await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/obligations`, {description: 'Quarterly service review', ownerId, dueOn: '2099-03-31'});
    await as('contributor', 'POST', `${base()}/providers/${providerId}/arrangements`, {service: 'Backup of the client portal', ownerId});
    await updatePerson(t.db, workspaceA, ownerId, {status: PERSON_STATUS.left, leftOn: '2026-11-30'});
    expect((await as('admin', 'GET', '/api/leavers')).body.leavers).toMatchObject([{id: ownerId, arrangements: 1, agreements: 1, obligations: 1}]);
    await callApi(tokens.admin, 'POST', `${base()}/archive`);
    expect((await as('admin', 'GET', '/api/leavers')).body.leavers.find((leaver: {id: string}) => leaver.id === ownerId)).toBeUndefined();
    const footprint = (await as('admin', 'GET', `/api/people/${ownerId}/footprint`)).body.footprint;
    expect([footprint.arrangements, footprint.agreements, footprint.obligations, footprint.progress]).toEqual([[], [], [], {done: 0, total: 0}]);
  });

  it("S01: workspace B's Admin and a member without a role reach nothing of the entity's contracts on any route, even with real ids", async () => {
    const agreement = await addAgreement();
    const obligationId = (await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/obligations`, {description: 'Quarterly service review', ownerId, dueOn: '2099-03-31'})).body.agreement.obligations[0].id;
    const pathFor = (template: string) =>
      template.replace('{id}', entity).replace('{agreementId}', agreement.id).replace('{clauseId}', agreement.current.clauses[0].id).replace('{obligationId}', obligationId);
    const snapshot = async () => [await t.db.select().from(cimaAgreements), await t.db.select().from(cimaAgreementClauses), await t.db.select().from(cimaAgreementObligations), await t.db.select().from(cimaContractReminderOffsets)];
    const before = await snapshot();
    const answered: string[] = [];
    for (const who of ['otherAdmin', 'noRole'] as const) {
      for (const template of CONTRACT_TEMPLATES) {
        for (const method of methodsOf(template)) {
          const call = await as(who, method, pathFor(template), method === 'GET' ? undefined : {providerId, title: 'Guessed', status: CLAUSE_STATUS.missing, offsetDays: [7], description: 'Guessed', ownerId, dueOn: '2099-01-01'});
          const text = JSON.stringify(call.body ?? '');
          if (call.status !== 404 || text.includes('Northwind') || text.includes(agreement.id)) answered.push(`${who} ${method} ${template} → ${call.status}`);
        }
      }
    }
    expect(answered).toEqual([]);
    expect(await snapshot()).toEqual(before);
    // An agreement or a clause of one entity cannot be reached through another entity's path, even by a tenant admin.
    const cedar = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Mutual Fund', licenceType: LICENCE_TYPE.mutualFund}})).body.entity.id;
    expect((await callApi(tokens.admin, 'GET', `/api/cima/entities/${cedar}/agreements/${agreement.id}`)).status).toBe(404);
    expect((await callApi(tokens.admin, 'PATCH', `/api/cima/entities/${cedar}/clauses/${agreement.current.clauses[0].id}`, {body: {status: CLAUSE_STATUS.missing}})).status).toBe(404);
    expect((await callApi(tokens.admin, 'PATCH', `/api/cima/entities/${cedar}/obligations/${obligationId}`, {body: {status: OBLIGATION_STATUS.met}})).status).toBe(404);
    // Nor can another entity's provider be named for an agreement.
    expect((await callApi(tokens.admin, 'POST', `/api/cima/entities/${cedar}/agreements`, {body: {providerId, title: 'Moved'}})).status).toBe(400);
  });

  it('S02: a read-only auditor reads the contracts but is refused every change, and an independent reviewer is refused every change but approving a clause', async () => {
    const agreement = await addAgreement();
    const obligationId = (await as('contributor', 'POST', `${base()}/agreements/${agreement.id}/obligations`, {description: 'Quarterly service review', ownerId, dueOn: '2099-03-31'})).body.agreement.obligations[0].id;
    const pathFor = (template: string) =>
      template.replace('{id}', entity).replace('{agreementId}', agreement.id).replace('{clauseId}', agreement.current.clauses[0].id).replace('{obligationId}', obligationId);
    const answered: string[] = [];
    for (const who of ['auditor', 'reviewer'] as const) {
      for (const template of CONTRACT_TEMPLATES) {
        for (const method of methodsOf(template)) {
          if (who === 'reviewer' && template.endsWith('/approve')) continue;
          const call = await as(who, method, pathFor(template), method === 'GET' ? undefined : {title: 'Changed', status: CLAUSE_STATUS.missing, offsetDays: [7], description: 'Changed'});
          if ((method === 'GET') !== (call.status === 200) || (method !== 'GET' && call.status !== 403)) answered.push(`${who} ${method} ${template} → ${call.status}`);
        }
      }
    }
    expect(answered).toEqual([]);
    expect((await t.db.select({title: cimaAgreements.title}).from(cimaAgreements))[0].title).toBe('Northwind master services agreement');
    expect((await t.db.select().from(cimaAgreementClauses)).every((row) => row.status === CLAUSE_STATUS.pending)).toBe(true);
  });

  it('the Contracts tab shows the agreements to someone with a role and is the 404 page to anyone else', async () => {
    await addAgreement();
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    const params = Promise.resolve({entityId: entity});
    cookieToken = tokens.auditor;
    const page = await CimaContractsPage({params});
    expect(page.props.register.agreements.map((agreement: {title: string}) => agreement.title)).toEqual(['Northwind master services agreement']);
    expect(page.props.mayRecord).toBe(false);
    cookieToken = tokens.contributor;
    expect((await CimaContractsPage({params})).props.mayRecord).toBe(true);
    cookieToken = tokens.noRole;
    await expect(CimaContractsPage({params})).rejects.toThrow(NOT_FOUND_PAGE);
  });
});
