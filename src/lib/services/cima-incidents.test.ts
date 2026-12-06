import {readFileSync} from 'node:fs';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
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
  REMOVED_PERSON_NAME,
} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import {auditEvents, cimaIncidentChronology, cimaIncidentCorrections, cimaIncidentNotifications, cimaIncidents} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createSinkEmail} from '@/lib/email';
import {CLOCK_TAG, OUTER_LIMIT_COPY, clockSentence} from '@/lib/ui/cima-incidents';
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

  it('T09: an immediate alert fires on a material classification: once, recorded, and emailed to the compliance owners without the incident’s own text', async () => {
    const {id, isAlertRaised} = await record();
    expect(isAlertRaised).toBe(false);
    const classified = await update(id, {materiality: CIMA_INCIDENT_MATERIALITY.material}, at(2));
    expect(classified.isAlertRaised).toBe(true);
    expect((await update(id, {materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial}, at(3))).isAlertRaised).toBe(false);
    expect((await view(id, at(3))).alertedAt).toEqual(at(2));
    expect((await actions(id)).filter((action) => action === AUDIT_ACTION.incidentAlerted)).toHaveLength(1);

    const email = createSinkEmail();
    expect(await sendIncidentAlert(t.db, t.workspaceId, id, {email, from: 'register@example.test', appUrl: 'https://register.example.test'})).toBe(1);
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
    expect(CLOCK_TAG[first.clock].label).toBe('Notify now');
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

  it('AC5: the original discovery time is kept, and a correction is appended with who made it and why; a later correction never moves the clock later', async () => {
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
    // The clock runs from the earlier of the original and the correction: a correction never buys time.
    expect(incident.deadline).toEqual(LIMIT);
  });

  it('edge: a discovery time in the future, or one that is not a time, is refused; an ISO time with its offset is taken as given', async () => {
    await expect(record({discoveredAt: '2026-12-09T10:00'})).rejects.toThrow(/cannot be in the future/);
    await expect(record({discoveredAt: '2026-02-30T10:00'})).rejects.toThrow(/must be a date and time/);
    const {id} = await record({discoveredAt: '2026-12-01T15:00:00Z'});
    expect((await view(id, at(1))).deadline).toEqual(LIMIT);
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

  it('edge: a closed incident cannot be changed, and an incident of another entity is not found through this one', async () => {
    const {id} = await record({checks: {systemsRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.done}, integrity: {status: CIMA_INCIDENT_CHECK_STATUS.done}, dataRecovery: {status: CIMA_INCIDENT_CHECK_STATUS.done}}});
    await closeIncident(t.db, t.workspaceId, entityId, id, owner.actor, owner.caller, at(10));
    await expect(update(id, {impact: 'Changed after closing'}, at(11))).rejects.toThrow(/closed/);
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
});
