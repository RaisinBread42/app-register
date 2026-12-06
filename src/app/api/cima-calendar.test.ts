import {readFileSync} from 'node:fs';
import path from 'node:path';
import {and, eq, isNull} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  ASSESSMENT_STATUS,
  AUDIT_ACTION,
  CALENDAR_CADENCE_CLAUSE,
  CALENDAR_ESCALATION_OFFSET_DAYS,
  CALENDAR_ESCALATION_WINDOW_DAYS,
  CALENDAR_KIND,
  CALENDAR_KINDS,
  CALENDAR_RECIPIENT,
  CALENDAR_RECURRENCE,
  CALENDAR_REMINDER_KIND,
  CALENDAR_SOURCE,
  CALENDAR_STATE,
  CIMA_SOURCE,
  CIMA_TAB,
  DAILY_JOB_PART_FAILED,
  DELIVERY_STATUS,
  ENTITY_ROLE,
  ENV,
  FINDING_SEVERITY,
  LICENCE_TYPE,
  MEMBER_ROLE,
  PACK_KEY,
  SCHEDULE_BOARD_PACK_FIELD,
  cimaEntityRoute,
  type CadenceClause,
  type EntityRole,
} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {todayIn} from '@/lib/contract-dates';
import {monthEndOf} from '@/lib/cima/assessment-cycle';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {
  auditEvents,
  cimaAgreements,
  cimaAgreementVersions,
  cimaArrangements,
  cimaAssessments,
  cimaBoardActions,
  cimaBoardDecisions,
  cimaCalendarReminders,
  cimaCalendarTasks,
  cimaProviders,
  findings,
  legalEntities,
  workspaces,
} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail, type EmailPort, type EmailSink} from '@/lib/email';
import {addDaysIso} from '@/lib/notice-alerts';
import {SYSTEM_ACTOR, userActor} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {getAssessmentRegister, setAssessmentSchedule} from '@/lib/services/cima-assessments';
import {getCalendar, sendDueCalendarReminders} from '@/lib/services/cima-calendar';
import {applyRetention} from '@/lib/services/personal-data';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin, removeUser} from '@/lib/services/users';
import {createWorkspace} from '@/lib/services/workspaces';
import {ATTENTION_REASON, attentionItems, boardPackLine} from '@/lib/ui/cima-assessments';
import {formatDate} from '@/lib/ui/register-view';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/** [102] The CIMA calendar, its reminders and the daily run (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const TIME_ZONE = 'America/Cayman';
const FROM = 'register@example.test';
const APP_URL = 'https://register.example.test';
const LEGAL_NAME = 'Harbour Trust Ltd';
/** Noon in Cayman on `day`: the frozen clock of a daily run. */
const noonOn = (day: string) => new Date(`${day}T12:00:00-05:00`);
const OVERDUE = 'CIMA calendar: a task is overdue';

type Holder = 'owner' | 'contributor' | 'auditor';
const HOLDERS: [Holder, EntityRole, string, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner', 'olive@example.test'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor', 'casey@example.test'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor', 'ada@example.test'],
];

type Item = {kind: string; source: string; sourceId: string; title: string | null; dueOn: string | null; state: string; recurrence: string; clause: CadenceClause | null; taskId: string | null; escalatedAt: string | null};
type Delivery = {id: string; kind: string; offsetDays: number; recipient: string | null; recipientStanding: string; status: string; attempts: number; lastError: string | null; nextAttemptAt: string | null};

/** Every clause of the verified catalogs (docs/research/cima/), as "R2 5.3", with its verification. */
function verifiedClauses(): Set<string> {
  const clauses = new Set<string>();
  for (const file of ['catalog-r1.csv', 'catalog-r2.csv']) {
    const lines = readFileSync(path.join(process.cwd(), 'docs/research/cima', file), 'utf8').split('\n').slice(1);
    for (const line of lines.filter((row) => row.endsWith(',verified'))) {
      const [sourceId, , , , , , clauseRef] = line.split(',');
      clauses.add(`${sourceId === 'R1v2' ? CIMA_SOURCE.rule : sourceId} ${clauseRef}`);
    }
  }
  return clauses;
}

