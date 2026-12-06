import {and, count, desc, eq, exists, inArray, isNotNull, isNull, lt, or} from 'drizzle-orm';
import {AUDIT_ACTION, AUDIT_SUBJECT, DELIVERY_RETENTION_YEARS, PERSON_STATUS, REMOVED_EMAIL_DOMAIN, REMOVED_PERSON_NAME} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {
  alertDeliveries,
  alertRecipients,
  appAccess,
  apps,
  auditEvents,
  cimaAgreementClauses,
  cimaAgreementVersions,
  cimaAssessmentAttestations,
  cimaAssessmentSchedules,
  cimaAssessments,
  cimaBoardActions,
  cimaBoardDecisions,
  cimaCalendarReminders,
  cimaCalendarTasks,
  cimaIncidentChronology,
  cimaIncidentCorrections,
  cimaIncidentNotifications,
  cimaDueDiligenceExceptions,
  cimaReportSnapshots,
  cimaRisks,
  controlPacks,
  dependencyNotAffected,
  digestDeliveries,
  digestRecipients,
  entityControls,
  indirectNotAffected,
  evidenceItems,
  evidenceRetention,
  evidenceVersions,
  exitTasks,
  findingRetests,
  findings,
  memberships,
  people,
  recoveryExercises,
  securityResults,
  securityTasks,
  users,
} from '@/lib/db/schema';
import {todayIso} from '@/lib/notice-alerts';
import {actorColumns, type Actor} from './actor';
import {approvedSnapshotsNaming, lockReportSnapshots} from './cima-report-snapshots';
import {NotFoundError, ValidationError} from './errors';
import {getPerson, type PersonView} from './people';

/**
 * [41] Removing a person's personal data, and the retention policy (spec §9, decision D10).
 *
 * A person's name and email are replaced: the name by "Removed person", the email by an address that can never
 * receive mail. Their record stays (marked as left), so every application, notice and audit event that names them
 * by id still holds together, and now reads "Removed person": history stores person ids, never names. The audit
 * trail itself is never changed; one more event says the data was removed, without naming anyone. Free text people
 * wrote (a note, a decision) is not searched.
 *
 * [94] CIMA control packs and control decisions copy the signed-in reviewer's, publisher's, decider's and approver's
 * name next to their user id. When the removed person signs in with the same email, those copied names read
 * "Removed person" too; the user ids stay, so who did what still holds together.
 * [100] So do CIMA incident chronology entries, corrections and notifications (who drafted, approved and recorded the send),
 * and [98] contract versions (who wrote them) and clause readings (who recorded and approved them), and [101] assessment
 * schedules, assessments, attestations, board decisions and board actions (who approved, started, submitted, attested,
 * recorded, completed and verified them).
 * [129] So do Not affected marks on a package version (who marked it): the app's dependency view, and the note of a
 * notice the mark closed, then read "Removed person".
 *
 * [140] The product owner's decision (6 Dec 2026, C10): an approved CIMA inspection report snapshot keeps every name it
 * holds, as the regulator's record; draft snapshots are deleted ([106]). Before the removal is confirmed, and in its
 * result and audit event, how many approved snapshots name the person is counted: a number, never a name.
 *
 * Retention: audit events and score history are kept for good; alert and digest deliveries, and calendar reminders
 * of closed or escalated tasks, older than DELIVERY_RETENTION_YEARS are removed by the daily job. Archived
 * applications are kept (they hold the history).
 */

/** The address a removed person gets: unique per person, on a domain reserved never to resolve (RFC 2606). */
const removedEmail = (personId: string) => `removed-${personId}@${REMOVED_EMAIL_DOMAIN}`;

/** [140] What removing a person's personal data leaves as it is: how many approved CIMA report snapshots name them. */
export type RemovalPreview = {approvedReportSnapshots: number};

/**
 * [140] The removal's answer: the person, now "Removed person", and how many approved report snapshots kept their name,
 * as its audit event recorded it (null for a removal made before [140] counted them).
 */
export type RemovalResult = {person: PersonView; approvedReportSnapshots: number | null};

/** [140] AC2: before an Admin confirms a removal, how many approved report snapshots name the person and will keep the name. */
export async function removalPreview(db: AppDatabase, workspaceId: string, personId: string): Promise<RemovalPreview> {
  const person = await getPerson(db, workspaceId, personId);
  return {approvedReportSnapshots: await approvedSnapshotsOf(db, workspaceId, person)};
}

