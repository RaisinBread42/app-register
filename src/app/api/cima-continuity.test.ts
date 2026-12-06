import {eq, inArray} from 'drizzle-orm';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaContinuityPage from '@/app/(register)/governance/cima/[entityId]/continuity/page';
import {
  APP_CRITICALITY,
  APP_KIND,
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CONTINUITY_GAP,
  DEFAULT_ENTITY_TIME_ZONE,
  DISPOSAL_METHOD,
  ENTITY_ROLE,
  ENV,
  EXERCISE_RESULT,
  EXIT_TASK_KIND,
  EXIT_TASK_PROMPT,
  EXIT_TASK_STATUS,
  LICENCE_TYPE,
  MATERIALITY,
  MEMBER_ROLE,
  REMOVED_PERSON_NAME,
} from '@/lib/constants';
import {callApi, fetchFromRoutes, ROUTES} from '@/lib/api/test/client';
import {todayIn} from '@/lib/contract-dates';
import {auditEvents} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {addDaysIso} from '@/lib/notice-alerts';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {exerciseOutcome} from '@/lib/services/cima-continuity';
import {createPerson} from '@/lib/services/people';
import {removePersonalData} from '@/lib/services/personal-data';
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

/** [104] CIMA continuity, recovery and exit through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const VERDICTS = /compliant|certified|CIMA-approved/i;
const sorted = (rows: unknown[][]) => rows.map((row) => JSON.stringify(row)).sort();

describe('[104] CIMA continuity, recovery and exit API', () => {
  let tokens: Record<'admin' | 'contributor' | 'auditor', string>;
  let keyA: string;
  let workspaceA: string;
  let contributorId: string;
  let entity: string;
  let today: string;
  let assets: Record<'crm' | 'payroll' | 'intranet', string>;
  let northwind: string;
  let hosting: string;

  const base = () => `/api/cima/entities/${entity}`;
  const as = (who: keyof typeof tokens, method: string, url: string, body?: unknown) => callApi(tokens[who], method, url, {body});
  const register = async () => (await as('auditor', 'GET', `${base()}/continuity-plans`)).body;
  const addEvidence = async (title: string) => {
    const call = await as('contributor', 'POST', `${base()}/evidence`, {title, collectedOn: today, expiresOn: addDaysIso(today, 365), url: 'https://evidence.example.test/continuity'});
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.evidence.id as string;
  };
  const addPlan = async (body: Record<string, unknown>) => {
    const call = await as('contributor', 'POST', `${base()}/continuity-plans`, {title: 'Client services continuity plan', ...body});
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.plan;
  };
  const schedule = async (planId: string, assetId: string, scheduledOn = addDaysIso(today, 7)) => {
    const call = await as('contributor', 'POST', `${base()}/continuity-plans/${planId}/exercises`, {title: 'Restore from last night’s backup', assetId, scheduledOn});
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.exercise;
  };
  const record = (exerciseId: string, body: Record<string, unknown>, who: keyof typeof tokens = 'contributor') =>
    as(who, 'POST', `${base()}/exercises/${exerciseId}/result`, {performedOn: today, isRecovered: true, ...body});
  const terminate = (arrangementId: string) => as('contributor', 'POST', `${base()}/arrangements/${arrangementId}/terminate`, {});
  const complete = (taskId: string, body: Record<string, unknown>, who: keyof typeof tokens = 'contributor') => as(who, 'POST', `${base()}/exit-tasks/${taskId}/complete`, {doneOn: today, ...body});
  /** The events about these records as [action, note, from, to], in a fixed order: one request's events share a time. */
  const eventsOf = async (subjectIds: string[]) =>
    sorted((await t.db.select().from(auditEvents).where(inArray(auditEvents.subjectId, subjectIds))).map(({action, note, fromValue, toValue}) => [action, note, fromValue, toValue]));

  beforeEach(async () => {
    t = await createTestDb();
    today = todayIn(DEFAULT_ENTITY_TIME_ZONE, new Date());
    let adminId: string;
    ({workspaceId: workspaceA, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
    contributorId = await addUser(t.db, workspaceA, {name: 'Casey Contributor', email: 'casey@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const auditorId = await addUser(t.db, workspaceA, {name: 'Ada Auditor', email: 'ada@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), contributor: await token('casey@example.test'), auditor: await token('ada@example.test')};
    keyA = (await createApiKey(t.db, workspaceA, 'Harbour scripts')).key;
    entity = (await as('admin', 'POST', '/api/cima/entities', {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: adminId})).body.entity.id;
    for (const [userId, role] of [[contributorId, ENTITY_ROLE.contributor], [auditorId, ENTITY_ROLE.readOnlyAuditor]] as const) {
      expect((await as('admin', 'POST', `${base()}/roles`, {userId, role})).status).toBe(201);
    }
    const ownerId = (await createPerson(t.db, workspaceA, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    const link = async (name: string, criticality: string, objectives: Record<string, number | null>) => {
      const appId = (await as('admin', 'POST', '/api/apps', {name, kind: APP_KIND.saas, ownerId, criticality})).body.app.id;
      const call = await as('contributor', 'POST', `${base()}/assets`, {appId, ...objectives});
      expect(call.status, JSON.stringify(call.body)).toBe(201);
      return call.body.asset.id as string;
    };
    assets = {
      crm: await link('Harbour CRM', APP_CRITICALITY.critical, {rtoHours: 4, rpoHours: 1}),
      payroll: await link('Payroll Portal', APP_CRITICALITY.critical, {rtoHours: 8, rpoHours: null}),
      intranet: await link('Staff Intranet', APP_CRITICALITY.low, {}),
    };
    northwind = (await as('contributor', 'POST', `${base()}/providers`, {legalName: 'Northwind Cloud Ltd', services: 'Hosting and backups'})).body.provider.id;
    hosting = (await as('contributor', 'POST', `${base()}/providers/${northwind}/arrangements`, {service: 'Cloud hosting of the client portal', materiality: MATERIALITY.material, materialityRationale: 'Client data', ownerId})).body.arrangement.id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC1: a continuity plan links the critical apps and providers and records their RTO and RPO, backups, restoration tests, provider recovery evidence, alternative provider, exit plan, exit steps and data-disposal evidence; each missing fact is a gap', async () => {
    // Before any plan, every critical app and material provider is uncovered: a gap, not a pass.
    expect(await register()).toMatchObject({
      plans: [],
      uncoveredApps: [
        {id: assets.crm, name: 'Harbour CRM'},
        {id: assets.payroll, name: 'Payroll Portal'},
      ],
      uncoveredProviders: [{id: northwind, name: 'Northwind Cloud Ltd'}],
    });
    const bare = await addPlan({});
    expect(bare.gaps).toEqual([CONTINUITY_GAP.owner, CONTINUITY_GAP.planDocument, CONTINUITY_GAP.noApps, CONTINUITY_GAP.backups, CONTINUITY_GAP.backupEvidence]);

    const [planDoc, backupLog, drCommitments, exitPlan, destruction] = [
      await addEvidence('Business continuity plan 2026'),
      await addEvidence('Nightly backup log'),
      await addEvidence('Northwind recovery commitments'),
      await addEvidence('Northwind exit plan'),
      await addEvidence('Certificate of destruction'),
    ];
    const changes = {ownerUserId: contributorId, planEvidenceId: planDoc, backups: 'Nightly snapshots kept 35 days in a second region', backupEvidenceId: backupLog, assetIds: [assets.crm, assets.payroll], providerIds: [northwind]};
    const linked = (await as('contributor', 'PATCH', `${base()}/continuity-plans/${bare.id}`, changes)).body.plan;
    expect(linked).toMatchObject({
      owner: {id: contributorId, name: 'Casey Contributor'},
      planEvidence: {id: planDoc, title: 'Business continuity plan 2026'},
      backups: changes.backups,
      backupEvidence: {id: backupLog, title: 'Nightly backup log'},
      assets: [
        {assetId: assets.crm, name: 'Harbour CRM', criticality: APP_CRITICALITY.critical, rtoHours: 4, rpoHours: 1, latestResult: null},
        {assetId: assets.payroll, name: 'Payroll Portal', rtoHours: 8, rpoHours: null, latestResult: null},
      ],
      providers: [{providerId: northwind, name: 'Northwind Cloud Ltd', alternative: null, recoveryEvidence: null, exitPlanEvidence: null}],
    });
    // A missing objective, provider fact, restoration test or exit plan is a gap, never a pass.
    expect(linked.gaps).toEqual([CONTINUITY_GAP.objectives, CONTINUITY_GAP.providerRecovery, CONTINUITY_GAP.alternative, CONTINUITY_GAP.exitPlan, CONTINUITY_GAP.untested]);
    const provider = (await as('contributor', 'PATCH', `${base()}/continuity-plans/${bare.id}/providers/${northwind}`, {alternative: 'Contoso Hosting Ltd', recoveryEvidenceId: drCommitments, exitPlanEvidenceId: exitPlan})).body.plan;
    expect(provider.providers).toEqual([
      {providerId: northwind, name: 'Northwind Cloud Ltd', alternative: 'Contoso Hosting Ltd', recoveryEvidence: {id: drCommitments, title: 'Northwind recovery commitments'}, exitPlanEvidence: {id: exitPlan, title: 'Northwind exit plan'}},
    ]);
    expect(provider.gaps).toEqual([CONTINUITY_GAP.objectives, CONTINUITY_GAP.untested]);
    // Exit steps and the data disposal of the arrangement, with evidence of destruction.
    expect((await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {title: 'Export the client database', dueOn: addDaysIso(today, 30)})).status).toBe(201);
    const disposal = (await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {kind: EXIT_TASK_KIND.dataDisposal})).body.exitTask;
    expect(disposal).toMatchObject({kind: EXIT_TASK_KIND.dataDisposal, title: EXIT_TASK_PROMPT.dataDisposal, status: EXIT_TASK_STATUS.open, provider: {id: northwind}});
    expect((await complete(disposal.id, {disposalMethod: DISPOSAL_METHOD.destroyed, evidenceId: destruction})).body.exitTask).toMatchObject({
      status: EXIT_TASK_STATUS.done,
      disposalMethod: DISPOSAL_METHOD.destroyed,
      evidence: {id: destruction, title: 'Certificate of destruction'},
      doneByName: 'Casey Contributor',
    });
    const after = await register();
    expect(after).toMatchObject({uncoveredApps: [], uncoveredProviders: []});
    expect(after.exitTasks.map((task: {title: string; status: string}) => [task.title, task.status])).toEqual([
      ['Export the client database', EXIT_TASK_STATUS.open],
      [EXIT_TASK_PROMPT.dataDisposal, EXIT_TASK_STATUS.done],
    ]);

    // The history keeps every change: from and to for ids, the field's name only for free text.
    expect(await eventsOf([bare.id])).toEqual(sorted([
      [AUDIT_ACTION.continuityPlanAdded, null, null, null],
      [AUDIT_ACTION.continuityPlanChanged, 'ownerUserId', null, contributorId],
      [AUDIT_ACTION.continuityPlanChanged, 'planEvidenceId', null, planDoc],
      [AUDIT_ACTION.continuityPlanChanged, 'backupEvidenceId', null, backupLog],
      [AUDIT_ACTION.continuityPlanChanged, 'assetIds', null, [assets.crm, assets.payroll].sort().join(' ')],
      [AUDIT_ACTION.continuityPlanChanged, 'providerIds', null, northwind],
      [AUDIT_ACTION.continuityPlanChanged, 'backups', null, null],
      [AUDIT_ACTION.continuityProviderChanged, `recoveryEvidenceId (${northwind})`, null, drCommitments],
      [AUDIT_ACTION.continuityProviderChanged, `exitPlanEvidenceId (${northwind})`, null, exitPlan],
      [AUDIT_ACTION.continuityProviderChanged, `alternative (${northwind})`, null, null],
    ]));
    // The owner by id, never by name or email, and no free text: no personal data in what an event records.
    const recorded = JSON.stringify((await t.db.select().from(auditEvents)).map(({note, fromValue, toValue}) => [note, fromValue, toValue]));
    expect(recorded).not.toMatch(/Casey|casey@example\.test|Nightly snapshots|Contoso Hosting/);
    // Kept out of the register's activity, which every member reads.
    expect(JSON.stringify((await as('auditor', 'GET', '/api/audit-events')).body)).not.toContain(bare.id);
  });

  it('AC2: an exercise is scheduled for an app the plan covers, and records the actual recovery duration and data loss, its result, exceptions and follow-up, by a person signed in', async () => {
    const plan = await addPlan({assetIds: [assets.crm, assets.payroll]});
    // Only an app the plan covers can be exercised.
    expect((await as('contributor', 'POST', `${base()}/continuity-plans/${plan.id}/exercises`, {title: 'Restore', assetId: assets.intranet, scheduledOn: today})).status).toBe(400);
    const scheduled = await schedule(plan.id, assets.crm);
    expect(scheduled).toMatchObject({asset: {id: assets.crm, name: 'Harbour CRM'}, isRecorded: false, isOverdue: false, result: null, performedOn: null});
    const overdue = await schedule(plan.id, assets.payroll, addDaysIso(today, -3));
    expect(overdue.isOverdue).toBe(true);
    expect((await register()).plans[0].gaps).toEqual(expect.arrayContaining([CONTINUITY_GAP.untested, CONTINUITY_GAP.exerciseOverdue]));

    const evidenceId = await addEvidence('CRM restore log');
    const recorded = await record(scheduled.id, {recoveryMinutes: 180, dataLossMinutes: 30, exceptions: 'The DNS change was made by hand', followUp: 'Script the DNS change', evidenceId});
    expect(recorded.status, JSON.stringify(recorded.body)).toBe(200);
    expect(recorded.body.exercise).toMatchObject({
      isRecorded: true,
      performedOn: today,
      isRecovered: true,
      recoveryMinutes: 180,
      dataLossMinutes: 30,
      targetRtoHours: 4,
      targetRpoHours: 1,
      rtoOutcome: EXERCISE_RESULT.pass,
      rpoOutcome: EXERCISE_RESULT.pass,
      result: EXERCISE_RESULT.pass,
      exceptions: 'The DNS change was made by hand',
      followUp: 'Script the DNS change',
      evidence: {id: evidenceId, title: 'CRM restore log'},
      recordedByName: 'Casey Contributor',
    });
    const plans = (await register()).plans;
    expect(plans[0].assets.find((asset: {assetId: string}) => asset.assetId === assets.crm)).toMatchObject({latestResult: EXERCISE_RESULT.pass, latestPerformedOn: today});
    // A result that is not a pass needs its follow-up; a run in the future is not a result yet.
    expect((await record(overdue.id, {isRecovered: false})).status).toBe(400);
    expect((await record(overdue.id, {performedOn: addDaysIso(today, 1), followUp: 'Retry'})).status).toBe(400);
    expect(await eventsOf([scheduled.id])).toEqual(
      sorted([
        [AUDIT_ACTION.exerciseScheduled, assets.crm, null, scheduled.scheduledOn],
        [AUDIT_ACTION.exerciseRecorded, today, null, EXERCISE_RESULT.pass],
      ]),
    );
  });

  it('T08: an RTO of 4 hours with an observed recovery of 5 hours fails the exercise', async () => {
    const plan = await addPlan({assetIds: [assets.crm]});
    const exercise = await schedule(plan.id, assets.crm, today);
    const call = await record(exercise.id, {recoveryMinutes: 5 * 60, dataLossMinutes: 15, followUp: 'Add a warm standby'});
    expect(call.body.exercise).toMatchObject({targetRtoHours: 4, rtoOutcome: EXERCISE_RESULT.fail, rpoOutcome: EXERCISE_RESULT.pass, result: EXERCISE_RESULT.fail});
    expect((await register()).plans[0].gaps).toContain(CONTINUITY_GAP.testFailed);
  });

  it('T08: a missing RPO result is unknown, not a pass', async () => {
    const plan = await addPlan({assetIds: [assets.crm, assets.payroll]});
    // Data loss not measured, against a recorded RPO.
    const crm = await schedule(plan.id, assets.crm, today);
    expect((await record(crm.id, {recoveryMinutes: 120, dataLossMinutes: null, followUp: 'Measure the data loss next time'})).body.exercise).toMatchObject({
      rtoOutcome: EXERCISE_RESULT.pass,
      rpoOutcome: EXERCISE_RESULT.unknown,
      result: EXERCISE_RESULT.unknown,
    });
    // Data loss measured, but the app has no RPO to judge it against.
    const payroll = await schedule(plan.id, assets.payroll, today);
    expect((await record(payroll.id, {recoveryMinutes: 60, dataLossMinutes: 0, followUp: 'Agree an RPO with the business'})).body.exercise).toMatchObject({rpoOutcome: EXERCISE_RESULT.unknown, result: EXERCISE_RESULT.unknown});
    // Unknown is never a pass, so a person must say what follows from it.
    const again = await schedule(plan.id, assets.crm, today);
    expect((await record(again.id, {recoveryMinutes: 120})).status).toBe(400);
    const {gaps} = (await register()).plans[0];
    expect(gaps).toContain(CONTINUITY_GAP.testUnknown);
    expect(gaps).not.toContain(CONTINUITY_GAP.untested);
  });

  it('T08: terminating a cloud provider prompts returning or destroying the data and the exit tasks', async () => {
    const before = (await register()).exitTasks;
    expect(before).toEqual([]);
    const terminated = await terminate(hosting);
    expect(terminated.status, JSON.stringify(terminated.body)).toBe(200);
    const {exitTasks} = await register();
    expect(exitTasks.map((task: {kind: string; title: string; status: string; arrangementStatus: string; provider: {name: string}}) => [task.kind, task.title, task.status, task.arrangementStatus, task.provider.name])).toEqual([
      [EXIT_TASK_KIND.dataDisposal, EXIT_TASK_PROMPT.dataDisposal, EXIT_TASK_STATUS.open, ARRANGEMENT_STATUS.terminated, 'Northwind Cloud Ltd'],
      [EXIT_TASK_KIND.exitStep, EXIT_TASK_PROMPT.exitPlan, EXIT_TASK_STATUS.open, ARRANGEMENT_STATUS.terminated, 'Northwind Cloud Ltd'],
    ]);
    // Returning or destroying the data is done only with how, and with evidence from the vault.
    const disposal = exitTasks[0];
    expect((await complete(disposal.id, {disposalMethod: DISPOSAL_METHOD.returned})).status).toBe(400);
    expect((await complete(disposal.id, {evidenceId: await addEvidence('Data return receipt')})).status).toBe(400);
    expect((await complete(exitTasks[1].id, {disposalMethod: DISPOSAL_METHOD.returned})).status).toBe(400);
    expect(await eventsOf(exitTasks.map((task: {id: string}) => task.id))).toEqual(
      sorted([
        [AUDIT_ACTION.exitTaskAdded, hosting, null, EXIT_TASK_KIND.dataDisposal],
        [AUDIT_ACTION.exitTaskAdded, hosting, null, EXIT_TASK_KIND.exitStep],
      ]),
    );
    // A non-IT service known to hold none of the entity's data prompts only its exit plan.
    const bureau = (await as('contributor', 'POST', `${base()}/providers`, {legalName: 'Reef Payroll Bureau Ltd'})).body.provider.id;
    const nonIt = (await as('contributor', 'POST', `${base()}/providers/${bureau}/arrangements`, {service: 'Payroll bureau', isNonIt: true, hasCyberExposure: false})).body.arrangement.id;
    expect((await terminate(nonIt)).status).toBe(200);
    const prompted = (await register()).exitTasks.filter((task: {arrangementId: string}) => task.arrangementId === nonIt);
    expect(prompted.map((task: {kind: string}) => task.kind)).toEqual([EXIT_TASK_KIND.exitStep]);
  });

  it('T08: a recorded exercise cannot be changed', async () => {
    const plan = await addPlan({assetIds: [assets.crm]});
    const exercise = await schedule(plan.id, assets.crm, today);
    expect((await record(exercise.id, {recoveryMinutes: 300, dataLossMinutes: 30, followUp: 'Add a warm standby'})).status).toBe(200);
    // Recording it again, with a better story, is a 400 and changes nothing.
    const again = await record(exercise.id, {recoveryMinutes: 60, dataLossMinutes: 0});
    expect(again.status).toBe(400);
    expect(again.body.error).toMatch(/cannot be changed/);
    // Nor does a later change to the app's RTO re-judge it: the objective it was judged against is kept with it.
    expect((await as('contributor', 'PATCH', `${base()}/assets/${assets.crm}`, {rtoHours: 6})).status).toBe(200);
    const [kept] = (await register()).plans[0].exercises;
    expect(kept).toMatchObject({recoveryMinutes: 300, targetRtoHours: 4, result: EXERCISE_RESULT.fail});
    // No route changes or removes an exercise.
    expect(Object.keys(ROUTES).filter((template) => template.includes('/exercises/')).flatMap((template) => ['PATCH', 'PUT', 'DELETE'].filter((method) => ROUTES[template][method]))).toEqual([]);
  });

  it('edge: exactly on the objective passes, and the outcome is judged on both objectives together', () => {
    const on = {isRecovered: true, recoveryMinutes: 240, dataLossMinutes: 60, targetRtoHours: 4, targetRpoHours: 1};
    expect(exerciseOutcome(on)).toEqual({rto: EXERCISE_RESULT.pass, rpo: EXERCISE_RESULT.pass, result: EXERCISE_RESULT.pass});
    expect(exerciseOutcome({...on, recoveryMinutes: 241})).toEqual({rto: EXERCISE_RESULT.fail, rpo: EXERCISE_RESULT.pass, result: EXERCISE_RESULT.fail});
    // A failure outweighs an unknown; not recovered fails the RTO whatever was measured.
    expect(exerciseOutcome({...on, dataLossMinutes: 61, recoveryMinutes: null}).result).toBe(EXERCISE_RESULT.fail);
    expect(exerciseOutcome({...on, isRecovered: false, recoveryMinutes: 10}).rto).toBe(EXERCISE_RESULT.fail);
    expect(exerciseOutcome({...on, targetRtoHours: null}).result).toBe(EXERCISE_RESULT.unknown);
  });

  it('edge: recording a result or completing an exit task needs a person signed in; completing one again, or a second data disposal, is a 400', async () => {
    const plan = await addPlan({assetIds: [assets.crm]});
    const exercise = await schedule(plan.id, assets.crm, today);
    expect((await callApi(keyA, 'POST', `${base()}/exercises/${exercise.id}/result`, {body: {performedOn: today, isRecovered: true, recoveryMinutes: 60, dataLossMinutes: 0}})).status).toBe(403);
    const step = (await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {title: 'Revoke Northwind’s admin accounts'})).body.exitTask;
    expect((await callApi(keyA, 'POST', `${base()}/exit-tasks/${step.id}/complete`, {body: {doneOn: today}})).status).toBe(403);
    // Done on a day still to come is refused; done today, it is done for good.
    expect((await complete(step.id, {doneOn: addDaysIso(today, 1)})).status).toBe(400);
    expect((await complete(step.id, {})).status).toBe(200);
    expect((await complete(step.id, {})).status).toBe(400);
    expect((await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {kind: EXIT_TASK_KIND.dataDisposal})).status).toBe(201);
    expect((await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {kind: EXIT_TASK_KIND.dataDisposal})).status).toBe(400);
    // Termination then adds no second data disposal and no exit step: the arrangement lists both already.
    expect((await terminate(hosting)).status).toBe(200);
    expect((await register()).exitTasks).toHaveLength(2);
    // Strict dates only.
    expect((await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {title: 'Close the account', dueOn: '2027-02-30'})).status).toBe(400);
    expect((await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {title: 'Close the account', dueOn: addDaysIso(today, -1)})).status).toBe(400);
  });

  it('edge: evidence of another entity, archived evidence or an asset whose app was archived cannot be linked; archived evidence then shows as a gap; an archived entity refuses every change', async () => {
    const other = (await as('admin', 'POST', '/api/cima/entities', {legalName: 'Reef Fund Admin Ltd', licenceType: LICENCE_TYPE.mutualFund})).body.entity.id;
    const elsewhere = (await callApi(tokens.admin, 'POST', `/api/cima/entities/${other}/evidence`, {body: {title: 'Reef plan', collectedOn: today, expiresOn: addDaysIso(today, 365), url: 'https://evidence.example.test/reef'}})).body.evidence.id;
    expect((await as('contributor', 'POST', `${base()}/continuity-plans`, {title: 'Plan', planEvidenceId: elsewhere})).status).toBe(400);
    const planDoc = await addEvidence('Business continuity plan 2026');
    const plan = await addPlan({planEvidenceId: planDoc, assetIds: [assets.crm]});
    expect((await as('contributor', 'POST', `${base()}/evidence/${planDoc}/archive`, {})).status).toBe(200);
    expect((await register()).plans[0]).toMatchObject({planEvidence: null, gaps: expect.arrayContaining([CONTINUITY_GAP.planDocument])});
    expect((await as('contributor', 'PATCH', `${base()}/continuity-plans/${plan.id}`, {planEvidenceId: planDoc})).status).toBe(400);
    // An archived app leaves the plan, its counts and what is uncovered.
    const appId = (await as('auditor', 'GET', `${base()}/assets`)).body.assets.find((asset: {id: string}) => asset.id === assets.crm).app.id;
    expect((await as('admin', 'POST', `/api/apps/${appId}/archive`, {})).status).toBe(200);
    expect((await register()).plans[0].assets).toEqual([]);
    expect((await as('contributor', 'PATCH', `${base()}/continuity-plans/${plan.id}`, {assetIds: [assets.crm]})).status).toBe(400);
    expect((await as('admin', 'POST', `${base()}/archive`, {})).status).toBe(200);
    expect((await as('contributor', 'PATCH', `${base()}/continuity-plans/${plan.id}`, {title: 'Renamed'})).status).toBe(400);
    expect((await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {title: 'Close the account'})).status).toBe(400);
    expect(JSON.stringify(await register())).not.toMatch(VERDICTS);
  });

  it('the Continuity tab leads with what no plan covers and the plans with gaps, and offers its steps only to those who may record, never on an archived entity', async () => {
    const plan = await addPlan({assetIds: [assets.crm]});
    await terminate(hosting);
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    const page = async (token: string) => {
      cookieToken = token;
      return CimaContinuityPage({params: Promise.resolve({entityId: entity})});
    };
    const asContributor = await page(tokens.contributor);
    expect(asContributor.props.mayRecord).toBe(true);
    expect(asContributor.props.choices.assets.map((option: {label: string}) => option.label)).toEqual(['Harbour CRM', 'Payroll Portal', 'Staff Intranet']);
    expect(Object.keys(asContributor.props.keys.plans)).toEqual([plan.id]);
    const html = renderToStaticMarkup(asContributor);
    // The answer first: what is uncovered and which plans have gaps, then the open exit tasks.
    expect(html).toContain('1 critical app is in no plan · 1 plan has gaps · 2 open exit tasks');
    expect(html).toContain('Payroll Portal');
    expect(html).toContain('An app has never been tested');
    expect(html).toContain('Add a plan');
    expect(html).not.toMatch(VERDICTS);
    const asAuditor = await page(tokens.auditor);
    expect(asAuditor.props.mayRecord).toBe(false);
    expect(asAuditor.props.choices.evidence).toEqual([]);
    expect(renderToStaticMarkup(asAuditor)).not.toMatch(/Add a plan|Mark done|Add an exit task/);
    expect((await as('admin', 'POST', `${base()}/archive`, {})).status).toBe(200);
    expect((await page(tokens.admin)).props.mayRecord).toBe(false);
  });

  it("[41] removing a person's personal data replaces their name on the exercises they recorded and the exit tasks they completed; a plan owner who left the workspace is a gap, and saving another field still works", async () => {
    const plan = await addPlan({assetIds: [assets.crm], ownerUserId: contributorId});
    const exercise = await schedule(plan.id, assets.crm, today);
    await record(exercise.id, {recoveryMinutes: 60, dataLossMinutes: 0});
    const step = (await as('contributor', 'POST', `${base()}/arrangements/${hosting}/exit-tasks`, {title: 'Revoke access'})).body.exitTask;
    await complete(step.id, {});
    // The owner leaves the workspace: no accountable owner, and the plan still saves its other fields.
    await removeUser(t.db, workspaceA, contributorId, SYSTEM_ACTOR);
    expect((await register()).plans[0]).toMatchObject({owner: null, gaps: expect.arrayContaining([CONTINUITY_GAP.owner])});
    expect((await as('admin', 'PATCH', `${base()}/continuity-plans/${plan.id}`, {scope: 'Client-facing services'})).status).toBe(200);
    // Their personal data is removed: the name copied onto what they recorded goes, the user id stays.
    const person = await createPerson(t.db, workspaceA, {name: 'Casey Contributor', email: 'casey@example.test'});
    await removePersonalData(t.db, workspaceA, person.id, SYSTEM_ACTOR);
    const after = await register();
    expect(after.plans[0].exercises[0].recordedByName).toBe(REMOVED_PERSON_NAME);
    expect(after.exitTasks[0].doneByName).toBe(REMOVED_PERSON_NAME);
    expect(JSON.stringify(after)).not.toContain('Casey Contributor');
    // The events name the exercise, never the person.
    const events = await t.db.select().from(auditEvents).where(eq(auditEvents.subjectKind, AUDIT_SUBJECT.recoveryExercise));
    expect(JSON.stringify(events)).not.toContain('casey@example.test');
  });
});
