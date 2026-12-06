import {readFileSync} from 'node:fs';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  AUDIT_ACTION,
  CIMA_INCIDENT_AFFECTED_KIND,
  CIMA_INCIDENT_CHECK_STATUS,
  CIMA_INCIDENT_MATERIALITY,
  CIMA_INCIDENT_SEVERITY,
  CIMA_NOTIFICATION_SOURCE,
  ENTITY_ROLE,
  LICENCE_TYPE,
  MEMBER_ROLE,
  NOTIFICATION_CLOCK,
  NOTIFICATION_KIND,
  NOTIFICATION_METHOD,
  NOTIFICATION_STATUS,
  PERSON_STATUS,
  REMOVED_PERSON_NAME,
} from '@/lib/constants';
import {incidentForm, incidentFormToInput} from '@/app/(register)/governance/cima/[entityId]/incidents/IncidentFields';
import {parseCsv} from '@/lib/csv';
import {apps, auditEvents, cimaIncidentChronology, cimaIncidentCorrections, cimaIncidentNotifications, cimaIncidents, people} from '@/lib/db/schema';
import {newId} from '@/lib/db/ids';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail} from '@/lib/email';
import {OUTER_LIMIT_COPY, clockSentence, clockTag, incidentsNeedingAttention, sentLine} from '@/lib/ui/cima-incidents';
import {SYSTEM_ACTOR, userActor} from './actor';
import {
  addChronology,
  approveNotification,
  closeIncident,
  correctDiscovery,
  draftNotification,
  exportNotification,
  getIncident,
  listIncidents,
  recordIncident,
  recordNotificationSent,
  sendDueIncidentAlerts,
  sendIncidentAlert,
  updateIncident,
} from './cima-incidents';
import {createLegalEntity, grantEntityRole, type EntityCaller} from './legal-entities';
import {createPerson} from './people';
import {removePersonalData} from './personal-data';
import {addUser} from './users';

/** [100] CIMA incidents and the regulator notification clock, in the service (spec F09, T09). Fictional names and example.test addresses only. */

const PASSWORD = 'a long enough password';
/** 1 Dec 2026 at 10:00 in the Cayman Islands (UTC-5, no daylight saving) is 15:00 UTC. */
const DISCOVERED_LOCAL = '2026-12-01T10:00';
const DISCOVERED = new Date('2026-12-01T15:00:00Z');
const LIMIT = new Date('2026-12-04T15:00:00Z');
const HOUR = 3_600_000;
const at = (hoursAfterDiscovery: number) => new Date(DISCOVERED.getTime() + hoursAfterDiscovery * HOUR);