/**
 * The approved report snapshots that name the person: by their current name, or as their sign-in account and its name.
 * A report approved before they were renamed holds the old name and is not counted. None once their data is removed:
 * their name is gone, and "Removed person" names no one.
 */
async function approvedSnapshotsOf(db: AppDatabase, workspaceId: string, person: {id: string; name: string; email: string}): Promise<number> {
  if (person.email === removedEmail(person.id)) {
    return 0;
  }
  const user = await workspaceAccount(db, workspaceId, person.email);
  return approvedSnapshotsNaming(db, workspaceId, {userId: user?.id ?? null, names: user ? [person.name, user.name] : [person.name]});
}

/**
 * The sign-in account with this email, only when it is or was a member of this workspace: a membership now, or one its
 * audit trail records (added, or removed: a leaver's sign-in access is often removed before their personal data). An
 * account of another workspace only is never used: its name is not this workspace's to confirm.
 */
async function workspaceAccount(db: AppDatabase, workspaceId: string, email: string): Promise<{id: string; name: string} | null> {
  const member = db
    .select({id: memberships.id})
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, users.id)));
  const wasMember = db
    .select({id: auditEvents.id})
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        eq(auditEvents.subjectKind, AUDIT_SUBJECT.user),
        eq(auditEvents.subjectId, users.id),
        inArray(auditEvents.action, [AUDIT_ACTION.userAdded, AUDIT_ACTION.userRemoved]),
      ),
    );
  const [user] = await db
    .select({id: users.id, name: users.name})
    .from(users)
    .where(and(eq(users.email, email), or(exists(member), exists(wasMember))));
  return user ?? null;
}

/** [140] AC3: how many approved report snapshots kept the name, as the removal's audit event recorded it. */
async function recordedKept(db: AppDatabase, workspaceId: string, personId: string): Promise<number | null> {
  const [event] = await db
    .select({toValue: auditEvents.toValue})
    .from(auditEvents)
    .where(and(eq(auditEvents.workspaceId, workspaceId), eq(auditEvents.action, AUDIT_ACTION.personDataRemoved), eq(auditEvents.subjectId, personId)))
    .orderBy(desc(auditEvents.seq))
    .limit(1);
  return event?.toValue ? Number(event.toValue) : null;
}

export async function removePersonalData(db: AppDatabase, workspaceId: string, personId: string, actor: Actor, today = todayIso()): Promise<RemovalResult> {
  if (!isUuid(personId)) {
    throw new NotFoundError('Person not found');
  }
  await db.transaction(async (tx) => {
    // [106] First, so no snapshot is being generated from records that still name them (see lockReportSnapshots).
    await lockReportSnapshots(tx, workspaceId);
    const [person] = await tx
      .select()
      .from(people)
      .where(and(eq(people.workspaceId, workspaceId), eq(people.id, personId)))
      .for('update');
    if (!person) {
      throw new NotFoundError('Person not found');
    }
    if (person.email === removedEmail(personId)) {
      return;
    }
    const [{n}] = await tx
      .select({n: count()})
      .from(apps)
      .where(and(eq(apps.workspaceId, workspaceId), isNull(apps.archivedAt), or(eq(apps.ownerId, personId), eq(apps.backupOwnerId, personId))));
    if (n > 0) {
      throw new ValidationError(`They still own or back up ${n} active ${n === 1 ? 'application' : 'applications'}: give ${n === 1 ? 'it' : 'them'} another owner first`);
    }
    // [79] Their access must be marked removed first, or the leaver list would show access no one can put a name to.
    const [{n: access}] = await tx
      .select({n: count()})
      .from(appAccess)
      .where(and(eq(appAccess.workspaceId, workspaceId), eq(appAccess.personId, personId), isNull(appAccess.removedAt)));
    if (access > 0) {
      throw new ValidationError(`They still have access to ${access} ${access === 1 ? 'application' : 'applications'}: Mark their access removed first`);
    }
    // [140] Counted while their name is still here: approved snapshots keep it (C10).
    const kept = await approvedSnapshotsOf(tx, workspaceId, person);
    await tx
      .update(people)
      .set({name: REMOVED_PERSON_NAME, email: removedEmail(personId), status: PERSON_STATUS.left, leftOn: person.leftOn ?? today})
      .where(eq(people.id, personId));
    await removeCopiedSignInName(tx, workspaceId, person.email);
    // [106] Draft report snapshots copy names into their frozen reports, and are drawn again from the live records: they
    // are deleted, with their files, owners and cited evidence. An approved snapshot is a frozen record and stays.
    await tx.delete(cimaReportSnapshots).where(and(eq(cimaReportSnapshots.workspaceId, workspaceId), isNull(cimaReportSnapshots.approvedAt)));
    await tx.delete(alertRecipients).where(and(eq(alertRecipients.workspaceId, workspaceId), eq(alertRecipients.personId, personId)));
    await tx.delete(digestRecipients).where(and(eq(digestRecipients.workspaceId, workspaceId), eq(digestRecipients.personId, personId)));
    await tx.insert(auditEvents).values({
      id: newId(),
      workspaceId,
      occurredAt: new Date(),
      ...actorColumns(actor),
      action: AUDIT_ACTION.personDataRemoved,
      subjectKind: AUDIT_SUBJECT.person,
      subjectId: personId,
      fromValue: null,
      toValue: String(kept),
      note: null,
    });
  });
  return {person: await getPerson(db, workspaceId, personId), approvedReportSnapshots: await recordedKept(db, workspaceId, personId)};
}

