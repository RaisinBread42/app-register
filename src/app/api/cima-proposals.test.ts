import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APPLICABILITY,
  CADENCE_NOT_MAPPED,
  CIMA_REPORT_KIND,
  CONTROL_COVERAGE,
  ENTITY_ROLE,
  FINDING_SEVERITY,
  LICENCE_TYPE,
  MEMBER_ROLE,
  PACK_CHANGE,
  PACK_KEY,
  PACK_STATUS,
  PROPOSAL_CONTROL_REF_PREFIX,
  PROPOSAL_TITLE_PREFIX,
  SESSION_TOKEN_PREFIX,
  type EntityRole,
} from '@/lib/constants';
import {CIMA_CYBER_2023, CIMA_CYBER_PROPOSAL_2026, CIMA_VASP_PROPOSAL_2026, type PackDefinition} from '@/lib/cima/packs';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {cimaCalendarTasks, controlPacks, findingControls, userSessions, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail} from '@/lib/email';
import {sha256Hex} from '@/lib/hash';
import {addDaysIso} from '@/lib/notice-alerts';
import {SYSTEM_ACTOR, userActor} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {getCalendar, sendDueCalendarReminders} from '@/lib/services/cima-calendar';
import {listEntityControls, loadControlPack, publishControlPack, reviewControlPack} from '@/lib/services/control-packs';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {exportWorkspace} from '@/lib/services/workspace-export';
import {todayIn} from '@/lib/contract-dates';
import {migrationLine} from '@/lib/ui/cima';
import {COVER_LABEL} from '@/lib/ui/cima-reports';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));