describe('[100] CIMA incidents and regulator notification', () => {
  let t: TestDb;
  let entityId: string;
  let owner: {actor: ReturnType<typeof userActor>; caller: EntityCaller};
  let personId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const adminId = await addUser(t.db, t.workspaceId, {name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const admin = {actor: userActor('Morgan Admin', adminId), caller: {userId: adminId, isTenantAdmin: true}};
    const oliveId = await addUser(t.db, t.workspaceId, {name: 'Olive Owner', email: 'olive@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    entityId = (await createLegalEntity(t.db, t.workspaceId, {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}, admin.actor, adminId, at(-48))).id;
    await grantEntityRole(t.db, t.workspaceId, entityId, {userId: oliveId, role: ENTITY_ROLE.complianceOwner}, admin.actor, admin.caller, at(-48));
    owner = {actor: userActor('Olive Owner', oliveId), caller: {userId: oliveId, isTenantAdmin: false}};
    personId = (await createPerson(t.db, t.workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
  });

  const record = (input: Record<string, unknown> = {}, now = at(1)) =>
    recordIncident(t.db, t.workspaceId, entityId, {title: 'Phishing at the front desk', discoveredAt: DISCOVERED_LOCAL, ...input}, owner.actor, owner.caller, now);
  const update = (id: string, input: Record<string, unknown>, now: Date) => updateIncident(t.db, t.workspaceId, entityId, id, input, owner.actor, owner.caller, now);
  const view = (id: string, now: Date) => getIncident(t.db, t.workspaceId, id, entityId, now);
  const actions = async (subjectId: string) => (await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, subjectId))).map((event) => event.action);

  it('AC1: an incident records its discovery time in the entity’s time zone, classification and materiality, affected assets and providers, impact and owner, then its chronology, response, recovery and post-incident findings', async () => {
    const {id} = await record({
      severity: CIMA_INCIDENT_SEVERITY.high,
      materiality: CIMA_INCIDENT_MATERIALITY.notMaterial,
      impact: 'Two mailboxes read by an outsider',
      ownerPersonId: personId,
      affected: [
        {kind: CIMA_INCIDENT_AFFECTED_KIND.asset, name: 'Front desk mail'},
        {kind: CIMA_INCIDENT_AFFECTED_KIND.provider, name: 'Contoso Mail Hosting'},
      ],
    });
    await addChronology(t.db, t.workspaceId, entityId, id, {occurredAt: '2026-12-01T10:30', description: 'Passwords reset for both mailboxes'}, owner.actor, owner.caller, at(2));
    await update(id, {response: 'Mailboxes locked', recovery: 'Restored from backup', findings: 'Phishing training due'}, at(3));
    expect(await view(id, at(3))).toMatchObject({
      discoveredAt: DISCOVERED,
      severity: CIMA_INCIDENT_SEVERITY.high,
      materiality: CIMA_INCIDENT_MATERIALITY.notMaterial,
      impact: 'Two mailboxes read by an outsider',
      owner: {id: personId, name: 'Priya Natarajan'},
      affected: [
        {kind: CIMA_INCIDENT_AFFECTED_KIND.asset, name: 'Front desk mail'},
        {kind: CIMA_INCIDENT_AFFECTED_KIND.provider, name: 'Contoso Mail Hosting'},
      ],
      chronology: [{occurredAt: new Date('2026-12-01T15:30:00Z'), description: 'Passwords reset for both mailboxes', recordedBy: 'Olive Owner'}],
      response: 'Mailboxes locked',
      recovery: 'Restored from backup',
      findings: 'Phishing training due',
    });
    // The audit trail names what changed, never the values (an incident's text may hold personal data).
    const [changed] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.incidentChanged));
    expect(changed.note).toBe('response, recovery, findings');
  });

  it('T09: discovery on 1 Dec at 10:00 Cayman time gives an outer limit of 4 Dec at 10:00 Cayman time, and the limit is the verified R1v2 8.1 clause', async () => {
    const {id} = await record();
    expect((await view(id, at(1))).deadline).toEqual(LIMIT);
    // The 72 hours come from the verified catalog, never a guess.
    const rows = parseCsv(readFileSync(path.join(process.cwd(), 'docs/research/cima/catalog-r1.csv'), 'utf8'));
    const [header, ...body] = rows;
    const column = (name: string) => header.indexOf(name);
    const clause = body.find((row) => row[column('source_id')] === CIMA_NOTIFICATION_SOURCE.initial.sourceId && row[column('clause_ref')] === CIMA_NOTIFICATION_SOURCE.initial.clauseRef);
    expect(clause?.[column('verification')]).toBe('verified');
    expect(clause?.[column('clause_text')]).toContain(`immediately notify the Authority in writing`);
    expect(clause?.[column('clause_text')]).toContain(`no later than ${CIMA_NOTIFICATION_SOURCE.initial.outerLimitHours} hours following the discovery`);
  });

  it('T09: a later classification does not reset the clock', async () => {
    const {id} = await record();
    await update(id, {materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial, severity: CIMA_INCIDENT_SEVERITY.critical}, at(50));
    await update(id, {materiality: CIMA_INCIDENT_MATERIALITY.material}, at(60));
    const incident = await view(id, at(60));
    expect(incident.deadline).toEqual(LIMIT);
    expect(incident.discoveredAt).toEqual(DISCOVERED);
    expect(await actions(id)).toEqual(expect.arrayContaining([AUDIT_ACTION.incidentClassified, AUDIT_ACTION.incidentClassified]));
  });

  it('T09: at the deadline with no recorded submission the incident is overdue; an hour before, it is still to notify now', async () => {
    const {id} = await record({materiality: CIMA_INCIDENT_MATERIALITY.material});
    expect((await view(id, at(71))).clock).toBe(NOTIFICATION_CLOCK.notifyNow);
    expect((await view(id, LIMIT)).clock).toBe(NOTIFICATION_CLOCK.overdue);
    // An approved draft that nobody recorded as sent is still no submission.
    await draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(10));
    const [draft] = (await view(id, at(10))).notifications;
    await approveNotification(t.db, t.workspaceId, entityId, id, draft.id, owner.actor, owner.caller, at(11));
    expect((await listIncidents(t.db, t.workspaceId, entityId, at(80)))[0].clock).toBe(NOTIFICATION_CLOCK.overdue);
  });

  it('T09: an immediate alert fires on a material classification: emailed once to the compliance owners without the incident’s own text, and recorded only once it has gone', async () => {
    const options = {from: 'register@example.test', appUrl: 'https://register.example.test'};
    const {id, isAlertRaised} = await record();
    expect(isAlertRaised).toBe(false);
    const classified = await update(id, {materiality: CIMA_INCIDENT_MATERIALITY.material}, at(2));
    expect(classified.isAlertRaised).toBe(true);
    // The send fails: nothing is marked alerted, so the next run tries again.
    const broken = {send: async () => Promise.reject(new Error('mail server down'))};
    await expect(sendIncidentAlert(t.db, t.workspaceId, id, owner.actor, {...options, email: broken}, at(2))).rejects.toThrow();
    expect((await view(id, at(2))).alertedAt).toBeNull();

    const email = createSinkEmail();
    expect(await sendDueIncidentAlerts(t.db, t.workspaceId, {...options, email}, at(3))).toBe(1);
    expect((await view(id, at(3))).alertedAt).toEqual(at(3));
    expect((await update(id, {materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial}, at(4))).isAlertRaised).toBe(false);
    expect(await sendIncidentAlert(t.db, t.workspaceId, id, owner.actor, {...options, email}, at(4))).toBe(0);
    expect((await actions(id)).filter((action) => action === AUDIT_ACTION.incidentAlerted)).toHaveLength(1);
    expect(email.messages).toHaveLength(1);
    expect(email.messages[0].to).toEqual(['olive@example.test']);
    expect(email.messages[0].text).toContain('2026-12-04 10:00 (America/Cayman)');
    expect(email.messages[0].text).toContain('not a waiting period');
    expect(JSON.stringify(email.messages[0])).not.toContain('Phishing');
  });

  it('T09: exporting a draft does not mark it sent', async () => {
    const {id} = await record({materiality: CIMA_INCIDENT_MATERIALITY.material});
    await draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(2));
    const [draft] = (await view(id, at(2))).notifications;
    const text = await exportNotification(t.db, t.workspaceId, entityId, id, draft.id, owner.actor, at(3));
    expect(text).toMatch(/^DRAFT: not approved/);
    expect(text).toContain('Discovered: 2026-12-01 10:00 (America/Cayman)');
    const after = await view(id, at(3));
    expect(after.notifications[0].status).toBe(NOTIFICATION_STATUS.draft);
    expect(after.notifications[0].sentAt).toBeNull();
    expect(after.clock).toBe(NOTIFICATION_CLOCK.notifyNow);
    expect(await actions(draft.id)).toEqual([AUDIT_ACTION.notificationDrafted, AUDIT_ACTION.notificationExported]);
  });

  it('T09: closure fails while recovery checks are unresolved, and succeeds once each is done or not applicable with a note', async () => {
    const {id} = await record();
    const close = () => closeIncident(t.db, t.workspaceId, entityId, id, owner.actor, owner.caller, at(90));
    await expect(close()).rejects.toThrow(/Unresolved: systemsRecovery, integrity, dataRecovery/);
    await update(id, {checks: {systemsRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.done}, integrity: {status: CIMA_INCIDENT_CHECK_STATUS.done}}}, at(80));
    await expect(close()).rejects.toThrow(/Unresolved: dataRecovery$/);
    // Not applicable needs a note saying why.
    await expect(update(id, {checks: {dataRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.notApplicable}}}, at(81))).rejects.toThrow(/a note is required/);
    await update(id, {checks: {dataRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.notApplicable, note: 'No data was lost'}}}, at(81));
    await close();
    expect((await view(id, at(90))).closedAt).toEqual(at(90));
  });

  it('AC3: a material or potentially material incident prompts immediate notification and says 72 hours is an outer limit; unknown severity asks for an urgent review and a call to CIMA', async () => {
    const material = await record({severity: CIMA_INCIDENT_SEVERITY.high, materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial});
    const unknown = await record({title: 'Odd traffic from the print server'});
    const [first, second] = await listIncidents(t.db, t.workspaceId, entityId, at(2));
    expect([first.id, first.clock, first.needsUrgentReview]).toEqual([material.id, NOTIFICATION_CLOCK.notifyNow, false]);
    expect([second.id, second.clock, second.needsUrgentReview]).toEqual([unknown.id, NOTIFICATION_CLOCK.reviewUrgently, true]);
    expect(clockTag(first).label).toBe('Notify now');
    expect(OUTER_LIMIT_COPY).toContain('outer limit, not a waiting period');
    expect(clockSentence(second.clock, second.deadline, at(2))).toContain('consult CIMA');
  });

  it('AC4: a draft notification and a follow-up are drafted from the record; a person approves one and records the sent time and method, and nothing is ever sent by App Register', async () => {
    const {id} = await record({materiality: CIMA_INCIDENT_MATERIALITY.material});
    await draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(2));
    const [draft] = (await view(id, at(2))).notifications;
    const send = (sentAt: string) => recordNotificationSent(t.db, t.workspaceId, entityId, id, draft.id, {sentAt, method: NOTIFICATION_METHOD.email}, owner.actor, owner.caller, at(6));
    await expect(send('2026-12-01T14:00')).rejects.toThrow(/must approve/);
    // An API key is no person: it cannot approve.
    await expect(approveNotification(t.db, t.workspaceId, entityId, id, draft.id, {name: 'API key "Script"', keyId: crypto.randomUUID()}, {userId: null, isTenantAdmin: true}, at(3))).rejects.toThrow(
      /Only a person/,
    );
    await approveNotification(t.db, t.workspaceId, entityId, id, draft.id, owner.actor, owner.caller, at(4));
    await send('2026-12-01T14:00');
    await draftNotification(t.db, t.workspaceId, entityId, id, {kind: NOTIFICATION_KIND.followUp}, owner.actor, owner.caller, at(7));
    const incident = await view(id, at(7));
    expect(incident.notifications.map((row) => [row.kind, row.status, row.approvedBy, row.sentAt, row.sentMethod])).toEqual([
      [NOTIFICATION_KIND.initial, NOTIFICATION_STATUS.sent, 'Olive Owner', new Date('2026-12-01T19:00:00Z'), NOTIFICATION_METHOD.email],
      [NOTIFICATION_KIND.followUp, NOTIFICATION_STATUS.draft, null, null, null],
    ]);
    expect(incident.notifications[1].body).toMatch(/^Follow-up update/);
    expect(incident.clock).toBe(NOTIFICATION_CLOCK.sent);
  });

  it('AC5: the original discovery time is kept, and a correction is appended with who made it and why; the clock runs from the earliest time any correction gave, so no later correction moves it later', async () => {
    const {id} = await record();
    const correct = (discoveredAt: string, reason: string) => correctDiscovery(t.db, t.workspaceId, entityId, id, {discoveredAt, reason}, owner.actor, owner.caller, at(30));
    await expect(update(id, {discoveredAt: '2026-12-01T08:00'}, at(4))).rejects.toThrow(/correction with a reason/);
    await expect(correct('2026-12-01T08:00', ' ')).rejects.toThrow(/Reason is required/);
    await correct('2026-12-01T08:00', 'The alert log shows the first sign at 08:00');
    await correct('2026-12-02T08:00', 'Typed the wrong day');
    const incident = await view(id, at(30));
    expect(incident.discoveredAt).toEqual(DISCOVERED);
    expect(incident.corrections.map((row) => [row.fromValue, row.toValue, row.reason, row.recordedBy])).toEqual([
      ['2026-12-01T15:00:00.000Z', '2026-12-01T13:00:00.000Z', 'The alert log shows the first sign at 08:00', 'Olive Owner'],
      ['2026-12-01T13:00:00.000Z', '2026-12-02T13:00:00.000Z', 'Typed the wrong day', 'Olive Owner'],
    ]);
    // The clock runs from the earliest of the original and every correction: 08:00, so the limit is 4 Dec 08:00 Cayman.
    expect(incident.clockStartAt).toEqual(new Date('2026-12-01T13:00:00Z'));
    expect(incident.deadline).toEqual(new Date('2026-12-04T13:00:00Z'));
    // Nor does one between the two buy the time back.
    await correct('2026-12-01T09:30', 'Second look at the log');
    expect((await view(id, at(30))).deadline).toEqual(new Date('2026-12-04T13:00:00Z'));
  });

  it('edge: a discovery time in the future, one that does not exist, or one with an offset or no time of day is refused: only the entity’s wall clock is taken', async () => {
    await expect(record({discoveredAt: '2026-12-09T10:00'})).rejects.toThrow(/cannot be in the future/);
    for (const discoveredAt of ['2026-02-30T10:00', '2026-11-31T10:00', '2026-11-31T10:00:00-05:00', '2026-12-01T15:00:00Z', '2026-12-01Z', '2026-12-01']) {
      await expect(record({discoveredAt}), discoveredAt).rejects.toThrow(/must be a date and time/);
    }
  });

  it('edge: a not-material incident never goes overdue, but one recorded as sent after the limit says so', async () => {
    const quiet = await record({materiality: CIMA_INCIDENT_MATERIALITY.notMaterial, severity: CIMA_INCIDENT_SEVERITY.low});
    expect((await view(quiet.id, at(100))).clock).toBe(NOTIFICATION_CLOCK.notRequired);
    const late = await record({materiality: CIMA_INCIDENT_MATERIALITY.material});
    await draftNotification(t.db, t.workspaceId, entityId, late.id, {}, owner.actor, owner.caller, at(2));
    const [draft] = (await view(late.id, at(2))).notifications;
    await approveNotification(t.db, t.workspaceId, entityId, late.id, draft.id, owner.actor, owner.caller, at(73));
    await recordNotificationSent(t.db, t.workspaceId, entityId, late.id, draft.id, {sentAt: '2026-12-04T11:00', method: NOTIFICATION_METHOD.portal}, owner.actor, owner.caller, at(74));
    expect((await view(late.id, at(74))).clock).toBe(NOTIFICATION_CLOCK.sentLate);
  });

  it('edge: a closed incident cannot be changed, corrected or notified on, and an incident of another entity is not found through this one', async () => {
    const {id} = await record({checks: {systemsRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.done}, integrity: {status: CIMA_INCIDENT_CHECK_STATUS.done}, dataRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.done}}});
    await draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(2));
    const draftOnClosed = (await view(id, at(2))).notifications[0].id;
    await closeIncident(t.db, t.workspaceId, entityId, id, owner.actor, owner.caller, at(10));
    await expect(update(id, {impact: 'Changed after closing'}, at(11))).rejects.toThrow(/closed/);
    // Nor a correction, a draft, an approval or a send: a late notification cannot be made to read as on time.
    await expect(correctDiscovery(t.db, t.workspaceId, entityId, id, {discoveredAt: '2026-12-01T09:30', reason: 'Earlier log line'}, owner.actor, owner.caller, at(11))).rejects.toThrow(/closed/);
    await expect(draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(11))).rejects.toThrow(/closed/);
    await expect(approveNotification(t.db, t.workspaceId, entityId, id, draftOnClosed, owner.actor, owner.caller, at(11))).rejects.toThrow(/closed/);
    await expect(recordNotificationSent(t.db, t.workspaceId, entityId, id, draftOnClosed, {sentAt: '2026-12-01T12:00', method: NOTIFICATION_METHOD.email}, owner.actor, owner.caller, at(11))).rejects.toThrow(/closed/);
    const otherId = (await createLegalEntity(t.db, t.workspaceId, {legalName: 'Cedar Mutual Fund', licenceType: LICENCE_TYPE.mutualFund}, SYSTEM_ACTOR, null, at(1))).id;
    await expect(getIncident(t.db, t.workspaceId, id, otherId, at(11))).rejects.toThrow(/Incident not found/);
    const [row] = await t.db.select().from(cimaIncidents).where(eq(cimaIncidents.id, id));
    expect(row.impact).toBeNull();
  });

  it('security: no incident text reaches the console while it is recorded, changed, drafted and exported', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'info')];
    const {id} = await record({title: 'Leak of Priya Natarajan’s client file', materiality: CIMA_INCIDENT_MATERIALITY.material, ownerPersonId: personId});
    await update(id, {impact: 'priya@example.test was exposed'}, at(2));
    await draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(3));
    const [draft] = (await view(id, at(3))).notifications;
    await exportNotification(t.db, t.workspaceId, entityId, id, draft.id, owner.actor, at(3));
    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    spies.forEach((spy) => spy.mockRestore());
    expect(logged).not.toContain('Priya');
    expect(logged).not.toContain('priya@example.test');
    const events = JSON.stringify(await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, id)));
    expect(events).not.toContain('Priya');
  });

  it('security: removing a person replaces the name copied next to their user id on every incident table, keeps the user ids, and leaves other people alone', async () => {
    const olive = (await createPerson(t.db, t.workspaceId, {name: 'Olive Owner', email: 'olive@example.test'})).id;
    const {id} = await record({materiality: CIMA_INCIDENT_MATERIALITY.material});
    await addChronology(t.db, t.workspaceId, entityId, id, {occurredAt: '2026-12-01T10:30', description: 'Server isolated'}, owner.actor, owner.caller, at(2));
    await correctDiscovery(t.db, t.workspaceId, entityId, id, {discoveredAt: '2026-12-01T09:00', reason: 'First alert at 09:00'}, owner.actor, owner.caller, at(3));
    await draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(3));
    const [draft] = (await view(id, at(3))).notifications;
    await approveNotification(t.db, t.workspaceId, entityId, id, draft.id, owner.actor, owner.caller, at(4));
    await recordNotificationSent(t.db, t.workspaceId, entityId, id, draft.id, {sentAt: '2026-12-01T14:00', method: NOTIFICATION_METHOD.email}, owner.actor, owner.caller, at(6));
    // Someone else's chronology entry keeps their name.
    await addChronology(t.db, t.workspaceId, entityId, id, {occurredAt: '2026-12-01T11:00', description: 'Backups checked'}, SYSTEM_ACTOR, {userId: null, isTenantAdmin: true}, at(7));

    await removePersonalData(t.db, t.workspaceId, olive, SYSTEM_ACTOR);

    const names = [
      ...(await t.db.select().from(cimaIncidentChronology)).filter((row) => row.recordedByUserId).map((row) => [row.recordedBy, row.recordedByUserId]),
      ...(await t.db.select().from(cimaIncidentCorrections)).map((row) => [row.recordedBy, row.recordedByUserId]),
      ...(await t.db.select().from(cimaIncidentNotifications)).flatMap((row) => [
        [row.draftedBy, row.draftedByUserId],
        [row.approvedBy, row.approvedByUserId],
        [row.sentRecordedBy, row.sentRecordedByUserId],
      ]),
    ];
    const oliveUserId = owner.caller.userId;
    expect(names).toEqual(Array(5).fill([REMOVED_PERSON_NAME, oliveUserId]));
    expect((await t.db.select().from(cimaIncidentChronology)).filter((row) => !row.recordedByUserId).map((row) => row.recordedBy)).toEqual([SYSTEM_ACTOR.name]);
  });

  it('edge: reclassifying not material after the limit passed with nothing sent leaves it overdue, says so, and keeps it on the Overview until closed; before the limit, nothing is due', async () => {
    const missed = await record({materiality: CIMA_INCIDENT_MATERIALITY.material});
    await update(missed.id, {materiality: CIMA_INCIDENT_MATERIALITY.notMaterial}, at(80));
    const early = await record({materiality: CIMA_INCIDENT_MATERIALITY.unknown, title: 'Odd traffic'});
    await update(early.id, {materiality: CIMA_INCIDENT_MATERIALITY.notMaterial}, at(10));
    const list = await listIncidents(t.db, t.workspaceId, entityId, at(90));
    const after = list.find((row) => row.id === missed.id)!;
    expect([after.clock, clockTag(after).label]).toEqual([NOTIFICATION_CLOCK.overdue, 'Missed: reclassified as not material']);
    expect(list.find((row) => row.id === early.id)?.clock).toBe(NOTIFICATION_CLOCK.notRequired);
    expect(incidentsNeedingAttention(list).map((row) => row.id)).toEqual([missed.id]);
    await update(missed.id, {checks: {systemsRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.done}, integrity: {status: CIMA_INCIDENT_CHECK_STATUS.done}, dataRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.done}}}, at(91));
    await closeIncident(t.db, t.workspaceId, entityId, missed.id, owner.actor, owner.caller, at(92));
    expect(incidentsNeedingAttention(await listIncidents(t.db, t.workspaceId, entityId, at(93)))).toEqual([]);
  });

  it('edge: only a person records a send, never before discovery; a send before the approval in the app is kept and said, with when it was recorded', async () => {
    const {id} = await record({materiality: CIMA_INCIDENT_MATERIALITY.material});
    await draftNotification(t.db, t.workspaceId, entityId, id, {}, owner.actor, owner.caller, at(2));
    const [draft] = (await view(id, at(2))).notifications;
    await approveNotification(t.db, t.workspaceId, entityId, id, draft.id, owner.actor, owner.caller, at(5));
    const send = (sentAt: string, actor = owner.actor) => recordNotificationSent(t.db, t.workspaceId, entityId, id, draft.id, {sentAt, method: NOTIFICATION_METHOD.email}, actor, owner.caller, at(6));
    await expect(send('2026-12-01T12:00', {name: 'API key "Script"', keyId: crypto.randomUUID()})).rejects.toThrow(/Only a person/);
    await expect(send('2026-11-30T10:00')).rejects.toThrow(/before the incident was discovered/);
    // Sent at 12:00 Cayman (17:00 UTC, two hours after discovery), approved in the app at 20:00 UTC.
    await send('2026-12-01T12:00');
    const [sent] = (await view(id, at(6))).notifications;
    expect([sent.sentAt, sent.sentRecordedAt]).toEqual([at(2), at(6)]);
    const line = sentLine(JSON.parse(JSON.stringify(sent)), 'America/Cayman');
    expect(line).toContain('(recorded 1 Dec 2026, 16:00)');
    expect(line).toContain('Sent before approval in the app');
  });

  it('edge: with no compliance owner to email, nothing is marked alerted and the incident says no one was alerted', async () => {
    const lone = (await createLegalEntity(t.db, t.workspaceId, {legalName: 'Cedar Mutual Fund', licenceType: LICENCE_TYPE.mutualFund}, SYSTEM_ACTOR, null, at(-1))).id;
    const caller = {userId: null, isTenantAdmin: true};
    const {id} = await recordIncident(t.db, t.workspaceId, lone, {title: 'Laptop stolen', discoveredAt: DISCOVERED_LOCAL, materiality: CIMA_INCIDENT_MATERIALITY.material}, SYSTEM_ACTOR, caller, at(1));
    expect(await sendIncidentAlert(t.db, t.workspaceId, id, SYSTEM_ACTOR, {email: createSinkEmail(), from: 'register@example.test'}, at(1))).toBe(0);
    const incident = await getIncident(t.db, t.workspaceId, id, lone, at(1));
    expect([incident.alertedAt, incident.hasNoOneToAlert]).toEqual([null, true]);
  });

  it('edge: Change details sends only what changed, keeps an application link, and accepts the owner as recorded after they have left', async () => {
    const appId = newId();
    await t.db.insert(apps).values({id: appId, workspaceId: t.workspaceId, name: 'Front Desk Mail', kind: APP_KIND.saas, ownerId: personId});
    const {id} = await record({ownerPersonId: personId, affected: [{kind: CIMA_INCIDENT_AFFECTED_KIND.asset, appId}]});
    await t.db.update(people).set({status: PERSON_STATUS.left, leftOn: '2026-12-01'}).where(eq(people.id, personId));
    const opened = incidentForm(JSON.parse(JSON.stringify(await view(id, at(2)))));
    const input = incidentFormToInput({...opened, response: 'Mailboxes locked'}, false, opened);
    expect(input).toEqual({response: 'Mailboxes locked'});
    // Even the whole form, as an older page would send it, keeps the link and the owner who left.
    await update(id, incidentFormToInput({...opened, response: 'Mailboxes locked'}, false) as Record<string, unknown>, at(3));
    const after = await view(id, at(3));
    expect([after.response, after.affected[0].appId, after.owner?.id]).toEqual(['Mailboxes locked', appId, personId]);
  });
});