async function removeCopiedSignInName(tx: AppDatabase, workspaceId: string, email: string): Promise<void> {
  const [user] = await tx.select({id: users.id}).from(users).where(eq(users.email, email));
  if (!user) {
    return;
  }
  const packs = eq(controlPacks.workspaceId, workspaceId);
  const decisions = eq(entityControls.workspaceId, workspaceId);
  await tx.update(controlPacks).set({reviewedByName: REMOVED_PERSON_NAME}).where(and(packs, eq(controlPacks.reviewedByUserId, user.id)));
  await tx.update(controlPacks).set({publishedByName: REMOVED_PERSON_NAME}).where(and(packs, eq(controlPacks.publishedByUserId, user.id)));
  await tx.update(entityControls).set({decidedByName: REMOVED_PERSON_NAME}).where(and(decisions, eq(entityControls.decidedByUserId, user.id)));
  await tx.update(entityControls).set({approvedByName: REMOVED_PERSON_NAME}).where(and(decisions, eq(entityControls.approvedByUserId, user.id)));
  const chronology = eq(cimaIncidentChronology.workspaceId, workspaceId);
  const corrections = eq(cimaIncidentCorrections.workspaceId, workspaceId);
  const notifications = eq(cimaIncidentNotifications.workspaceId, workspaceId);
  await tx.update(cimaIncidentChronology).set({recordedBy: REMOVED_PERSON_NAME}).where(and(chronology, eq(cimaIncidentChronology.recordedByUserId, user.id)));
  await tx.update(cimaIncidentCorrections).set({recordedBy: REMOVED_PERSON_NAME}).where(and(corrections, eq(cimaIncidentCorrections.recordedByUserId, user.id)));
  await tx.update(cimaIncidentNotifications).set({draftedBy: REMOVED_PERSON_NAME}).where(and(notifications, eq(cimaIncidentNotifications.draftedByUserId, user.id)));
  await tx.update(cimaIncidentNotifications).set({approvedBy: REMOVED_PERSON_NAME}).where(and(notifications, eq(cimaIncidentNotifications.approvedByUserId, user.id)));
  await tx.update(cimaIncidentNotifications).set({sentRecordedBy: REMOVED_PERSON_NAME}).where(and(notifications, eq(cimaIncidentNotifications.sentRecordedByUserId, user.id)));
  // [95] Who added, reviewed or held evidence, set a retention period, wrote a finding's rationale, closed it or recorded a retest.
  const items = eq(evidenceItems.workspaceId, workspaceId);
  const versions = eq(evidenceVersions.workspaceId, workspaceId);
  const finding = eq(findings.workspaceId, workspaceId);
  await tx.update(evidenceVersions).set({addedByName: REMOVED_PERSON_NAME}).where(and(versions, eq(evidenceVersions.addedByUserId, user.id)));
  await tx.update(evidenceVersions).set({reviewedByName: REMOVED_PERSON_NAME}).where(and(versions, eq(evidenceVersions.reviewedByUserId, user.id)));
  await tx.update(evidenceItems).set({legalHoldByName: REMOVED_PERSON_NAME}).where(and(items, eq(evidenceItems.legalHoldByUserId, user.id)));
  await tx.update(evidenceRetention).set({setByName: REMOVED_PERSON_NAME}).where(and(eq(evidenceRetention.workspaceId, workspaceId), eq(evidenceRetention.setByUserId, user.id)));
  await tx.update(findings).set({rationaleByName: REMOVED_PERSON_NAME}).where(and(finding, eq(findings.rationaleByUserId, user.id)));
  await tx.update(findings).set({closedByName: REMOVED_PERSON_NAME}).where(and(finding, eq(findings.closedByUserId, user.id)));
  await tx.update(findingRetests).set({recordedByName: REMOVED_PERSON_NAME}).where(and(eq(findingRetests.workspaceId, workspaceId), eq(findingRetests.recordedByUserId, user.id)));
  // [99] Risk approvals and due diligence exceptions.
  const risks = eq(cimaRisks.workspaceId, workspaceId);
  const exceptions = eq(cimaDueDiligenceExceptions.workspaceId, workspaceId);
  await tx.update(cimaRisks).set({approvedByName: REMOVED_PERSON_NAME}).where(and(risks, eq(cimaRisks.approvedByUserId, user.id)));
  await tx.update(cimaDueDiligenceExceptions).set({requestedByName: REMOVED_PERSON_NAME}).where(and(exceptions, eq(cimaDueDiligenceExceptions.requestedByUserId, user.id)));
  await tx.update(cimaDueDiligenceExceptions).set({approvedByName: REMOVED_PERSON_NAME}).where(and(exceptions, eq(cimaDueDiligenceExceptions.approvedByUserId, user.id)));
  // [98] Contract versions and clause readings.
  await tx.update(cimaAgreementVersions).set({createdBy: REMOVED_PERSON_NAME}).where(and(eq(cimaAgreementVersions.workspaceId, workspaceId), eq(cimaAgreementVersions.createdByUserId, user.id)));
  const clauses = eq(cimaAgreementClauses.workspaceId, workspaceId);
  await tx.update(cimaAgreementClauses).set({recordedBy: REMOVED_PERSON_NAME}).where(and(clauses, eq(cimaAgreementClauses.recordedByUserId, user.id)));
  await tx.update(cimaAgreementClauses).set({approvedBy: REMOVED_PERSON_NAME}).where(and(clauses, eq(cimaAgreementClauses.approvedByUserId, user.id)));
  // [101] Who approved a schedule; started, submitted or approved an assessment; attested a control; recorded a board decision; completed or verified an action.
  await tx.update(cimaAssessmentSchedules).set({approvedByName: REMOVED_PERSON_NAME}).where(and(eq(cimaAssessmentSchedules.workspaceId, workspaceId), eq(cimaAssessmentSchedules.approvedByUserId, user.id)));
  const assessments = eq(cimaAssessments.workspaceId, workspaceId);
  await tx.update(cimaAssessments).set({startedByName: REMOVED_PERSON_NAME}).where(and(assessments, eq(cimaAssessments.startedByUserId, user.id)));
  await tx.update(cimaAssessments).set({submittedByName: REMOVED_PERSON_NAME}).where(and(assessments, eq(cimaAssessments.submittedByUserId, user.id)));
  await tx.update(cimaAssessments).set({approvedByName: REMOVED_PERSON_NAME}).where(and(assessments, eq(cimaAssessments.approvedByUserId, user.id)));
  await tx.update(cimaAssessmentAttestations).set({attestedByName: REMOVED_PERSON_NAME}).where(and(eq(cimaAssessmentAttestations.workspaceId, workspaceId), eq(cimaAssessmentAttestations.attestedByUserId, user.id)));
  await tx.update(cimaBoardDecisions).set({recordedByName: REMOVED_PERSON_NAME}).where(and(eq(cimaBoardDecisions.workspaceId, workspaceId), eq(cimaBoardDecisions.recordedByUserId, user.id)));
  const actions = eq(cimaBoardActions.workspaceId, workspaceId);
  await tx.update(cimaBoardActions).set({completedByName: REMOVED_PERSON_NAME}).where(and(actions, eq(cimaBoardActions.completedByUserId, user.id)));
  await tx.update(cimaBoardActions).set({verifiedByName: REMOVED_PERSON_NAME}).where(and(actions, eq(cimaBoardActions.verifiedByUserId, user.id)));
  // [104] Who recorded a recovery exercise's result or completed an exit task.
  await tx.update(recoveryExercises).set({recordedByName: REMOVED_PERSON_NAME}).where(and(eq(recoveryExercises.workspaceId, workspaceId), eq(recoveryExercises.recordedByUserId, user.id)));
  await tx.update(exitTasks).set({doneByName: REMOVED_PERSON_NAME}).where(and(eq(exitTasks.workspaceId, workspaceId), eq(exitTasks.doneByUserId, user.id)));
  // [103] Who set or approved a task's policy cadence, and who imported an outside result.
  const tasks = eq(securityTasks.workspaceId, workspaceId);
  await tx.update(securityTasks).set({cadenceSetByName: REMOVED_PERSON_NAME}).where(and(tasks, eq(securityTasks.cadenceSetByUserId, user.id)));
  await tx.update(securityTasks).set({cadenceApprovedByName: REMOVED_PERSON_NAME}).where(and(tasks, eq(securityTasks.cadenceApprovedByUserId, user.id)));
  await tx.update(securityResults).set({importedByName: REMOVED_PERSON_NAME}).where(and(eq(securityResults.workspaceId, workspaceId), eq(securityResults.importedByUserId, user.id)));
  // [129] Who marked an advisory Not affected on a package version.
  await tx.update(dependencyNotAffected).set({decidedByName: REMOVED_PERSON_NAME}).where(and(eq(dependencyNotAffected.workspaceId, workspaceId), eq(dependencyNotAffected.decidedByUserId, user.id)));
  // [130] AC8: and on an indirect package's version.
  await tx.update(indirectNotAffected).set({decidedByName: REMOVED_PERSON_NAME}).where(and(eq(indirectNotAffected.workspaceId, workspaceId), eq(indirectNotAffected.decidedByUserId, user.id)));
}

