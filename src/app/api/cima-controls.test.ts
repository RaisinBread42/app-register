import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaControlsPage from '@/app/(register)/governance/cima/[entityId]/controls/page';
import {
  APPLICABILITY,
  AUDIT_ACTION,
  CONTROL_COVERAGE,
  CONTROL_STATUS,
  ENTITY_ROLE,
  ENV,
  LICENCE_TYPE,
  MEMBER_ROLE,
  PACK_CHANGE,
  PACK_KEY,
  PACK_STATUS,
  REMOVED_PERSON_NAME,
  type EntityRole,
} from '@/lib/constants';
import {CIMA_CYBER_2023, type PackDefinition} from '@/lib/cima/packs';
import {callApi, fetchFromRoutes} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, controlPacks, entityControls, packChanges, packControls, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR, userActor} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {listEntityControls, loadControlPack, publishControlPack, reviewControlPack} from '@/lib/services/control-packs';
import {createPerson} from '@/lib/services/people';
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

/** [94] CIMA control packs, applicability, review and readiness through the routes (PGlite). Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const NOT_FOUND_PAGE = 'NEXT_HTTP_ERROR_FALLBACK;404';
const REVIEW_NOTE = 'Checked every clause against the April 2023 PDFs; mapping agreed with the board.';
const NA_RATIONALE = 'The entity has no group structure.';

type Holder = 'owner' | 'contributor' | 'reviewer' | 'auditor';
const HOLDERS: [Holder, EntityRole, string, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner', 'olive@example.test'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor', 'casey@example.test'],
  ['reviewer', ENTITY_ROLE.independentReviewer, 'Ivy Reviewer', 'ivy@example.test'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor', 'ada@example.test'],
];

describe('[94] CIMA control packs, applicability, review and readiness', () => {
  let workspaceA: string;
  let tokens: Record<Holder | 'admin' | 'otherAdmin', string>;
  let userIds: Record<Holder, string>;
  let keyA: string;
  let harbour: string;

  const base = (entity = harbour) => `/api/cima/entities/${entity}`;
  const controls = async (token = tokens.owner, entity = harbour) => (await callApi(token, 'GET', `${base(entity)}/controls`)).body;
  const control = async (ref: string) => (await controls()).controls.find((row: {controlRef: string}) => row.controlRef === ref);
  const load = (token = tokens.owner, entity = harbour) => callApi(token, 'POST', `${base(entity)}/packs`, {body: {packKey: PACK_KEY.cimaCyber2023}});
  const review = (packId: string, token = tokens.owner) => callApi(token, 'POST', `${base()}/packs/${packId}/review`, {body: {note: REVIEW_NOTE}});
  const publish = (packId: string, token = tokens.owner, body: object = {}) => callApi(token, 'POST', `${base()}/packs/${packId}/publish`, {body});
  /** Loads, reviews and publishes the CIMA pack as the compliance owner; every control that asks for something becomes applicable. */
  const activate = async () => {
    const packId = (await load()).body.pack.id;
    expect((await review(packId)).status).toBe(200);
    expect((await publish(packId, tokens.owner, {markObligationsApplicable: true})).status).toBe(200);
    return packId as string;
  };
  const addEntity = async (legalName: string, licenceType: string) =>
    (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName, licenceType, complianceOwnerUserId: userIds.owner}})).body.entity.id as string;

  beforeEach(async () => {
    t = await createTestDb();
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
    harbour = await addEntity('Harbour Trust Ltd', LICENCE_TYPE.corporateServices);
    for (const [holder, role] of HOLDERS.slice(1)) {
      expect((await callApi(tokens.admin, 'POST', `${base()}/roles`, {body: {userId: userIds[holder], role}})).status).toBe(201);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC1: loading the CIMA pack seeds one unreviewed control per clause of R1 and R2, each with its source, exact clause, classification and mapping; the owner is a gap', async () => {
    expect((await controls()).packs).toEqual([]);
    const loaded = await load();
    expect(loaded.status).toBe(201);
    expect(loaded.body.pack).toMatchObject({version: 1, status: PACK_STATUS.unreviewed, controlCount: CIMA_CYBER_2023.controls.length, reviewedByName: null, isPreview: false});
    const outsourcing = await control('CIMA-R1-6.5.1');
    expect(outsourcing).toMatchObject({
      docTitle: 'Rule – Cybersecurity for Regulated Entities',
      docVersion: 'April 2023',
      retrievedOn: '2026-12-05',
      effectiveDate: null,
      clauseRef: '6.5.1',
      classification: 'rule',
      featureId: 'F03',
      coverage: CONTROL_COVERAGE.nativeWorkflow,
      owner: null,
      evidence: 'missing',
      status: CONTROL_STATUS.pendingApplicability,
    });
    expect(outsourcing.sourceUrl).toMatch(/_1686262615\.pdf$/);
    expect(outsourcing.clauseText).toBe(CIMA_CYBER_2023.controls.find((row) => row.controlRef === 'CIMA-R1-6.5.1')!.clauseText);
    // Unreviewed, even a clause that asks for nothing is not yet approved as not applicable.
    expect((await control('CIMA-R1-4.1.1')).status).toBe(CONTROL_STATUS.pendingApplicability);
    expect((await controls()).readiness.percent).toBeNull();
  });

  it('T01 (AC2): a corporate services licensee can activate a reviewed pack; its controls then count in readiness', async () => {
    const packId = await activate();
    const view = await controls();
    expect(view.packs[0]).toMatchObject({id: packId, status: PACK_STATUS.active, changeSummary: `First version: ${CIMA_CYBER_2023.controls.length} controls`});
    const obligations = CIMA_CYBER_2023.controls.filter((row) => row.coverage === CONTROL_COVERAGE.nativeWorkflow || row.coverage === CONTROL_COVERAGE.externalEvidence).length;
    const toDecide = CIMA_CYBER_2023.controls.filter((row) => row.coverage === CONTROL_COVERAGE.pending).length;
    // No evidence is recorded yet: every applicable control is a gap, so readiness is 0%, never a pass. A clause the pack
    // leaves to the entity (it says must or should but may not apply) waits for a decision.
    expect(view.readiness).toMatchObject({applicable: obligations, verified: 0, pendingApplicability: toDecide, percent: 0, isFullyReady: false});
    expect((await control('CIMA-R1-3.5')).status).toBe(CONTROL_STATUS.pendingApplicability);
    expect(view.readiness.byStatus[CONTROL_STATUS.missingEvidence]).toBe(obligations);
    expect((await control('CIMA-R1-4.1.1')).status).toBe(CONTROL_STATUS.notApplicable);
  });

  it('T01 (AC2): a private fund or a regulated mutual fund does not inherit the cybersecurity pack (R1 3.1 footnote 1)', async () => {
    for (const licence of [LICENCE_TYPE.privateFund, LICENCE_TYPE.mutualFund]) {
      const fund = await addEntity(`Cedar ${licence} Ltd`, licence);
      const refused = await load(tokens.admin, fund);
      expect(refused.status).toBe(400);
      expect(refused.body.error).toContain('footnote 1');
      const view = await controls(tokens.admin, fund);
      expect(view.packs).toEqual([]);
      expect(view.available[0]).toMatchObject({key: PACK_KEY.cimaCyber2023, isExcluded: true});
      expect(view.readiness.percent).toBeNull();
    }
  });

  it('T01 (AC2): an unreviewed source cannot be activated', async () => {
    const packId = (await load()).body.pack.id;
    const refused = await publish(packId);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('Review the source mapping');
    expect((await controls()).packs[0].status).toBe(PACK_STATUS.unreviewed);
  });

  it('T01 (AC2): updating a pack keeps the old version, its controls and the entity decisions, and produces a change summary', async () => {
    const v1 = await activate();
    const rationale = {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE};
    const groupControl = await control('CIMA-R1-6.2.1');
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${groupControl.id}`, {body: rationale})).status).toBe(200);
    const [first, second, ...rest] = CIMA_CYBER_2023.controls;
    const v2: PackDefinition = {
      ...CIMA_CYBER_2023,
      version: 2,
      controls: [{...first, clauseText: `${first.clauseText} (amended)`}, ...rest, {...second, controlRef: 'CIMA-R2-99.1', clauseRef: '99.1'}],
    };
    const definitions = {[PACK_KEY.cimaCyber2023]: v2};
    const owner = {userId: userIds.owner, isTenantAdmin: false};
    const actor = userActor('Olive Owner', userIds.owner);
    const loaded = await loadControlPack(t.db, workspaceA, harbour, {packKey: PACK_KEY.cimaCyber2023}, actor, owner, new Date(), definitions);
    await reviewControlPack(t.db, workspaceA, harbour, loaded.id, {note: REVIEW_NOTE}, actor, owner);
    const published = await publishControlPack(t.db, workspaceA, harbour, loaded.id, {}, actor, owner, new Date(), definitions);
    expect(published.changeSummary).toBe('1 added, 1 changed, 1 removed');
    expect(published.changes).toEqual(
      // [105] Each decision as publishing leaves it: 1.1 and 1.2 ask for nothing, so in the new version they do not apply.
      expect.arrayContaining([
        {controlRef: 'CIMA-R2-99.1', change: PACK_CHANGE.added, applicability: APPLICABILITY.notApplicable, isApprovalCleared: false},
        {controlRef: first.controlRef, change: PACK_CHANGE.changed, applicability: APPLICABILITY.notApplicable, isApprovalCleared: false},
        {controlRef: second.controlRef, change: PACK_CHANGE.removed, applicability: null, isApprovalCleared: false},
      ]),
    );
    const view = await listEntityControls(t.db, workspaceA, harbour, definitions);
    expect(view.packs.map((pack) => [pack.version, pack.status])).toEqual([
      [2, PACK_STATUS.active],
      [1, PACK_STATUS.superseded],
    ]);
    expect((await t.db.select().from(packControls).where(eq(packControls.packId, v1))).length).toBe(CIMA_CYBER_2023.controls.length);
    expect(view.controls.find((row) => row.controlRef === 'CIMA-R1-6.2.1')).toMatchObject({applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE, packVersion: 2});
  });

  it('AC3: not applicable needs a rationale and counts only once another person approves it; its author cannot, and a change clears the approval', async () => {
    await activate();
    const target = await control('CIMA-R1-6.2.1');
    const url = `${base()}/controls/${target.id}`;
    const pendingBefore = (await controls()).readiness.pendingApplicability;
    expect((await callApi(tokens.contributor, 'PATCH', url, {body: {applicability: APPLICABILITY.notApplicable}})).status).toBe(400);
    const marked = await callApi(tokens.contributor, 'PATCH', url, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}});
    expect(marked.body.control).toMatchObject({status: CONTROL_STATUS.pendingApplicability, isRationaleApproved: false, decidedByName: 'Casey Contributor', decidedByUserId: userIds.contributor});
    expect((await controls()).readiness.pendingApplicability).toBe(pendingBefore + 1);
    // The owner marks another control not applicable and cannot approve their own rationale.
    const own = await control('CIMA-R1-6.3.1');
    await callApi(tokens.owner, 'PATCH', `${base()}/controls/${own.id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}});
    expect((await callApi(tokens.owner, 'POST', `${base()}/controls/${own.id}/approve`)).status).toBe(403);
    const approved = await callApi(tokens.reviewer, 'POST', `${url}/approve`);
    expect(approved.body.control).toMatchObject({status: CONTROL_STATUS.notApplicable, isRationaleApproved: true, approvedByName: 'Ivy Reviewer'});
    const changedBack = await callApi(tokens.contributor, 'PATCH', url, {body: {applicability: APPLICABILITY.applicable}});
    expect(changedBack.body.control).toMatchObject({applicability: APPLICABILITY.applicable, rationale: null, approvedByName: null, status: CONTROL_STATUS.missingEvidence});
  });

  it("[41] removing a person's personal data replaces their copied name on every pack, change report and control decision, and keeps the user ids", async () => {
    const packId = await activate();
    const target = await control('CIMA-R1-6.2.1');
    await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${target.id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}});
    await callApi(tokens.reviewer, 'POST', `${base()}/controls/${target.id}/approve`);
    for (const [, , name, email] of HOLDERS.slice(0, 3)) {
      const person = await createPerson(t.db, workspaceA, {name, email});
      await removePersonalData(t.db, workspaceA, person.id, SYSTEM_ACTOR);
    }

    const removedNames = HOLDERS.slice(0, 3).map(([, , name]) => name);
    for (const table of [controlPacks, packControls, packChanges, entityControls]) {
      const text = JSON.stringify(await t.db.select().from(table));
      for (const name of removedNames) {
        expect(text).not.toContain(name);
      }
    }
    const [pack] = await t.db.select().from(controlPacks).where(eq(controlPacks.id, packId));
    expect(pack).toMatchObject({reviewedByUserId: userIds.owner, reviewedByName: REMOVED_PERSON_NAME, publishedByUserId: userIds.owner, publishedByName: REMOVED_PERSON_NAME});
    const [decision] = await t.db.select().from(entityControls).where(eq(entityControls.controlRef, target.controlRef));
    expect(decision).toMatchObject({decidedByUserId: userIds.contributor, decidedByName: REMOVED_PERSON_NAME, approvedByUserId: userIds.reviewer, approvedByName: REMOVED_PERSON_NAME});
  });

  it('AC3: setting only the owner of a control records no applicability decision: a no-obligation clause stays not applicable and publishing still marks an obligation applicable', async () => {
    const packId = (await load()).body.pack.id;
    const definition = await control('CIMA-R1-1.1');
    const obligation = await control('CIMA-R1-6.5.1');
    for (const target of [definition, obligation]) {
      expect((await callApi(tokens.owner, 'PATCH', `${base()}/controls/${target.id}`, {body: {ownerUserId: userIds.contributor}})).status).toBe(200);
    }
    expect((await review(packId)).status).toBe(200);
    expect((await publish(packId, tokens.owner, {markObligationsApplicable: true})).status).toBe(200);
    expect(await control('CIMA-R1-1.1')).toMatchObject({applicability: APPLICABILITY.notApplicable, status: CONTROL_STATUS.notApplicable, owner: {id: userIds.contributor, name: 'Casey Contributor'}});
    expect(await control('CIMA-R1-6.5.1')).toMatchObject({applicability: APPLICABILITY.applicable, status: CONTROL_STATUS.missingEvidence});
    const before = (await controls()).readiness;
    const owned = await callApi(tokens.owner, 'PATCH', `${base()}/controls/${definition.id}`, {body: {ownerUserId: userIds.reviewer}});
    expect(owned.body.control).toMatchObject({applicability: APPLICABILITY.notApplicable, status: CONTROL_STATUS.notApplicable, decidedByName: null});
    expect((await controls()).readiness).toEqual(before);
  });

  it('AC3: only a person signed in can mark a control not applicable; an API key is refused, though it may still set the owner or mark one applicable', async () => {
    await activate();
    const target = await control('CIMA-R1-6.2.1');
    const url = `${base()}/controls/${target.id}`;
    expect((await callApi(keyA, 'PATCH', url, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}})).status).toBe(403);
    expect((await callApi(keyA, 'PATCH', url, {body: {ownerUserId: userIds.owner}})).status).toBe(200);
    expect((await callApi(keyA, 'PATCH', url, {body: {applicability: APPLICABILITY.applicable}})).body.control.applicability).toBe(APPLICABILITY.applicable);
    expect((await control('CIMA-R1-6.2.1')).status).toBe(CONTROL_STATUS.missingEvidence);
  });

  it('T01: an entity whose licence becomes a regulated mutual fund leaves the cybersecurity pack out of its readiness and Controls table, and keeps its history', async () => {
    await activate();
    await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${(await control('CIMA-R1-6.2.1')).id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}});
    expect((await callApi(tokens.owner, 'PATCH', base(), {body: {licenceType: LICENCE_TYPE.mutualFund}})).status).toBe(200);
    const view = await controls();
    expect(view.available[0].isExcluded).toBe(true);
    expect(view.controls).toEqual([]);
    expect(view.readiness).toMatchObject({applicable: 0, pendingApplicability: 0, percent: null});
    expect(view.packs.map((pack: {status: string}) => pack.status)).toEqual([PACK_STATUS.active]);
    expect((await t.db.select().from(entityControls).where(eq(entityControls.controlRef, 'CIMA-R1-6.2.1')))[0]).toMatchObject({rationale: NA_RATIONALE});
  });

  it('T01: a clause whose text changed in the new version needs a fresh approval of its not-applicable rationale', async () => {
    await activate();
    const target = await control('CIMA-R1-6.2.1');
    await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${target.id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}});
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/controls/${target.id}/approve`)).body.control.status).toBe(CONTROL_STATUS.notApplicable);
    const v2: PackDefinition = {
      ...CIMA_CYBER_2023,
      version: 2,
      controls: CIMA_CYBER_2023.controls.map((row) => (row.controlRef === 'CIMA-R1-6.2.1' ? {...row, clauseText: `${row.clauseText} This now also applies to every standalone entity.`} : row)),
    };
    const definitions = {[PACK_KEY.cimaCyber2023]: v2};
    const owner = {userId: userIds.owner, isTenantAdmin: false};
    const actor = userActor('Olive Owner', userIds.owner);
    const loaded = await loadControlPack(t.db, workspaceA, harbour, {packKey: PACK_KEY.cimaCyber2023}, actor, owner, new Date(), definitions);
    await reviewControlPack(t.db, workspaceA, harbour, loaded.id, {note: REVIEW_NOTE}, actor, owner);
    const published = await publishControlPack(t.db, workspaceA, harbour, loaded.id, {}, actor, owner, new Date(), definitions);
    expect(published.changes).toEqual([{controlRef: 'CIMA-R1-6.2.1', change: PACK_CHANGE.changed, applicability: APPLICABILITY.notApplicable, isApprovalCleared: true}]);
    const view = await listEntityControls(t.db, workspaceA, harbour, definitions);
    expect(view.controls.find((row) => row.controlRef === 'CIMA-R1-6.2.1')).toMatchObject({
      applicability: APPLICABILITY.notApplicable,
      rationale: NA_RATIONALE,
      approvedByName: null,
      status: CONTROL_STATUS.pendingApplicability,
    });
  });

  it('AC5: only a compliance owner or an Admin reviews and publishes, signed in; the reviewer and date are kept, and no script result approves itself', async () => {
    const packId = (await load()).body.pack.id;
    for (const holder of ['contributor', 'reviewer', 'auditor'] as const) {
      expect((await review(packId, tokens[holder])).status, holder).toBe(403);
    }
    // An API key is a script: it may load a pack as tenant admin, but never review or publish one.
    const scripted = await callApi(keyA, 'POST', `${base()}/packs/${packId}/review`, {body: {note: REVIEW_NOTE}});
    expect(scripted.status).toBe(403);
    expect((await review(packId, tokens.admin)).body.pack).toMatchObject({status: PACK_STATUS.reviewed, reviewedByName: 'Morgan Admin', reviewNote: REVIEW_NOTE});
    expect((await callApi(keyA, 'POST', `${base()}/packs/${packId}/publish`, {body: {}})).status).toBe(403);
    expect((await publish(packId, tokens.contributor)).status).toBe(403);
    const published = await publish(packId);
    expect(published.body.pack).toMatchObject({status: PACK_STATUS.active, publishedByName: 'Olive Owner'});
    expect(published.body.pack.reviewedAt).not.toBeNull();
    const actions = (await t.db.select({action: auditEvents.action, actor: auditEvents.actor}).from(auditEvents).where(eq(auditEvents.subjectId, packId))).map((event) => event.action);
    expect(actions).toEqual([AUDIT_ACTION.packLoaded, AUDIT_ACTION.packReviewed, AUDIT_ACTION.packPublished]);
  });

  it('T13 (AC6): a preview pack shows as a draft, is left out of readiness, cannot be published, and publishing the in-force version leaves the old one as it was', async () => {
    await activate();
    const preview: PackDefinition = {...CIMA_CYBER_2023, version: 2, isPreview: true, title: 'Proposed changes (October 2026 consultation)'};
    const definitions = {[PACK_KEY.cimaCyber2023]: preview};
    const owner = {userId: userIds.owner, isTenantAdmin: false};
    const actor = userActor('Olive Owner', userIds.owner);
    const before = (await controls()).readiness;
    const loaded = await loadControlPack(t.db, workspaceA, harbour, {packKey: PACK_KEY.cimaCyber2023}, actor, owner, new Date(), definitions);
    expect(loaded).toMatchObject({isPreview: true, status: PACK_STATUS.unreviewed});
    await reviewControlPack(t.db, workspaceA, harbour, loaded.id, {note: REVIEW_NOTE}, actor, owner);
    await expect(publishControlPack(t.db, workspaceA, harbour, loaded.id, {}, actor, owner, new Date(), definitions)).rejects.toThrow('not in force');
    const view = await listEntityControls(t.db, workspaceA, harbour, definitions);
    expect(view.readiness).toEqual(before);
    expect(view.packs.find((pack) => pack.id === loaded.id)?.status).toBe(PACK_STATUS.reviewed);
    expect((await t.db.select({status: controlPacks.status}).from(controlPacks).where(eq(controlPacks.isPreview, false)))[0].status).toBe(PACK_STATUS.active);
  });

  it('AC8: the Controls tab lists each control with its source and status for anyone with a role, and is the 404 page for someone without one', async () => {
    await activate();
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    const params = Promise.resolve({entityId: harbour});
    cookieToken = tokens.auditor;
    const page = await CimaControlsPage({params});
    expect(page.props.view.controls).toHaveLength(CIMA_CYBER_2023.controls.length);
    expect(page.props.view.controls[0]).toMatchObject({docTitle: expect.any(String), clauseText: expect.any(String), status: expect.any(String)});
    expect(page.props.mayRecord).toBe(false);
    cookieToken = tokens.otherAdmin;
    await expect(CimaControlsPage({params})).rejects.toThrow(NOT_FOUND_PAGE);
  });

  it('S01, S02: workspace B cannot reach the controls of A, and a read-only auditor can change nothing on them', async () => {
    await activate();
    const target = await control('CIMA-R1-6.5.1');
    expect((await callApi(tokens.otherAdmin, 'GET', `${base()}/controls`)).status).toBe(404);
    expect((await callApi(tokens.otherAdmin, 'PATCH', `${base()}/controls/${target.id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}})).status).toBe(404);
    expect((await callApi(tokens.auditor, 'PATCH', `${base()}/controls/${target.id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}})).status).toBe(403);
    expect((await callApi(tokens.auditor, 'POST', `${base()}/controls/${target.id}/approve`)).status).toBe(403);
    expect((await callApi(tokens.auditor, 'GET', `${base()}/controls`)).status).toBe(200);
  });

  it("edge: a control id of another entity is not found through this one, and an owner must be a member of the workspace", async () => {
    await activate();
    const other = await addEntity('Island Corporate Services Ltd', LICENCE_TYPE.corporateServices);
    const target = await control('CIMA-R1-6.5.1');
    expect((await callApi(tokens.admin, 'PATCH', `${base(other)}/controls/${target.id}`, {body: {applicability: APPLICABILITY.applicable}})).status).toBe(404);
    expect((await callApi(tokens.owner, 'PATCH', `${base()}/controls/${target.id}`, {body: {ownerUserId: newId()}})).status).toBe(400);
    const owned = await callApi(tokens.owner, 'PATCH', `${base()}/controls/${target.id}`, {body: {ownerUserId: userIds.contributor}});
    expect(owned.body.control.owner).toEqual({id: userIds.contributor, name: 'Casey Contributor'});
  });

  it("T13: a preview's version number does not block loading the in-force version, and its controls are listed apart and never counted", async () => {
    const preview: PackDefinition = {...CIMA_CYBER_2023, version: 2, isPreview: true, title: 'Proposed changes (October 2026 consultation)'};
    const owner = {userId: userIds.owner, isTenantAdmin: false};
    const actor = userActor('Olive Owner', userIds.owner);
    await loadControlPack(t.db, workspaceA, harbour, {packKey: PACK_KEY.cimaCyber2023}, actor, owner, new Date(), {[PACK_KEY.cimaCyber2023]: preview});
    const packId = await activate();
    const view = await controls();
    expect(view.packs.find((pack: {id: string}) => pack.id === packId)).toMatchObject({version: 1, status: PACK_STATUS.active});
    const inForce = view.controls.filter((row: {isPreview: boolean}) => !row.isPreview);
    expect(inForce).toHaveLength(CIMA_CYBER_2023.controls.length);
    expect(view.controls.filter((row: {isPreview: boolean}) => row.isPreview)).toHaveLength(CIMA_CYBER_2023.controls.length);
    expect(view.readiness.applicable + view.readiness.pendingApplicability + view.readiness.byStatus[CONTROL_STATUS.notApplicable]).toBe(CIMA_CYBER_2023.controls.length);
  });

  it('edge: the same version cannot be loaded twice, and an archived entity refuses every control change', async () => {
    await activate();
    expect((await load()).status).toBe(400);
    const target = await control('CIMA-R1-6.5.1');
    expect((await callApi(tokens.admin, 'POST', `${base()}/archive`)).status).toBe(200);
    expect((await callApi(tokens.owner, 'PATCH', `${base()}/controls/${target.id}`, {body: {ownerUserId: userIds.owner}})).status).toBe(400);
  });
});