/** [105] The October 2026 proposals: a preview pack and a VASP profile on [94]'s pack model (PGlite). Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const REVIEW_NOTE = 'Checked the drafts against the consultation record of 5 December 2026.';
const NA_RATIONALE = 'The entity has no group structure.';
const TIME_ZONE = 'America/Cayman';
const noonOn = (day: string) => new Date(`${day}T12:00:00-05:00`);

type Holder = 'owner' | 'contributor' | 'reviewer' | 'auditor';
const HOLDERS: [Holder, EntityRole, string, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner', 'olive@example.test'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor', 'casey@example.test'],
  ['reviewer', ENTITY_ROLE.independentReviewer, 'Ivy Reviewer', 'ivy@example.test'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor', 'ada@example.test'],
];
type Control = {id: string; controlRef: string; isPreview: boolean; clauseRef: string; clauseText: string; cadenceBasis: string; packId: string};

describe('[105] CIMA proposed-changes preview pack and VASP profile', () => {
  let workspaceA: string;
  let adminId: string;
  let tokens: Record<Holder | 'admin' | 'otherAdmin' | 'agent', string>;
  let userIds: Record<Holder, string>;
  let keyA: string;
  let harbour: string;
  let today: string;

  const base = (entity = harbour) => `/api/cima/entities/${entity}`;
  const controls = async (entity = harbour) => (await callApi(tokens.owner, 'GET', `${base(entity)}/controls`)).body;
  const load = (packKey: string, token = tokens.owner, entity = harbour) => callApi(token, 'POST', `${base(entity)}/packs`, {body: {packKey}});
  const review = (packId: string, token = tokens.owner) => callApi(token, 'POST', `${base()}/packs/${packId}/review`, {body: {note: REVIEW_NOTE}});
  const publish = (packId: string, token = tokens.owner) => callApi(token, 'POST', `${base()}/packs/${packId}/publish`, {body: {markObligationsApplicable: true}});
  const controlOf = async (ref: string) => ((await controls()).controls as Control[]).find((row) => row.controlRef === ref)!;
  /** Loads, reviews and publishes the in-force CIMA pack as the compliance owner. */
  const activate = async () => {
    const packId = (await load(PACK_KEY.cimaCyber2023)).body.pack.id as string;
    expect((await review(packId)).status).toBe(200);
    expect((await publish(packId)).status).toBe(200);
    return packId;
  };
  const loadPreview = async (packKey: string = PACK_KEY.cimaCyberProposal2026, entity = harbour) => {
    const loaded = await load(packKey, tokens.owner, entity);
    expect(loaded.status, JSON.stringify(loaded.body)).toBe(201);
    return loaded.body.pack;
  };
  const addEntity = async (legalName: string, licenceType: string) =>
    (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName, licenceType, complianceOwnerUserId: userIds.owner}})).body.entity.id as string;
  /** The daily run, which brings the calendar's tasks in line with the registers. */
  const runCalendar = () => sendDueCalendarReminders(t.db, workspaceA, {email: createSinkEmail(), from: 'register@example.test', now: noonOn(today)});
  const tasks = async () => (await t.db.select({id: cimaCalendarTasks.id, dueOn: cimaCalendarTasks.dueOn}).from(cimaCalendarTasks).where(eq(cimaCalendarTasks.entityId, harbour))).sort((a, b) => a.id.localeCompare(b.id));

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
    tokens = {admin: await token('morgan@example.test'), otherAdmin: await token('blake@example.test'), agent: `${SESSION_TOKEN_PREFIX}agent-for-proposals-test`} as typeof tokens;
    await t.db.insert(userSessions).values({id: newId(), workspaceId: workspaceA, userId: adminId, tokenHash: sha256Hex(tokens.agent), expiresAt: new Date(Date.now() + 3_600_000), agentName: 'Claude'});
    for (const [holder, , , email] of HOLDERS) {
      tokens[holder] = await token(email);
    }
    keyA = (await createApiKey(t.db, workspaceA, 'Admin script')).key;
    harbour = await addEntity('Harbour Trust Ltd', LICENCE_TYPE.corporateServices);
    for (const [holder, role] of HOLDERS.slice(1)) {
      expect((await callApi(tokens.admin, 'POST', `${base()}/roles`, {body: {userId: userIds[holder], role}})).status).toBe(201);
    }
    await t.db.update(workspaces).set({alertsSendingEnabled: true, alertsDryRunAt: new Date()}).where(eq(workspaces.id, workspaceA));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('AC1: the preview pack from the 7 Oct 2026 consultations loads as "Proposal, not in force" with its workflows; the VASP profile loads only for a VASP and adds independent audit and smart-contract review evidence', async () => {
    const preview = await loadPreview();
    expect(preview).toMatchObject({packKey: PACK_KEY.cimaCyberProposal2026, isPreview: true, status: PACK_STATUS.unreviewed, controlCount: CIMA_CYBER_PROPOSAL_2026.controls.length});
    expect(preview.title.startsWith(PROPOSAL_TITLE_PREFIX)).toBe(true);
    const view = await controls();
    expect(view.available.filter((pack: {isPreview: boolean}) => pack.isPreview).map((pack: {key: string; isExcluded: boolean}) => [pack.key, pack.isExcluded])).toEqual([
      [PACK_KEY.cimaCyberProposal2026, false],
      [PACK_KEY.cimaVaspProposal2026, true],
    ]);
    expect((view.controls as Control[]).filter((row) => row.packId === preview.id).every((row) => row.isPreview)).toBe(true);
    // The VASP profile is refused for a corporate services entity, and adds its evidence for a VASP.
    expect((await load(PACK_KEY.cimaVaspProposal2026)).status).toBe(400);
    const exchange = await addEntity('Coral Digital Exchange Ltd', LICENCE_TYPE.vasp);
    const vasp = await loadPreview(PACK_KEY.cimaVaspProposal2026, exchange);
    expect(vasp).toMatchObject({isPreview: true, controlCount: CIMA_VASP_PROPOSAL_2026.controls.length});
    const vaspControls = ((await controls(exchange)).controls as (Control & {clauseHeading: string})[]).filter((row) => row.packId === vasp.id).map((row) => row.clauseHeading);
    expect(vaspControls).toEqual(expect.arrayContaining(['Independent audit evidence', 'Smart-contract review evidence']));
  });

  it('T13: preview controls do not change the active score or create statutory deadlines, read through the real score and calendar', async () => {
    await activate();
    expect((await callApi(tokens.owner, 'POST', `${base()}/assessment-schedule`, {body: {firstDueOn: addDaysIso(today, 200)}})).status).toBe(200);
    await runCalendar();
    const scoreBefore = (await controls()).readiness;
    const calendarBefore = await getCalendar(t.db, workspaceA, harbour, {}, noonOn(today));
    const tasksBefore = await tasks();
    expect(tasksBefore.length).toBeGreaterThan(0);

    const preview = await loadPreview();
    expect((await review(preview.id)).status).toBe(200);
    // Decisions on preview controls (an owner, applicability, a rationale someone else approves) stay in the preview.
    const audit = await controlOf('CIMA-R4A-INDEPENDENT-AUDIT');
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${audit.id}`, {body: {applicability: APPLICABILITY.applicable, ownerUserId: userIds.contributor}})).status).toBe(200);
    const insurance = await controlOf('CIMA-R4A-INSURANCE-ASSESSMENT');
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${insurance.id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}})).status).toBe(200);
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/controls/${insurance.id}/approve`)).status).toBe(200);
    const run = await runCalendar();

    expect((await controls()).readiness).toEqual(scoreBefore);
    expect(run.tasksOpened).toBe(0);
    expect(await tasks()).toEqual(tasksBefore);
    expect((await getCalendar(t.db, workspaceA, harbour, {}, noonOn(today))).items).toEqual(calendarBefore.items);
  });

  it('T13: a preview is never published, and only a signed-in compliance owner or Admin reviews one: API keys, AI agents, contributors and auditors get 403', async () => {
    for (const token of [tokens.agent, tokens.contributor, tokens.auditor]) {
      expect((await load(PACK_KEY.cimaCyberProposal2026, token)).status).toBe(403);
    }
    // A script may load it, as [94] lets it load any pack: it starts unreviewed and nothing counts it.
    const loaded = await load(PACK_KEY.cimaCyberProposal2026, keyA);
    expect(loaded.status).toBe(201);
    const preview = loaded.body.pack;
    expect(preview.status).toBe(PACK_STATUS.unreviewed);
    for (const token of [keyA, tokens.agent, tokens.contributor, tokens.auditor, tokens.reviewer]) {
      expect((await review(preview.id, token)).status).toBe(403);
    }
    expect((await review(preview.id)).status).toBe(200);
    for (const token of [keyA, tokens.agent, tokens.contributor]) {
      expect((await publish(preview.id, token)).status).toBe(403);
    }
    const refused = await publish(preview.id);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('not in force');
    expect((await t.db.select({status: controlPacks.status}).from(controlPacks).where(eq(controlPacks.id, preview.id)))[0].status).toBe(PACK_STATUS.reviewed);
  });

  it('T13: publishing a reviewed, in-force version needs a signed-in person and produces the change report with each decision\'s migration; an existing snapshot keeps the old pack', async () => {
    const v1 = await activate();
    await loadPreview();
    const changed = await controlOf('CIMA-R1-6.2.1');
    await callApi(tokens.contributor, 'PATCH', `${base()}/controls/${changed.id}`, {body: {applicability: APPLICABILITY.notApplicable, rationale: NA_RATIONALE}});
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/controls/${changed.id}/approve`)).status).toBe(200);
    const snapshot = await callApi(tokens.contributor, 'POST', `${base()}/report-snapshots`);
    expect(snapshot.status, JSON.stringify(snapshot.body)).toBe(201);
    expect(snapshot.body.snapshot.packVersion).toBe(1);

    // The final text's in-force version: one clause amended, one dropped, one added.
    const removedRef = 'CIMA-R1-6.5.1';
    const v2: PackDefinition = {
      ...CIMA_CYBER_2023,
      version: 2,
      controls: [
        ...CIMA_CYBER_2023.controls
          .filter((control) => control.controlRef !== removedRef)
          .map((control) => (control.controlRef === changed.controlRef ? {...control, clauseText: `${control.clauseText} (final text)`} : control)),
        {...CIMA_CYBER_2023.controls[0], controlRef: 'CIMA-R1-99.1', clauseRef: '99.1'},
      ],
    };
    const definitions = {[PACK_KEY.cimaCyber2023]: v2};
    const owner = {userId: userIds.owner, isTenantAdmin: false};
    const actor = userActor('Olive Owner', userIds.owner);
    const loaded = await loadControlPack(t.db, workspaceA, harbour, {packKey: PACK_KEY.cimaCyber2023}, actor, owner, new Date(), definitions);
    await reviewControlPack(t.db, workspaceA, harbour, loaded.id, {note: REVIEW_NOTE}, actor, owner);
    for (const token of [keyA, tokens.agent, tokens.contributor, tokens.auditor]) {
      expect((await publish(loaded.id, token)).status).toBe(403);
    }
    await expect(publishControlPack(t.db, workspaceA, harbour, loaded.id, {}, {name: 'API key "Admin script"', keyId: newId()}, {userId: null, isTenantAdmin: true}, new Date(), definitions)).rejects.toThrow('signed in');
    const published = await publishControlPack(t.db, workspaceA, harbour, loaded.id, {}, actor, owner, new Date(), definitions);

    expect(published.changeSummary).toBe('1 added, 1 changed, 1 removed');
    expect(published.changes).toEqual([
      {controlRef: changed.controlRef, change: PACK_CHANGE.changed, applicability: APPLICABILITY.notApplicable, isApprovalCleared: true},
      {controlRef: removedRef, change: PACK_CHANGE.removed, applicability: APPLICABILITY.applicable, isApprovalCleared: false},
      // A copy of 1.1, a clause that asks for nothing: not applicable once its pack is reviewed, as the Controls tab shows it.
      {controlRef: 'CIMA-R1-99.1', change: PACK_CHANGE.added, applicability: APPLICABILITY.notApplicable, isApprovalCleared: false},
    ]);
    const view = await controls();
    expect(view.packs.filter((pack: {packKey: string}) => pack.packKey === PACK_KEY.cimaCyber2023).map((pack: {id: string; status: string}) => [pack.id === v1, pack.status])).toEqual([
      [false, PACK_STATUS.active],
      [true, PACK_STATUS.superseded],
    ]);
    // The snapshot keeps version 1; the current reports read version 2.
    const listed = (await callApi(tokens.auditor, 'GET', `${base()}/report-snapshots`)).body.snapshots as {id: string; packVersion: number}[];
    expect(listed.find((row) => row.id === snapshot.body.snapshot.id)?.packVersion).toBe(1);
    const packLine = async (query: string) =>
      ((await callApi(tokens.auditor, 'GET', `${base()}/reports/${CIMA_REPORT_KIND.controls}${query}`)).body.report.cover as {label: string; value: string}[]).find((line) => line.label === COVER_LABEL.pack)?.value;
    expect(await packLine(`?snapshot=${snapshot.body.snapshot.id}`)).toMatch(/, version 1$/);
    expect(await packLine('')).toMatch(/, version 2$/);
  });

  it('T13: the change report states each decision as publishing leaves it: a control the publish marks applicable is applicable, an added clause that asks for nothing is not applicable, and one left to decide says so', async () => {
    await activate();
    const native = CIMA_CYBER_2023.controls.find((control) => control.coverage === CONTROL_COVERAGE.nativeWorkflow)!;
    const noObligation = CIMA_CYBER_2023.controls.find((control) => control.coverage === CONTROL_COVERAGE.notApplicable)!;
    const perEntity = CIMA_CYBER_2023.controls.find((control) => control.coverage === CONTROL_COVERAGE.pending)!;
    const added = (control: typeof native, clauseRef: string) => ({...control, controlRef: `CIMA-R1-${clauseRef}`, clauseRef});
    const v2: PackDefinition = {...CIMA_CYBER_2023, version: 2, controls: [...CIMA_CYBER_2023.controls, added(native, '99.1'), added(noObligation, '99.2'), added(perEntity, '99.3')]};
    const definitions = {[PACK_KEY.cimaCyber2023]: v2};
    const owner = {userId: userIds.owner, isTenantAdmin: false};
    const actor = userActor('Olive Owner', userIds.owner);
    const loaded = await loadControlPack(t.db, workspaceA, harbour, {packKey: PACK_KEY.cimaCyber2023}, actor, owner, new Date(), definitions);
    await reviewControlPack(t.db, workspaceA, harbour, loaded.id, {note: REVIEW_NOTE}, actor, owner);
    // Published the way the screen publishes it: obligations nobody has decided on are marked applicable.
    const published = await publishControlPack(t.db, workspaceA, harbour, loaded.id, {markObligationsApplicable: true}, actor, owner, new Date(), definitions);

    expect(published.changes).toEqual([
      {controlRef: 'CIMA-R1-99.1', change: PACK_CHANGE.added, applicability: APPLICABILITY.applicable, isApprovalCleared: false},
      {controlRef: 'CIMA-R1-99.2', change: PACK_CHANGE.added, applicability: APPLICABILITY.notApplicable, isApprovalCleared: false},
      {controlRef: 'CIMA-R1-99.3', change: PACK_CHANGE.added, applicability: null, isApprovalCleared: false},
    ]);
    expect(published.changes.map(migrationLine)).toEqual(['Applies', 'Does not apply', 'To decide whether it applies']);
    // The report agrees with the Controls tab.
    const shown = (await listEntityControls(t.db, workspaceA, harbour, definitions)).controls.filter((control) => control.controlRef.startsWith('CIMA-R1-99.'));
    expect(shown.map((control) => control.applicability)).toEqual([APPLICABILITY.applicable, APPLICABILITY.notApplicable, APPLICABILITY.pending]);
  });

  it('T13, AC3: a finding or evidence cannot be linked to a preview control, and the findings report leaves out a draft reference an older or imported row still holds', async () => {
    await activate();
    await loadPreview();
    const draft = await controlOf('CIMA-R4A-CHANGE-NOTIFICATION');
    const inForce = await controlOf('CIMA-R1-6.2.1');
    const finding = {title: 'Change log not kept for the core ledger', severity: FINDING_SEVERITY.medium, source: 'Internal audit'};
    const refused = await callApi(tokens.contributor, 'POST', `${base()}/findings`, {body: {...finding, controlIds: [inForce.id, draft.id]}});
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('preview pack');
    const evidence = {title: 'Change log export', url: 'https://ledger.example.test/change-log', collectedOn: today, expiresOn: addDaysIso(today, 365)};
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence`, {body: {...evidence, controlIds: [draft.id]}})).status).toBe(400);
    const opened = await callApi(tokens.contributor, 'POST', `${base()}/findings`, {body: {...finding, controlIds: [inForce.id]}});
    expect(opened.status, JSON.stringify(opened.body)).toBe(201);
    const findingId = opened.body.finding.id as string;
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/findings/${findingId}`, {body: {controlIds: [draft.id]}})).status).toBe(400);

    // A row from before this rule, or from an import, still links the finding to the draft control.
    await t.db.insert(findingControls).values({id: newId(), workspaceId: workspaceA, entityId: harbour, findingId, controlRef: draft.controlRef});
    const report = await callApi(tokens.auditor, 'GET', `${base()}/reports/${CIMA_REPORT_KIND.findings}`);
    expect(report.status).toBe(200);
    expect(JSON.stringify(report.body)).toContain(inForce.controlRef);
    expect(JSON.stringify(report.body)).not.toContain('CIMA-R4');
  });

  it('AC3: a preview control cites no clause, cadence or date the sources lack, and every report and export that holds the preview carries the draft watermark or leaves it out', async () => {
    await activate();
    const preview = await loadPreview();
    const candidate = await controlOf('CIMA-R4A-CHANGE-NOTIFICATION');
    expect(candidate).toMatchObject({clauseRef: '', clauseText: '', cadenceBasis: CADENCE_NOT_MAPPED, isPreview: true});
    expect(await controlOf('CIMA-R4A-18.1')).toMatchObject({clauseRef: '18.1', cadenceBasis: CADENCE_NOT_MAPPED});
    // Reports and their PDFs leave the preview out.
    const report = await callApi(tokens.auditor, 'GET', `${base()}/reports/${CIMA_REPORT_KIND.controls}`);
    expect(report.status).toBe(200);
    expect(JSON.stringify(report.body)).not.toContain('CIMA-R4');
    // The workspace export holds it, marked: its title and the README say it is a proposal, not in force.
    const zip = (await exportWorkspace(t.db, workspaceA, SYSTEM_ACTOR)).toString('utf8');
    expect(zip).toContain(preview.title);
    expect(zip).toContain(`DRAFT: a control pack with is_preview true (its title starts "${PROPOSAL_TITLE_PREFIX}")`);
    expect(zip).toContain(`control_ref that starts "${PROPOSAL_CONTROL_REF_PREFIX}", in any file (pack_controls, pack_changes, entity_controls,`);
  });

  it('S01: workspace B cannot load, review or read the preview of an entity in workspace A', async () => {
    const preview = await loadPreview();
    expect((await load(PACK_KEY.cimaCyberProposal2026, tokens.otherAdmin)).status).toBe(404);
    expect((await review(preview.id, tokens.otherAdmin)).status).toBe(404);
    expect((await callApi(tokens.otherAdmin, 'GET', `${base()}/controls`)).status).toBe(404);
  });

  it('edge: a packKey that names an Object property is a bad request, not a server error', async () => {
    for (const packKey of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect((await load(packKey)).status, packKey).toBe(400);
    }
  });

  it('edge: the draft keeps the funds exclusion, the same proposal cannot be loaded twice, and an archived entity refuses it', async () => {
    const fund = await addEntity('Lagoon Feeder Fund Ltd', LICENCE_TYPE.mutualFund);
    const refused = await load(PACK_KEY.cimaCyberProposal2026, tokens.owner, fund);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('mutual funds');
    await loadPreview();
    expect((await load(PACK_KEY.cimaCyberProposal2026)).status).toBe(400);
    const other = await addEntity('Island Corporate Services Ltd', LICENCE_TYPE.corporateServices);
    expect((await callApi(tokens.admin, 'POST', `${base(other)}/archive`)).status).toBe(200);
    expect((await load(PACK_KEY.cimaCyberProposal2026, tokens.admin, other)).status).toBe(400);
  });
});