export type RetentionResult = {before: string; alertDeliveries: number; digestDeliveries: number; calendarReminders: number};

/**
 * Removes alert and digest deliveries, and [102] CIMA calendar reminders, created before the retention period; nothing
 * else. Safe to repeat. A calendar reminder goes only once its task is closed or already escalated, so an open task's
 * log is never emptied and an overdue task is never escalated a second time.
 */
export async function applyRetention(db: AppDatabase, workspaceId: string, now = new Date()): Promise<RetentionResult> {
  // The same calendar day that many years back, or the month's last day when it has no such day (29 Feb to 28 Feb).
  const year = now.getUTCFullYear() - DELIVERY_RETENTION_YEARS;
  const lastDay = new Date(Date.UTC(year, now.getUTCMonth() + 1, 0)).getUTCDate();
  const before = new Date(now);
  before.setUTCFullYear(year, now.getUTCMonth(), Math.min(now.getUTCDate(), lastDay));
  const alerts = await db
    .delete(alertDeliveries)
    .where(and(eq(alertDeliveries.workspaceId, workspaceId), lt(alertDeliveries.createdAt, before)))
    .returning({id: alertDeliveries.id});
  const digests = await db
    .delete(digestDeliveries)
    .where(and(eq(digestDeliveries.workspaceId, workspaceId), lt(digestDeliveries.createdAt, before)))
    .returning({id: digestDeliveries.id});
  const finishedTasks = db
    .select({id: cimaCalendarTasks.id})
    .from(cimaCalendarTasks)
    .where(and(eq(cimaCalendarTasks.workspaceId, workspaceId), or(isNotNull(cimaCalendarTasks.closedAt), isNotNull(cimaCalendarTasks.escalatedAt))));
  const reminders = await db
    .delete(cimaCalendarReminders)
    .where(and(eq(cimaCalendarReminders.workspaceId, workspaceId), lt(cimaCalendarReminders.createdAt, before), inArray(cimaCalendarReminders.taskId, finishedTasks)))
    .returning({id: cimaCalendarReminders.id});
  return {before: before.toISOString(), alertDeliveries: alerts.length, digestDeliveries: digests.length, calendarReminders: reminders.length};
}