describe('[102] CIMA calendar, scheduling and notifications', () => {
  let workspaceA: string;
  let adminId: string;
  let tokens: Record<Holder | 'admin' | 'otherAdmin', string>;
  let userIds: Record<Holder, string>;
  let harbour: string;
  let today: string;
  let emails: EmailSink;

  const base = (entity = harbour) => `/api/cima/entities/${entity}`;
  const calendar = async (query = '', token = tokens.auditor) => (await callApi(token, 'GET', `${base()}/calendar${query}`)).body.calendar;
  const itemOf = async (source: string) => ((await calendar()).items as Item[]).find((item) => item.source === source);
  const setSchedule = (body: object) => callApi(tokens.owner, 'POST', `${base()}/assessment-schedule`, {body});
  const run = (day: string, email: EmailPort = emails, workspaceId = workspaceA) => sendDueCalendarReminders(t.db, workspaceId, {email, from: FROM, appUrl: APP_URL, now: noonOn(day)});
  const deliveries = async (): Promise<Delivery[]> => (await calendar()).deliveries;
  /** The calendar follows the workspace's sending switch (Settings › Notifications), which a dry run lets be turned on. */
  const setSending = (workspaceId: string, isOn: boolean) => t.db.update(workspaces).set({alertsSendingEnabled: isOn, alertsDryRunAt: new Date()}).where(eq(workspaces.id, workspaceId));
  /** The owner, signed in, as the [101] schedule service takes them: with a clock, so a schedule's history can start in the past. */
  const asOwner = () => ({actor: userActor('Olive Owner', userIds.owner), caller: {userId: userIds.owner, isTenantAdmin: false}});
  const scheduleAt = (input: object, at: Date) => setAssessmentSchedule(t.db, workspaceA, harbour, input, asOwner().actor, asOwner().caller, at);
  /** The board pack items on `day`'s calendar, soonest first. */
  const boardPacksOn = async (day: string) => (await getCalendar(t.db, workspaceA, harbour, {}, noonOn(day))).items.filter((entry) => entry.source === CALENDAR_SOURCE.boardPack);
  /** The due days of the board pack tasks that escalated. */
  const escalatedPackDays = async () => {
    const rows = await t.db
      .selectDistinct({dueOn: cimaCalendarTasks.dueOn})
      .from(cimaCalendarReminders)
      .innerJoin(cimaCalendarTasks, eq(cimaCalendarTasks.id, cimaCalendarReminders.taskId))
      .where(and(eq(cimaCalendarTasks.entityId, harbour), eq(cimaCalendarTasks.sourceKind, CALENDAR_SOURCE.boardPack), eq(cimaCalendarReminders.kind, CALENDAR_REMINDER_KIND.escalation)));
    return rows.map((row) => row.dueOn).sort();
  };
  /** An open finding of the entity with a remediation date (stored directly: findings have their own tests). */
  const finding = async (dueOn: string, title = 'Stale accounts in the client portal', entityId = harbour, workspaceId = workspaceA) => {
    const id = newId();
    await t.db.insert(findings).values({id, workspaceId, entityId, title, severity: FINDING_SEVERITY.high, source: 'Internal audit', dueOn});
    return id;
  };

  beforeEach(async () => {
    t = await createTestDb();
    today = todayIn(TIME_ZONE, new Date());
    emails = createSinkEmail();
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
    harbour = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: LEGAL_NAME, licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: userIds.owner}})).body.entity.id;
    for (const [holder, role] of HOLDERS.slice(1)) {
      expect((await callApi(tokens.admin, 'POST', `${base()}/roles`, {body: {userId: userIds[holder], role}})).status).toBe(201);
    }
    await setSending(workspaceA, true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('AC1: one calendar covers assessments, vendor reviews, contract notices, testing, board reporting and remediation, recurring or event-driven, in the entity\'s time zone, and filters by kind and state', async () => {
    expect((await setSchedule({firstDueOn: addDaysIso(today, 200)})).status).toBe(200);
    const providerId = newId();
    const arrangementId = newId();
    const agreementId = newId();
    await t.db.insert(cimaProviders).values({id: providerId, workspaceId: workspaceA, entityId: harbour, legalName: 'Northwind Hosting Ltd'});
    await t.db.insert(cimaArrangements).values({id: arrangementId, workspaceId: workspaceA, entityId: harbour, providerId, service: 'Client portal hosting', nextReviewOn: addDaysIso(today, 45)});
    await t.db.insert(cimaAgreements).values({id: agreementId, workspaceId: workspaceA, entityId: harbour, providerId, title: 'Northwind hosting agreement'});
    await t.db.insert(cimaAgreementVersions).values({id: newId(), workspaceId: workspaceA, entityId: harbour, agreementId, endsOn: addDaysIso(today, 150), noticePeriodDays: 60, createdBy: 'Olive Owner'});
    expect((await callApi(tokens.contributor, 'POST', `${base()}/security/tasks`)).status).toBe(201);
    await finding(addDaysIso(today, -3));
    const decisionId = newId();
    await t.db.insert(cimaBoardDecisions).values({id: decisionId, workspaceId: workspaceA, entityId: harbour, decidedOn: addDaysIso(today, -40), title: 'Fund a second backup site', recordedByName: 'Olive Owner'});
    await t.db.insert(cimaBoardActions).values({id: newId(), workspaceId: workspaceA, entityId: harbour, decisionId, title: 'Price two backup sites', dueOn: addDaysIso(today, 10)});

    const all = await calendar();
    expect(all.timeZone).toBe(TIME_ZONE);
    expect(all.today).toBe(today);
    const items = all.items as Item[];
    expect([...new Set(items.map((item) => item.kind))].sort()).toEqual([...CALENDAR_KINDS].sort());
    const bySource = (source: string) => items.filter((item) => item.source === source);
    expect(bySource(CALENDAR_SOURCE.assessmentSchedule)).toEqual([expect.objectContaining({kind: CALENDAR_KIND.assessment, dueOn: addDaysIso(today, 200), recurrence: CALENDAR_RECURRENCE.annual})]);
    expect(bySource(CALENDAR_SOURCE.boardPack)).toEqual([expect.objectContaining({kind: CALENDAR_KIND.boardReporting, recurrence: CALENDAR_RECURRENCE.monthly})]);
    expect(bySource(CALENDAR_SOURCE.arrangement)).toEqual([expect.objectContaining({title: 'Northwind Hosting Ltd: Client portal hosting', dueOn: addDaysIso(today, 45), recurrence: CALENDAR_RECURRENCE.event})]);
    // The notice deadline is read from the agreement's current version (ends in 150 days, 60 days' notice), never stored.
    expect(bySource(CALENDAR_SOURCE.agreement)).toEqual([expect.objectContaining({kind: CALENDAR_KIND.contractNotice, dueOn: addDaysIso(today, 90), state: CALENDAR_STATE.upcoming})]);
    // Security tasks never evidenced have no date: a gap, never a pass.
    expect(bySource(CALENDAR_SOURCE.securityTask).every((item) => item.kind === CALENDAR_KIND.testing && item.dueOn === null && item.state === CALENDAR_STATE.noDate && item.recurrence === CALENDAR_RECURRENCE.months)).toBe(true);
    expect(bySource(CALENDAR_SOURCE.finding)).toEqual([expect.objectContaining({kind: CALENDAR_KIND.remediation, state: CALENDAR_STATE.overdue})]);
    expect(bySource(CALENDAR_SOURCE.boardAction)).toEqual([expect.objectContaining({kind: CALENDAR_KIND.remediation, state: CALENDAR_STATE.dueSoon})]);
    // Soonest first, gaps last.
    expect(items[0].source).toBe(CALENDAR_SOURCE.finding);
    expect(items.at(-1)!.dueOn).toBeNull();

    // A daily run makes one task per dated item, each with the entity's explicit time zone.
    await run(today);
    const tasks = await t.db.select().from(cimaCalendarTasks).where(eq(cimaCalendarTasks.entityId, harbour));
    expect(tasks).toHaveLength(items.filter((item) => item.dueOn !== null).length);
    expect(tasks.every((task) => task.timeZone === TIME_ZONE)).toBe(true);

    const remediation = (await calendar(`?kind=${CALENDAR_KIND.remediation}`)).items as Item[];
    expect(remediation.map((item) => item.source).sort()).toEqual([CALENDAR_SOURCE.boardAction, CALENDAR_SOURCE.finding]);
    const overdue = (await calendar(`?state=${CALENDAR_STATE.overdue}`)).items as Item[];
    expect(overdue.map((item) => item.source)).toEqual([CALENDAR_SOURCE.finding]);
    expect((await callApi(tokens.auditor, 'GET', `${base()}/calendar?kind=filing`)).status).toBe(400);
  });

  it('T11: the 90, 60 and 30 day reminders are each sent once, despite retries and runs at the same time', async () => {
    const dueOn = addDaysIso(today, 120);
    expect((await setSchedule({firstDueOn: dueOn, hasMonthlyBoardPack: false})).status).toBe(200);
    for (const offset of [90, 60, 30]) {
      const day = addDaysIso(dueOn, -offset);
      await run(day);
      await Promise.all([run(day), run(day)]);
      await run(addDaysIso(day, 1));
    }
    expect(emails.messages.map((message) => [message.to, message.subject])).toEqual([
      [['olive@example.test'], 'CIMA calendar: a task is due in 90 days'],
      [['olive@example.test'], 'CIMA calendar: a task is due in 60 days'],
      [['olive@example.test'], 'CIMA calendar: a task is due in 30 days'],
    ]);
    expect((await deliveries()).map((delivery) => [delivery.offsetDays, delivery.status, delivery.recipient])).toEqual([
      [30, DELIVERY_STATUS.sent, 'Olive Owner'],
      [60, DELIVERY_STATUS.sent, 'Olive Owner'],
      [90, DELIVERY_STATUS.sent, 'Olive Owner'],
    ]);
  });

  it('T11: an overdue task escalates once, to its compliance owners and the workspace\'s admins', async () => {
    await finding(addDaysIso(today, -1));
    await run(today);
    await run(today);
    await run(addDaysIso(today, 1));
    expect(emails.messages.map((message) => message.to[0]).sort()).toEqual(['morgan@example.test', 'olive@example.test']);
    expect(emails.messages.every((message) => message.subject === OVERDUE)).toBe(true);
    const item = await itemOf(CALENDAR_SOURCE.finding);
    expect(item).toMatchObject({state: CALENDAR_STATE.overdue, escalatedAt: expect.any(String)});
    expect((await deliveries()).map((delivery) => [delivery.kind, delivery.offsetDays, delivery.status])).toEqual([
      [CALENDAR_REMINDER_KIND.escalation, CALENDAR_ESCALATION_OFFSET_DAYS, DELIVERY_STATUS.sent],
      [CALENDAR_REMINDER_KIND.escalation, CALENDAR_ESCALATION_OFFSET_DAYS, DELIVERY_STATUS.sent],
    ]);
  });

  it('T11: an annual assessment first due on 29 February falls on 28 February in a common year (the last valid day)', async () => {
    expect((await setSchedule({firstDueOn: '2028-02-29'})).status).toBe(200);
    expect(await itemOf(CALENDAR_SOURCE.assessmentSchedule)).toMatchObject({dueOn: '2028-02-29', recurrence: CALENDAR_RECURRENCE.annual});
    // The 2028 cycle is approved (stored directly: approval has its own tests in cima-assessments.test.ts).
    const pack = (await callApi(tokens.owner, 'POST', `${base()}/packs`, {body: {packKey: PACK_KEY.cimaCyber2023}})).body.pack;
    await t.db
      .insert(cimaAssessments)
      .values({id: newId(), workspaceId: workspaceA, entityId: harbour, packId: pack.id, dueOn: '2028-02-29', status: ASSESSMENT_STATUS.approved, startedByName: 'Casey Contributor', approvedByName: 'Morgan Admin', approvedAt: new Date()});
    expect(await itemOf(CALENDAR_SOURCE.assessmentSchedule)).toMatchObject({dueOn: '2029-02-28'});
  });

  it('T11: monthly board reporting can be switched off without removing the annual assessment', async () => {
    const dueOn = addDaysIso(today, 200);
    expect((await setSchedule({firstDueOn: dueOn})).status).toBe(200);
    await run(today);
    expect((await calendar()).items.map((item: Item) => item.kind).sort()).toEqual([CALENDAR_KIND.assessment, CALENDAR_KIND.boardReporting]);

    expect((await setSchedule({hasMonthlyBoardPack: false})).status).toBe(200);
    await run(today);
    const items = (await calendar()).items as Item[];
    expect(items).toEqual([expect.objectContaining({kind: CALENDAR_KIND.assessment, dueOn})]);
    const tasks = await t.db.select({kind: cimaCalendarTasks.kind, closedAt: cimaCalendarTasks.closedAt}).from(cimaCalendarTasks).where(eq(cimaCalendarTasks.entityId, harbour));
    expect(tasks.map((task) => [task.kind, task.closedAt === null]).sort()).toEqual([
      [CALENDAR_KIND.assessment, true],
      [CALENDAR_KIND.boardReporting, false],
    ]);
  });

  it('T11: a failed delivery is visible with the error\'s name and tried again once its wait is over', async () => {
    const dueOn = addDaysIso(today, 30);
    await finding(dueOn);
    const failing: EmailPort = {
      send: async () => {
        throw new TypeError('connect ECONNREFUSED olive@example.test');
      },
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run(today, failing)).toMatchObject({queued: 1, failed: 1, sent: 0});
    const [failed] = await deliveries();
    expect(failed).toMatchObject({status: DELIVERY_STATUS.failed, attempts: 1, lastError: 'TypeError', nextAttemptAt: expect.any(String)});
    expect(JSON.stringify(logged.mock.calls)).not.toContain('olive@example.test');
    expect(logged).toHaveBeenCalledWith('cima calendar reminder failed', expect.objectContaining({deliveryId: failed.id}));

    // Within the hour's wait nothing is tried; after it, the reminder goes.
    await sendDueCalendarReminders(t.db, workspaceA, {email: emails, from: FROM, now: new Date(noonOn(today).getTime() + 30 * 60_000)});
    expect(emails.messages).toHaveLength(0);
    await sendDueCalendarReminders(t.db, workspaceA, {email: emails, from: FROM, now: new Date(noonOn(today).getTime() + 61 * 60_000)});
    expect(emails.messages).toHaveLength(1);
    expect((await deliveries())[0]).toMatchObject({status: DELIVERY_STATUS.sent, attempts: 2, lastError: null});
  });

  it('AC3: every cadence cites a clause of the verified catalogs, or is labelled policy; the annual self-assessment cites R2 5.3', async () => {
    const verified = verifiedClauses();
    const cited = (clause: CadenceClause) => `${clause.sourceId} ${clause.clauseRef.replace(/\(.*\)$/, '')}`;
    for (const clause of Object.values(CALENDAR_CADENCE_CLAUSE).filter((entry) => entry !== null)) {
      expect(verified, cited(clause)).toContain(cited(clause));
    }
    expect((await setSchedule({firstDueOn: addDaysIso(today, 200)})).status).toBe(200);
    expect((await callApi(tokens.contributor, 'POST', `${base()}/security/tasks`)).status).toBe(201);
    const items = (await calendar()).items as Item[];
    expect(items.find((item) => item.source === CALENDAR_SOURCE.assessmentSchedule)!.clause).toEqual({sourceId: CIMA_SOURCE.guidance, clauseRef: '5.3'});
    expect(items.find((item) => item.source === CALENDAR_SOURCE.boardPack)!.clause).toBeNull();
    const clauses = items.flatMap((item) => (item.clause ? [item.clause] : []));
    expect(clauses.length).toBeGreaterThan(1);
    for (const clause of clauses) {
      expect(verified, cited(clause)).toContain(cited(clause));
    }
  });

  it('AC4: one reminder per task, recipient and offset; each delivery is logged; the email carries only a link, never the record, the entity or evidence', async () => {
    const title = 'Rotate the Harbour Trust backup keys';
    await finding(addDaysIso(today, 30), title);
    const sent = vi.spyOn(console, 'info').mockImplementation(() => {});
    await run(today);
    const [delivery] = await deliveries();
    expect(sent).toHaveBeenCalledWith('cima calendar reminder sent', expect.objectContaining({deliveryId: delivery.id}));
    const [message] = emails.messages;
    expect(message.text).toContain(`Open the calendar: ${APP_URL}${cimaEntityRoute(harbour, CIMA_TAB.calendar)}`);
    for (const secret of [title, LEGAL_NAME, 'Internal audit', 'Olive Owner']) {
      expect(`${message.subject}\n${message.text}`).not.toContain(secret);
    }
    // The database itself refuses a second reminder for the same task, recipient and offset.
    const [row] = await t.db.select().from(cimaCalendarReminders).where(eq(cimaCalendarReminders.id, delivery.id));
    await expect(t.db.insert(cimaCalendarReminders).values({...row, id: newId(), status: DELIVERY_STATUS.pending})).rejects.toThrow();
  });

  it('AC5: the daily job runs the calendar of every workspace with its one operator key', async () => {
    const jobKey = (await createApiKey(t.db, workspaceA, 'Jobs')).key;
    vi.stubEnv(ENV.apiKey, jobKey);
    vi.stubEnv(ENV.emailFrom, FROM);
    const client = (await createWorkspace(t.db, adminId, 'Cedar Client', null)).id;
    const cedarOwner = await addUser(t.db, client, {name: 'Cora Owner', email: 'cora@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const cedarToken = (await signIn(t.db, {email: 'cora@example.test', password: PASSWORD})).token;
    const cedar = (await callApi(cedarToken, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: cedarOwner}})).body.entity.id;
    expect(cedar).toEqual(expect.any(String));
    await setSending(client, true);
    await finding(addDaysIso(today, -2));
    await finding(addDaysIso(today, -2), 'Cedar stale accounts', cedar, client);

    const job = await callApi(jobKey, 'POST', '/api/notice-alerts/send');
    expect(job.status).toBe(200);
    expect(job.body).toMatchObject({scope: 'all', workspaceCount: 3});
    const sentIn = async (workspaceId: string) =>
      (await t.db.select().from(cimaCalendarReminders).where(and(eq(cimaCalendarReminders.workspaceId, workspaceId), eq(cimaCalendarReminders.status, DELIVERY_STATUS.sent)))).length;
    expect(await sentIn(workspaceA)).toBeGreaterThan(0);
    expect(await sentIn(client)).toBeGreaterThan(0);
  });

  it('S06: runs at the same time and a retry make no duplicate task and lose no update', async () => {
    expect((await setSchedule({firstDueOn: addDaysIso(today, 25)})).status).toBe(200);
    await finding(addDaysIso(today, 20));
    const [first] = await Promise.all([run(today), run(today), run(today), callApi(tokens.owner, 'PATCH', `${base()}/calendar/reminders`, {body: {offsetDays: [60, 30, 7]}})]);
    expect(first.entities).toBe(1);
    const tasks = await t.db.select().from(cimaCalendarTasks).where(eq(cimaCalendarTasks.entityId, harbour));
    expect(new Set(tasks.map((task) => `${task.sourceKind}:${task.dueOn}`)).size).toBe(tasks.length);
    const rows = await t.db.select().from(cimaCalendarReminders).where(eq(cimaCalendarReminders.entityId, harbour));
    expect(new Set(rows.map((row) => `${row.taskId}:${row.recipientUserId}:${row.offsetDays}`)).size).toBe(rows.length);
    // One email per reminder sent: none went out twice.
    expect(emails.messages).toHaveLength(rows.filter((row) => row.status === DELIVERY_STATUS.sent).length);
    expect(emails.messages.length).toBeGreaterThan(0);
    expect((await calendar()).reminders).toEqual({offsetDays: [60, 30, 7], isDefault: false});
  });

  it('S01/S02: another workspace sees none of it; only the compliance owner or a tenant admin sets the offsets or retries; the history keeps the change', async () => {
    expect((await callApi(tokens.otherAdmin, 'GET', `${base()}/calendar`)).status).toBe(404);
    expect((await callApi(tokens.otherAdmin, 'PATCH', `${base()}/calendar/reminders`, {body: {offsetDays: [10]}})).status).toBe(404);
    for (const token of [tokens.auditor, tokens.contributor]) {
      expect((await callApi(token, 'PATCH', `${base()}/calendar/reminders`, {body: {offsetDays: [10]}})).status).toBe(403);
    }
    expect((await callApi(tokens.owner, 'PATCH', `${base()}/calendar/reminders`, {body: {offsetDays: [45, 14]}})).body.reminders).toEqual({offsetDays: [45, 14], isDefault: false});
    const [event] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.calendarRemindersChanged));
    expect(event).toMatchObject({fromValue: '90, 60, 30', toValue: '45, 14', actor: 'Olive Owner'});

    await finding(addDaysIso(today, 14));
    await run(today, {send: async () => Promise.reject(new Error('down'))});
    const [failed] = await deliveries();
    expect((await callApi(tokens.contributor, 'POST', `${base()}/calendar/deliveries/${failed.id}/retry`)).status).toBe(403);
    expect((await callApi(tokens.otherAdmin, 'POST', `${base()}/calendar/deliveries/${failed.id}/retry`)).status).toBe(404);
    const retried = await callApi(tokens.owner, 'POST', `${base()}/calendar/deliveries/${failed.id}/retry`);
    expect(retried.body.delivery).toMatchObject({id: failed.id, status: DELIVERY_STATUS.pending, attempts: 0});
  });

  it('a missed run sends only the latest reminder due and records the earlier ones as skipped', async () => {
    await finding(addDaysIso(today, 25));
    await run(today);
    expect(emails.messages.map((message) => message.subject)).toEqual(['CIMA calendar: a task is due in 25 days']);
    expect((await deliveries()).map((delivery) => [delivery.offsetDays, delivery.status]).sort()).toEqual([
      [30, DELIVERY_STATUS.sent],
      [60, DELIVERY_STATUS.skipped],
      [90, DELIVERY_STATUS.skipped],
    ]);
  });

  it('a reminder whose task moved before it went out is skipped, not sent', async () => {
    const findingId = await finding(addDaysIso(today, 30));
    await run(today, {send: async () => Promise.reject(new Error('down'))});
    // The remediation date moves out by a year: the old date's task closes, and its failed reminder is never sent.
    await t.db.update(findings).set({dueOn: addDaysIso(today, 395)}).where(eq(findings.id, findingId));
    await sendDueCalendarReminders(t.db, workspaceA, {email: emails, from: FROM, now: new Date(noonOn(today).getTime() + 61 * 60_000)});
    expect(emails.messages).toHaveLength(0);
    expect((await deliveries())[0]).toMatchObject({status: DELIVERY_STATUS.skipped, lastError: 'Not sent: the task was done, moved or switched off'});
  });

  it('retrying a reminder that was sent is a 400, and offsets outside 1 to 365 days are refused', async () => {
    await finding(addDaysIso(today, 30));
    await run(today);
    const [sent] = await deliveries();
    expect((await callApi(tokens.owner, 'POST', `${base()}/calendar/deliveries/${sent.id}/retry`)).status).toBe(400);
    for (const offsetDays of [[0], [366], [], [30.5], ['30']]) {
      expect((await callApi(tokens.owner, 'PATCH', `${base()}/calendar/reminders`, {body: {offsetDays}})).status, JSON.stringify(offsetDays)).toBe(400);
    }
  });

  it('an archived entity sends nothing and its calendar can no longer be changed', async () => {
    await finding(addDaysIso(today, -1));
    expect((await callApi(tokens.admin, 'POST', `${base()}/archive`)).status).toBe(200);
    expect(await run(today)).toMatchObject({entities: 0, queued: 0, sent: 0});
    expect(emails.messages).toHaveLength(0);
    expect((await callApi(tokens.owner, 'PATCH', `${base()}/calendar/reminders`, {body: {offsetDays: [10]}})).status).toBe(400);
  });

  it('T11: a month\'s board pack stays due on its month end until a board decision covers that month: the day after, it is overdue and escalates', async () => {
    expect((await setSchedule({firstDueOn: addDaysIso(today, 200)})).status).toBe(200);
    const monthEnd = monthEndOf(today);
    await run(today);
    await run(monthEnd);
    const [pack] = await t.db.select().from(cimaCalendarTasks).where(and(eq(cimaCalendarTasks.entityId, harbour), eq(cimaCalendarTasks.sourceKind, CALENDAR_SOURCE.boardPack), eq(cimaCalendarTasks.dueOn, monthEnd)));
    expect(pack).toBeDefined();
    // No board decision was recorded this month: the day after its due day the pack is still owed, so it is overdue.
    await run(addDaysIso(monthEnd, 1));
    const [after] = await t.db.select().from(cimaCalendarTasks).where(eq(cimaCalendarTasks.id, pack.id));
    const escalations = await t.db.select().from(cimaCalendarReminders).where(and(eq(cimaCalendarReminders.taskId, pack.id), eq(cimaCalendarReminders.kind, CALENDAR_REMINDER_KIND.escalation)));
    expect({closedAt: after.closedAt, escalated: after.escalatedAt !== null, escalations: escalations.length}).toEqual({closedAt: null, escalated: true, escalations: 2});

    // A board decision recorded in that month covers it: the pack moves on to the next month's end.
    await t.db.insert(cimaBoardDecisions).values({id: newId(), workspaceId: workspaceA, entityId: harbour, decidedOn: monthEnd, title: 'Approve the board pack', recordedByName: 'Olive Owner'});
    await run(addDaysIso(monthEnd, 2));
    expect(await itemOf(CALENDAR_SOURCE.boardPack)).toMatchObject({dueOn: monthEndOf(addDaysIso(monthEnd, 1))});
  });

  it('T11: months while the board pack was switched off are not owed', async () => {
    // On from 5 January, off from 10 February, on again from 15 April; the board records nothing.
    await scheduleAt({firstDueOn: '2027-12-15'}, noonOn('2027-01-05'));
    await scheduleAt({hasMonthlyBoardPack: false}, noonOn('2027-02-10'));
    // While it is off, January (on at its end) stays listed, overdue; February, off at its end, is not owed.
    expect((await boardPacksOn('2027-03-10')).map((entry) => [entry.dueOn, entry.state])).toEqual([['2027-01-31', CALENDAR_STATE.overdue]]);
    await scheduleAt({hasMonthlyBoardPack: true}, noonOn('2027-04-15'));
    // The schedule's history records each switch with its new value and when: the calendar reads it from there.
    const switches = await t.db.select({toValue: auditEvents.toValue}).from(auditEvents).where(and(eq(auditEvents.subjectId, harbour), eq(auditEvents.note, SCHEDULE_BOARD_PACK_FIELD))).orderBy(auditEvents.seq);
    expect(switches.map((event) => event.toValue)).toEqual([true, false, true].map(String));
    // January is still owed; February and March (off at their ends) are not; April is owed and May is next.
    expect((await boardPacksOn('2027-05-10')).map((entry) => [entry.dueOn, entry.state])).toEqual([
      ['2027-01-31', CALENDAR_STATE.overdue],
      ['2027-04-30', CALENDAR_STATE.overdue],
      ['2027-05-31', CALENDAR_STATE.dueSoon],
    ]);
  });

  it('T11: a month is owed only if the pack was on at its month end', async () => {
    // Approved with the default on, then switched off the same month: January owes nothing.
    await scheduleAt({firstDueOn: '2027-12-15'}, noonOn('2027-01-05'));
    await scheduleAt({hasMonthlyBoardPack: false}, noonOn('2027-01-20'));
    expect(await boardPacksOn('2027-02-10')).toEqual([]);
    // On from 15 February; off and on again within March; switched off half an hour before April ends in Cayman (already
    // May in UTC). The board records nothing.
    await scheduleAt({hasMonthlyBoardPack: true}, noonOn('2027-02-15'));
    await scheduleAt({hasMonthlyBoardPack: false}, noonOn('2027-03-05'));
    await scheduleAt({hasMonthlyBoardPack: true}, noonOn('2027-03-20'));
    await scheduleAt({hasMonthlyBoardPack: false}, new Date('2027-04-30T23:30:00-05:00'));
    // February and March were on at their month ends: owed. April, off at its end in the entity's time zone, is not.
    expect((await boardPacksOn('2027-05-10')).map((entry) => [entry.dueOn, entry.state])).toEqual([
      ['2027-02-28', CALENDAR_STATE.overdue],
      ['2027-03-31', CALENDAR_STATE.overdue],
    ]);
  });

  it('T11: switching the board pack off and on again never clears a month it was on in', async () => {
    await scheduleAt({firstDueOn: '2027-12-15'}, noonOn('2027-01-05'));
    await run('2027-02-01');
    expect((await boardPacksOn('2027-03-10'))[0]).toMatchObject({dueOn: '2027-01-31', state: CALENDAR_STATE.overdue});
    // No board decision covers January. The owner switches the pack off and straight back on.
    await scheduleAt({hasMonthlyBoardPack: false}, noonOn('2027-03-10'));
    await scheduleAt({hasMonthlyBoardPack: true}, new Date(noonOn('2027-03-10').getTime() + 60_000));
    expect((await boardPacksOn('2027-03-10'))[0]).toMatchObject({dueOn: '2027-01-31', state: CALENDAR_STATE.overdue});
  });

  it('T11: switching the pack off keeps owed months overdue', async () => {
    // On from 5 January; the board records nothing; the owner switches the pack off on 3 April.
    await scheduleAt({firstDueOn: '2027-12-15'}, noonOn('2027-01-05'));
    await scheduleAt({hasMonthlyBoardPack: false}, noonOn('2027-04-03'));
    // The calendar keeps every owed month, overdue; only April, not yet due, goes.
    const owed = ['2027-01-31', '2027-02-28', '2027-03-31'];
    expect((await boardPacksOn('2027-04-05')).map((entry) => [entry.dueOn, entry.state])).toEqual(owed.map((dueOn) => [dueOn, CALENDAR_STATE.overdue]));
    // The Assessment tab reads Off, then the overdue line, from the same rule (as the API sends it).
    const register = JSON.parse(JSON.stringify(await getAssessmentRegister(t.db, workspaceA, harbour, noonOn('2027-04-05'))));
    expect(register).toMatchObject({schedule: {hasMonthlyBoardPack: false}, monthlyBoardPackDueOn: '2027-01-31', monthlyBoardPacksOverdue: 3});
    const line = `Off. Overdue: 3 monthly packs have no board decision recorded in their month, the earliest due ${formatDate('2027-01-31')}`;
    expect(boardPackLine(register)).toEqual({label: line, isOverdue: true});
    // The entity's Overview lists it as needing attention.
    const {readiness} = (await callApi(tokens.auditor, 'GET', `${base()}/controls`)).body;
    expect(attentionItems(harbour, register, readiness, false)).toEqual([expect.objectContaining({reason: ATTENTION_REASON.boardPackOverdue, title: 'Monthly board pack overdue', detail: line})]);
    // Escalation keeps its 7-day window: only March escalates, so switching off floods nobody.
    await run('2027-04-05');
    expect(await escalatedPackDays()).toEqual(['2027-03-31']);
  });

  it('T11: each missed month\'s board pack is its own task: a second missed month is overdue and escalates too', async () => {
    // Pack on from 5 January; the board records nothing in January or February; the job runs every day.
    await scheduleAt({firstDueOn: '2027-12-15'}, noonOn('2027-01-05'));
    for (let day = '2027-01-05'; day <= '2027-03-10'; day = addDaysIso(day, 1)) {
      await run(day);
    }
    // January is then covered late (a decision dated in January, recorded on 10 March); February is still unreported.
    await t.db.insert(cimaBoardDecisions).values({id: newId(), workspaceId: workspaceA, entityId: harbour, decidedOn: '2027-01-20', title: 'Approve the January pack', recordedByName: 'Olive Owner'});
    for (let day = '2027-03-10'; day <= '2027-03-20'; day = addDaysIso(day, 1)) {
      await run(day);
    }
    expect((await boardPacksOn('2027-03-20'))[0]).toMatchObject({dueOn: '2027-02-28', state: CALENDAR_STATE.overdue});
    // Each missed month escalated once, the day after its month end.
    expect(await escalatedPackDays()).toEqual(['2027-01-31', '2027-02-28']);
  }, 60_000);

  it('the Assessment tab and the calendar show the same board pack due date', async () => {
    const approvedAt = new Date(Date.now() - 120 * 86_400_000);
    await scheduleAt({firstDueOn: addDaysIso(today, 200)}, approvedAt);
    const both = async () => {
      const register = (await callApi(tokens.auditor, 'GET', `${base()}/assessments`)).body.register;
      const packs = ((await calendar()).items as Item[]).filter((entry) => entry.source === CALENDAR_SOURCE.boardPack);
      return {
        assessmentTab: [register.monthlyBoardPackDueOn, register.monthlyBoardPacksOverdue],
        calendar: [packs[0]?.dueOn, packs.filter((entry) => entry.state === CALENDAR_STATE.overdue).length],
      };
    };
    // The month the schedule was approved has no board decision: both show its pack, overdue.
    const missed = monthEndOf(todayIn(TIME_ZONE, approvedAt));
    expect(missed < today).toBe(true);
    const overdue = ((await calendar()).items as Item[]).filter((entry) => entry.source === CALENDAR_SOURCE.boardPack && entry.state === CALENDAR_STATE.overdue).length;
    expect(overdue).toBeGreaterThan(1);
    expect(await both()).toEqual({assessmentTab: [missed, overdue], calendar: [missed, overdue]});
    // A board decision recorded in that month covers it: both move on to the next month.
    await t.db.insert(cimaBoardDecisions).values({id: newId(), workspaceId: workspaceA, entityId: harbour, decidedOn: missed, title: 'Approve the board pack', recordedByName: 'Olive Owner'});
    const next = monthEndOf(addDaysIso(missed, 1));
    expect(await both()).toEqual({assessmentTab: [next, overdue - 1], calendar: [next, overdue - 1]});
  });

  it('T11: a task escalates once: an admin added after it escalated is not sent a second escalation', async () => {
    await finding(addDaysIso(today, -1));
    await run(today);
    expect(emails.messages.map((message) => message.to[0]).sort()).toEqual(['morgan@example.test', 'olive@example.test']);
    await addUser(t.db, workspaceA, {name: 'Nia Newadmin', email: 'nia@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    await run(addDaysIso(today, 1));
    await run(addDaysIso(today, 30));
    expect(emails.messages.map((message) => message.to[0]).sort()).toEqual(['morgan@example.test', 'olive@example.test']);
  });

  it(`T11: only a task at most ${CALENDAR_ESCALATION_WINDOW_DAYS} days past its due day escalates; one overdue longer (the first run after deploy) shows as overdue and is not emailed`, async () => {
    await finding(addDaysIso(today, -400), 'Stale accounts found last year');
    await finding(addDaysIso(today, -(CALENDAR_ESCALATION_WINDOW_DAYS + 1)), 'Stale accounts found last week');
    expect(await run(today)).toMatchObject({escalated: 0, queued: 0, sent: 0});
    expect(emails.messages).toHaveLength(0);
    const items = (await calendar()).items as Item[];
    expect(items.filter((item) => item.source === CALENDAR_SOURCE.finding).map((item) => [item.state, item.escalatedAt])).toEqual([
      [CALENDAR_STATE.overdue, null],
      [CALENDAR_STATE.overdue, null],
    ]);
    await finding(addDaysIso(today, -CALENDAR_ESCALATION_WINDOW_DAYS), 'Stale accounts found this week');
    expect(await run(today)).toMatchObject({escalated: 1, sent: 2});
  });

  it('S01: a recipient is named only while they hold a role on the entity: a removed member shows as a former member, an admin without a role as a workspace admin', async () => {
    await finding(addDaysIso(today, -1));
    await run(today);
    const standing = async () => (await deliveries()).map((delivery) => [delivery.recipient, delivery.recipientStanding]).sort();
    expect(await standing()).toEqual([
      [null, CALENDAR_RECIPIENT.workspaceAdmin],
      ['Olive Owner', CALENDAR_RECIPIENT.named],
    ]);
    await removeUser(t.db, workspaceA, userIds.owner, SYSTEM_ACTOR);
    expect(await standing()).toEqual([
      [null, CALENDAR_RECIPIENT.formerMember],
      [null, CALENDAR_RECIPIENT.workspaceAdmin],
    ]);
    expect(JSON.stringify((await calendar()).deliveries)).not.toMatch(/Olive|Morgan/);
  });

  it('T11: a date moved and put back still gets its reminder: the task reopens with its reminders back in the queue', async () => {
    const id = await finding(addDaysIso(today, 30));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await run(today, {send: async () => Promise.reject(new Error('down'))});
    // A mistaken edit moves the date out, the daily run sees it, then the date is put back.
    await t.db.update(findings).set({dueOn: addDaysIso(today, 300)}).where(eq(findings.id, id));
    await sendDueCalendarReminders(t.db, workspaceA, {email: emails, from: FROM, now: new Date(noonOn(today).getTime() + 61 * 60_000)});
    await t.db.update(findings).set({dueOn: addDaysIso(today, 30)}).where(eq(findings.id, id));
    await run(addDaysIso(today, 1));
    await run(addDaysIso(today, 2));
    expect(emails.messages.map((message) => message.subject)).toEqual(['CIMA calendar: a task is due in 29 days']);
    const rows = await t.db
      .select({offsetDays: cimaCalendarReminders.offsetDays, status: cimaCalendarReminders.status})
      .from(cimaCalendarReminders)
      .innerJoin(cimaCalendarTasks, eq(cimaCalendarTasks.id, cimaCalendarReminders.taskId))
      .where(eq(cimaCalendarTasks.dueOn, addDaysIso(today, 30)));
    expect(rows.filter((row) => row.status === DELIVERY_STATUS.sent).map((row) => row.offsetDays)).toEqual([30]);
  });

  it('T11: a recovery exercise of an archived app makes no task and sends nothing', async () => {
    const api = (method: string, url: string, body?: unknown) => callApi(tokens.admin, method, url, {body});
    const person = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    const app = (await api('POST', '/api/apps', {name: 'Contoso CRM', kind: APP_KIND.saas, ownerId: person.id})).body.app;
    const asset = (await api('POST', `${base()}/assets`, {appId: app.id, businessFunction: 'Client onboarding'})).body.asset;
    const plan = (await api('POST', `${base()}/continuity-plans`, {title: 'Harbour continuity plan', assetIds: [asset.id]})).body.plan;
    const exercise = (await api('POST', `${base()}/continuity-plans/${plan.id}/exercises`, {title: 'Restore the CRM', assetId: asset.id, scheduledOn: addDaysIso(today, 5)})).body.exercise;
    expect(exercise?.id).toEqual(expect.any(String));
    expect((await api('POST', `/api/apps/${app.id}/archive`)).status).toBe(200);
    await run(addDaysIso(today, 6));
    const tasks = await t.db.select().from(cimaCalendarTasks).where(and(eq(cimaCalendarTasks.entityId, harbour), eq(cimaCalendarTasks.sourceKind, CALENDAR_SOURCE.recoveryExercise)));
    expect({tasks: tasks.length, emails: emails.messages.length}).toEqual({tasks: 0, emails: 0});
  });

  it('while sending is off (Settings › Notifications) the calendar sends nothing and makes no task; turned on, it runs', async () => {
    await setSending(workspaceA, false);
    await finding(addDaysIso(today, -1));
    expect(await run(today)).toMatchObject({isSendingEnabled: false, entities: 0, queued: 0, sent: 0});
    expect(emails.messages).toHaveLength(0);
    expect(await t.db.select().from(cimaCalendarTasks).where(eq(cimaCalendarTasks.entityId, harbour))).toHaveLength(0);
    await setSending(workspaceA, true);
    expect(await run(today)).toMatchObject({isSendingEnabled: true, entities: 1, escalated: 1, sent: 2});
  });

  it('S06: each entity\'s run takes a lock on the entity before it reads the registers and the tasks', async () => {
    // PGlite has one connection, so this cannot prove two runs at once against Postgres; it proves the lock is taken
    // first, which is what makes a second run wait and then read what the first one wrote.
    await finding(addDaysIso(today, 20));
    const queries: string[] = [];
    const logged = drizzle(t.client, {schema, logger: {logQuery: (query) => queries.push(query)}}) as unknown as AppDatabase;
    await sendDueCalendarReminders(logged, workspaceA, {email: emails, from: FROM, now: noonOn(today)});
    const lock = queries.findIndex((query) => query.includes('pg_advisory_xact_lock'));
    expect(lock).toBeGreaterThan(-1);
    expect(queries.findIndex((query) => query.includes('from "findings"'))).toBeGreaterThan(lock);
    expect(queries.findIndex((query) => query.includes('from "cima_calendar_tasks"'))).toBeGreaterThan(lock);
  });

  it('C9: open tasks follow a change of the entity\'s time zone', async () => {
    await finding(addDaysIso(today, 20));
    await run(today);
    expect((await callApi(tokens.admin, 'PATCH', base(), {body: {timeZone: 'America/New_York'}})).status).toBe(200);
    await run(today);
    const tasks = await t.db.select({timeZone: cimaCalendarTasks.timeZone}).from(cimaCalendarTasks).where(and(eq(cimaCalendarTasks.entityId, harbour), isNull(cimaCalendarTasks.closedAt)));
    expect(tasks.map((task) => task.timeZone)).toEqual(['America/New_York']);
  });

  it('one entity whose run fails does not stop the others; a passed deadline leaves the rest for the next run', async () => {
    const cedar = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: userIds.owner}})).body.entity.id;
    await finding(addDaysIso(today, -1), 'Stale accounts in the Cedar portal', cedar);
    // A time zone no clock knows makes Harbour's run throw.
    await t.db.update(legalEntities).set({timeZone: 'Mars/Olympus_Mons'}).where(eq(legalEntities.id, harbour));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run(today)).toMatchObject({entities: 1, errors: 1, escalated: 1, sent: 2});
    expect(logged).toHaveBeenCalledWith('cima calendar entity failed', {entityId: harbour, name: 'RangeError'});

    const late = await sendDueCalendarReminders(t.db, workspaceA, {email: emails, from: FROM, now: noonOn(today), deadline: new Date(Date.now() - 1)});
    expect(late).toMatchObject({entities: 0, notRead: 2});
  });

  it('D10: retention removes calendar reminders older than two years only where the task is closed or already escalated', async () => {
    await finding(addDaysIso(today, -1));
    const moved = await finding(addDaysIso(today, 25), 'Rotate the backup keys');
    await finding(addDaysIso(today, 30), 'Review the firewall rules');
    await run(today);
    await t.db.update(findings).set({dueOn: addDaysIso(today, 200)}).where(eq(findings.id, moved));
    await run(today);
    const before = await t.db.select({id: cimaCalendarReminders.id, taskId: cimaCalendarReminders.taskId}).from(cimaCalendarReminders).where(eq(cimaCalendarReminders.entityId, harbour));
    const open = await t.db
      .select({id: cimaCalendarTasks.id})
      .from(cimaCalendarTasks)
      .where(and(eq(cimaCalendarTasks.entityId, harbour), isNull(cimaCalendarTasks.closedAt), isNull(cimaCalendarTasks.escalatedAt)));
    const kept = before.filter((row) => open.some((task) => task.id === row.taskId));
    expect(kept.length).toBeGreaterThan(0);
    expect(before.length).toBeGreaterThan(kept.length);
    await t.db.update(cimaCalendarReminders).set({createdAt: new Date('2023-01-01T00:00:00Z')});

    expect(await applyRetention(t.db, workspaceA, noonOn(today))).toMatchObject({calendarReminders: before.length - kept.length});
    const after = await t.db.select({id: cimaCalendarReminders.id}).from(cimaCalendarReminders).where(eq(cimaCalendarReminders.entityId, harbour));
    expect(after.map((row) => row.id).sort()).toEqual(kept.map((row) => row.id).sort());
    // The escalated task is not escalated again once its log is gone.
    const sentBefore = emails.messages.length;
    await run(addDaysIso(today, 1));
    expect(emails.messages).toHaveLength(sentBefore);
  });

  it(`T11: an escalation not sent within ${CALENDAR_ESCALATION_WINDOW_DAYS} days of the due day is never sent: not once sending is back on after being off`, async () => {
    await finding('2027-01-10');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await run('2027-01-11', {send: async () => Promise.reject(new Error('provider down'))});
    await setSending(workspaceA, false);
    await run('2027-01-20');
    await setSending(workspaceA, true);
    await run('2027-03-01');
    expect(emails.messages.filter((message) => message.subject === OVERDUE)).toHaveLength(0);
    expect((await deliveries()).map((delivery) => [delivery.status, delivery.lastError])).toEqual([
      [DELIVERY_STATUS.skipped, `Not sent: more than ${CALENDAR_ESCALATION_WINDOW_DAYS} days overdue before it could be sent`],
      [DELIVERY_STATUS.skipped, `Not sent: more than ${CALENDAR_ESCALATION_WINDOW_DAYS} days overdue before it could be sent`],
    ]);
  });

  it(`T11: an escalation not sent within ${CALENDAR_ESCALATION_WINDOW_DAYS} days of the due day is never sent: not once the job comes back weeks later`, async () => {
    await finding('2027-01-10');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await run('2027-01-11', {send: async () => Promise.reject(new Error('provider down'))});
    await run('2027-03-01');
    expect(emails.messages.filter((message) => message.subject === OVERDUE)).toHaveLength(0);
  });

  it('T11: a date moved after its escalation failed and put back later does not send that escalation: reopening puts back reminders only', async () => {
    const id = await finding('2027-01-10');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await run('2027-01-11', {send: async () => Promise.reject(new Error('provider down'))});
    // The remediation date is moved out the same day: the next run closes the task and skips its failed escalation.
    await t.db.update(findings).set({dueOn: '2027-06-30'}).where(eq(findings.id, id));
    await run('2027-01-12');
    // The move is undone 40 days later: the task reopens; its escalation stays skipped.
    await t.db.update(findings).set({dueOn: '2027-01-10'}).where(eq(findings.id, id));
    await run('2027-02-19');
    expect(emails.messages.filter((message) => message.subject === OVERDUE)).toHaveLength(0);
  });

  it('a workspace whose calendar fails for an entity reads as failed in the daily job, while the others still run and send', async () => {
    const jobKey = (await createApiKey(t.db, workspaceA, 'Jobs')).key;
    vi.stubEnv(ENV.apiKey, jobKey);
    vi.stubEnv(ENV.emailFrom, FROM);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const client = (await createWorkspace(t.db, adminId, 'Cedar Client', null)).id;
    const coraId = await addUser(t.db, client, {name: 'Cora Owner', email: 'cora@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const cora = (await signIn(t.db, {email: 'cora@example.test', password: PASSWORD})).token;
    const cedar = (await callApi(cora, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: coraId}})).body.entity.id;
    await setSending(client, true);
    await finding(addDaysIso(today, -2), 'Cedar stale accounts', cedar, client);
    // A time zone no clock knows makes Harbour's run throw, every day.
    await t.db.update(legalEntities).set({timeZone: 'Mars/Olympus_Mons'}).where(eq(legalEntities.id, harbour));

    const job = await callApi(jobKey, 'POST', '/api/notice-alerts/send');
    expect(job.status).toBe(500);
    const byId = Object.fromEntries((job.body.workspaces as {workspaceId: string; isOk: boolean}[]).map((entry) => [entry.workspaceId, entry]));
    expect(byId[workspaceA]).toMatchObject({isOk: false, status: 500, error: DAILY_JOB_PART_FAILED, answer: {calendar: {errors: 1}}});
    expect(byId[client]).toMatchObject({isOk: true});
    const sentIn = (await t.db.select().from(cimaCalendarReminders).where(and(eq(cimaCalendarReminders.workspaceId, client), eq(cimaCalendarReminders.status, DELIVERY_STATUS.sent)))).length;
    expect(sentIn).toBeGreaterThan(0);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/Olive|Morgan|Cora|@example\.test/);
  });
});
