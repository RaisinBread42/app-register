import {and, asc, count, countDistinct, eq, inArray, isNotNull, isNull, ne, or, sql} from 'drizzle-orm';
import {
  ARRANGEMENT_OPEN_STATUSES,
  OBLIGATION_STATUS,
  AUDIT_ACTION,
  HAND_OVER_ITEM,
  HAND_OVER_ITEMS,
  MATCH_STATUS,
  OWNERSHIP_CHANGE_REASON,
  OWNERSHIP_ROLE,
  PERSON_STATUS,
  type HandOverItem,
  type PersonStatus,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appAccess, appNoticeMatches, apps, auditEvents, cimaAgreementObligations, cimaAgreements, cimaArrangements, cimaProviders, notices, ownershipChanges, people} from '@/lib/db/schema';
import type {Actor} from './actor';
import {activeAccessOf, type AccessView} from './app-access';
import {activeAppsIn} from './app-scope';
import {risksOwnedBy} from './cima-risks';
import {NotFoundError, ValidationError} from './errors';
import {listLegalEntities, type EntityCaller} from './legal-entities';
import {recordAppEvent, recordMatchEvent} from './notice-actions';

/**
 * [79] The leaver hand-over. A person's footprint is every active application they own or back up, their active access
 * and the open notices assigned to them. The checklist hands owner, backup and notices over (per item, or all at once
 * to one person) and tracks access marked removed; it never leaves an app without an owner and never hands anything to
 * someone who has left. Its progress counts the hand-overs it recorded and the access marked removed (audit events and
 * access rows), so nothing extra is stored. Every change is an audit event that names people by id.
 */

export type AppRef = {id: string; name: string};
export type NoticeRef = {matchId: string; noticeId: string; title: string; appId: string; appName: string};
/** [97] An open outsourcing arrangement they are the accountable owner of, on an open (not archived) entity the caller may read. */
export type ArrangementRef = {id: string; entityId: string; providerId: string; providerName: string; service: string};
/** [99] A CIMA risk they are the accountable owner of, on an entity the caller may read. */
export type RiskRef = {id: string; entityId: string; title: string};
/** [98] A contract agreement they are the accountable owner of, and an open contract obligation they own, on an open entity the caller may read. */
export type AgreementRef = {id: string; entityId: string; title: string; providerName: string};
export type ObligationRef = {id: string; entityId: string; agreementId: string; description: string; dueOn: string};

/** Who is looking: CIMA arrangements are listed only on the entities they may read. Nobody by default. */
const NO_ENTITY_CALLER: EntityCaller = {userId: null, isTenantAdmin: false};

export type PersonFootprint = {
  person: {id: string; name: string; status: PersonStatus; leftOn: string | null};
  owns: AppRef[];
  backs: AppRef[];
  access: AccessView[];
  notices: NoticeRef[];
  /** [97] Changed on the arrangement itself (Governance › CIMA › Providers), not by the hand-over. */
  arrangements: ArrangementRef[];
  /** [99] Changed on the risk itself (Governance › CIMA › Risks), not by the hand-over. */
  risks: RiskRef[];
  /** [98] Changed on the agreement itself (Governance › CIMA › Contracts), not by the hand-over. */
  agreements: AgreementRef[];
  obligations: ObligationRef[];
  /** Items handed over by the leaver hand-over or marked removed (`done`), out of those plus what is still open (`total`). */
  progress: {done: number; total: number};
};

/** One leaver with what is still theirs to hand over or remove: names and counts only, never an email. */
export type LeaverSummary = {id: string; name: string; leftOn: string; owns: number; backs: number; activeAccess: number; openNotices: number; arrangements: number; risks: number; agreements: number; obligations: number};

export type HandOverInput = {toPersonId?: unknown; items?: unknown};

const HAND_OVER_NOTE = 'Leaver hand-over';

/** The refusal for an item that is not the leaver's any more (another Admin handed it over, or it was closed). */
const noLongerTheirs = (kind: string) => new ValidationError(`That ${kind.replace('_', ' ')} is no longer theirs to hand over: reload the checklist`);

async function findPerson(db: AppDatabase, workspaceId: string, personId: string) {
  const [person] = isUuid(personId)
    ? await db
        .select({id: people.id, name: people.name, status: people.status, leftOn: people.leftOn})
        .from(people)
        .where(and(eq(people.workspaceId, workspaceId), eq(people.id, personId)))
    : [];
  if (!person) {
    throw new NotFoundError('Person not found');
  }
  return {...person, status: person.status as PersonStatus};
}

/** The open notices on active apps assigned to the person: not handled, still reported. */
function openAssignedTo(workspaceId: string, personId: string) {
  return and(
    eq(appNoticeMatches.workspaceId, workspaceId),
    eq(appNoticeMatches.assigneeId, personId),
    isNull(appNoticeMatches.resolvedAt),
    ne(appNoticeMatches.status, MATCH_STATUS.handled),
    isNull(apps.archivedAt),
  );
}

async function openNotices(db: AppDatabase, workspaceId: string, personId: string): Promise<NoticeRef[]> {
  return db
    .select({matchId: appNoticeMatches.id, noticeId: notices.id, title: notices.title, appId: apps.id, appName: apps.name})
    .from(appNoticeMatches)
    .innerJoin(notices, eq(notices.id, appNoticeMatches.noticeId))
    .innerJoin(apps, eq(apps.id, appNoticeMatches.appId))
    .where(openAssignedTo(workspaceId, personId))
    .orderBy(asc(apps.name), asc(notices.title));
}

/**
 * How many items are done: the person's roles and notices handed over by the leaver hand-over (its note says so), and
 * their access marked removed, whenever that happened. An owner change made some other way does not count.
 */
async function doneItems(db: AppDatabase, workspaceId: string, personId: string): Promise<number> {
  const [moved] = await db
    .select({n: countDistinct(sql`(${auditEvents.action}, ${auditEvents.subjectId})`)})
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        inArray(auditEvents.action, [AUDIT_ACTION.appOwnerChanged, AUDIT_ACTION.appBackupOwnerChanged, AUDIT_ACTION.noticeAssigned]),
        eq(auditEvents.fromValue, personId),
        eq(auditEvents.note, HAND_OVER_NOTE),
      ),
    );
  const [removed] = await db
    .select({n: count()})
    .from(appAccess)
    .where(and(eq(appAccess.workspaceId, workspaceId), eq(appAccess.personId, personId), isNotNull(appAccess.removedAt)));
  return moved.n + removed.n;
}

/**
 * [97][98] The entities the caller may read that are not archived. An archived entity's records can no longer change,
 * so its items are left off a leaver's checklist: otherwise the checklist could never finish.
 */
async function openEntityIds(db: AppDatabase, workspaceId: string, caller: EntityCaller): Promise<string[]> {
  return (await listLegalEntities(db, workspaceId, caller)).filter((entity) => entity.archivedAt === null).map((entity) => entity.id);
}

/** [99] The risks the people own, on the open entities the caller may read. */
async function ownedRisks(db: AppDatabase, workspaceId: string, personIds: string[], caller: EntityCaller) {
  return risksOwnedBy(db, workspaceId, personIds, await openEntityIds(db, workspaceId, caller));
}

/** [97] The open arrangements the people own, on the open entities the caller may read. */
async function ownedArrangements(db: AppDatabase, workspaceId: string, personIds: string[], caller: EntityCaller) {
  const entityIds = await openEntityIds(db, workspaceId, caller);
  if (entityIds.length === 0 || personIds.length === 0) {
    return [];
  }
  return db
    .select({id: cimaArrangements.id, ownerId: cimaArrangements.ownerId, entityId: cimaArrangements.entityId, providerId: cimaArrangements.providerId, providerName: cimaProviders.legalName, service: cimaArrangements.service})
    .from(cimaArrangements)
    .innerJoin(cimaProviders, eq(cimaProviders.id, cimaArrangements.providerId))
    .where(
      and(
        eq(cimaArrangements.workspaceId, workspaceId),
        inArray(cimaArrangements.ownerId, personIds),
        inArray(cimaArrangements.entityId, entityIds),
        inArray(cimaArrangements.status, [...ARRANGEMENT_OPEN_STATUSES]),
      ),
    )
    .orderBy(asc(cimaProviders.legalName), asc(cimaArrangements.service));
}

/** [98] The agreements and open obligations the people own, on the open entities the caller may read. */
async function ownedContractItems(db: AppDatabase, workspaceId: string, personIds: string[], caller: EntityCaller) {
  const entityIds = await openEntityIds(db, workspaceId, caller);
  if (entityIds.length === 0 || personIds.length === 0) {
    return {agreements: [], obligations: []};
  }
  const [agreements, obligations] = await Promise.all([
    db
      .select({id: cimaAgreements.id, ownerId: cimaAgreements.ownerId, entityId: cimaAgreements.entityId, title: cimaAgreements.title, providerName: cimaProviders.legalName})
      .from(cimaAgreements)
      .innerJoin(cimaProviders, eq(cimaProviders.id, cimaAgreements.providerId))
      .where(and(eq(cimaAgreements.workspaceId, workspaceId), inArray(cimaAgreements.ownerId, personIds), inArray(cimaAgreements.entityId, entityIds)))
      .orderBy(asc(cimaProviders.legalName), asc(cimaAgreements.title)),
    db
      .select({
        id: cimaAgreementObligations.id,
        ownerId: cimaAgreementObligations.ownerId,
        entityId: cimaAgreementObligations.entityId,
        agreementId: cimaAgreementObligations.agreementId,
        description: cimaAgreementObligations.description,
        dueOn: cimaAgreementObligations.dueOn,
      })
      .from(cimaAgreementObligations)
      .where(
        and(
          eq(cimaAgreementObligations.workspaceId, workspaceId),
          inArray(cimaAgreementObligations.ownerId, personIds),
          inArray(cimaAgreementObligations.entityId, entityIds),
          eq(cimaAgreementObligations.status, OBLIGATION_STATUS.open),
        ),
      )
      .orderBy(asc(cimaAgreementObligations.dueOn)),
  ]);
  return {agreements, obligations};
}

/**
 * Every active app the person owns or backs up, their active access, their open notices and ([97]) the open outsourcing
 * arrangements and ([98]) contract agreements and open obligations they own on open entities the caller may read, with the checklist's progress.
 */
export async function personFootprint(db: AppDatabase, workspaceId: string, personId: string, caller = NO_ENTITY_CALLER): Promise<PersonFootprint> {
  const person = await findPerson(db, workspaceId, personId);
  const held = await db
    .select({id: apps.id, name: apps.name, ownerId: apps.ownerId})
    .from(apps)
    .where(and(activeAppsIn(workspaceId), or(eq(apps.ownerId, person.id), eq(apps.backupOwnerId, person.id))))
    .orderBy(asc(apps.name));
  const owns = held.filter((app) => app.ownerId === person.id).map(({id, name}) => ({id, name}));
  const backs = held.filter((app) => app.ownerId !== person.id).map(({id, name}) => ({id, name}));
  const access = await activeAccessOf(db, workspaceId, person.id);
  const assigned = await openNotices(db, workspaceId, person.id);
  const arrangements = (await ownedArrangements(db, workspaceId, [person.id], caller)).map(({id, entityId, providerId, providerName, service}) => ({id, entityId, providerId, providerName, service}));
  const risks = (await ownedRisks(db, workspaceId, [person.id], caller)).map(({id, entityId, title}) => ({id, entityId, title}));
  const contractItems = await ownedContractItems(db, workspaceId, [person.id], caller);
  const agreements = contractItems.agreements.map(({id, entityId, title, providerName}) => ({id, entityId, title, providerName}));
  const obligations = contractItems.obligations.map(({id, entityId, agreementId, description, dueOn}) => ({id, entityId, agreementId, description, dueOn}));
  const open = owns.length + backs.length + access.length + assigned.length + arrangements.length + risks.length + agreements.length + obligations.length;
  const done = await doneItems(db, workspaceId, person.id);
  return {person, owns, backs, access, notices: assigned, arrangements, risks, agreements, obligations, progress: {done, total: done + open}};
}

/** People who left and still own, back up, have access, have open notices, or own ([97]) open arrangements or ([98]) agreements or open obligations the caller may read. */
export async function listLeavers(db: AppDatabase, workspaceId: string, caller = NO_ENTITY_CALLER): Promise<LeaverSummary[]> {
  const leavers = await db
    .select({id: people.id, name: people.name, leftOn: people.leftOn})
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.status, PERSON_STATUS.left)))
    .orderBy(asc(people.name));
  if (leavers.length === 0) {
    return [];
  }
  const ids = leavers.map((leaver) => leaver.id);
  const owners = await db.select({id: apps.ownerId, n: count()}).from(apps).where(and(activeAppsIn(workspaceId), inArray(apps.ownerId, ids))).groupBy(apps.ownerId);
  const backups = await db.select({id: apps.backupOwnerId, n: count()}).from(apps).where(and(activeAppsIn(workspaceId), inArray(apps.backupOwnerId, ids))).groupBy(apps.backupOwnerId);
  const access = await db
    .select({id: appAccess.personId, n: count()})
    .from(appAccess)
    .where(and(eq(appAccess.workspaceId, workspaceId), isNull(appAccess.removedAt), inArray(appAccess.personId, ids)))
    .groupBy(appAccess.personId);
  const assigned = await db
    .select({id: appNoticeMatches.assigneeId, n: count()})
    .from(appNoticeMatches)
    .innerJoin(apps, eq(apps.id, appNoticeMatches.appId))
    .where(and(eq(appNoticeMatches.workspaceId, workspaceId), inArray(appNoticeMatches.assigneeId, ids), isNull(appNoticeMatches.resolvedAt), ne(appNoticeMatches.status, MATCH_STATUS.handled), isNull(apps.archivedAt)))
    .groupBy(appNoticeMatches.assigneeId);
  const owned = await ownedArrangements(db, workspaceId, ids, caller);
  const ownedRiskRows = await ownedRisks(db, workspaceId, ids, caller);
  const contractItems = await ownedContractItems(db, workspaceId, ids, caller);
  const countOf = (rows: {id: string | null; n: number}[], id: string) => rows.find((row) => row.id === id)?.n ?? 0;
  return leavers
    .map((leaver) => ({
      id: leaver.id,
      name: leaver.name,
      leftOn: leaver.leftOn ?? '',
      owns: countOf(owners, leaver.id),
      backs: countOf(backups, leaver.id),
      activeAccess: countOf(access, leaver.id),
      openNotices: countOf(assigned, leaver.id),
      arrangements: owned.filter((arrangement) => arrangement.ownerId === leaver.id).length,
      risks: ownedRiskRows.filter((risk) => risk.ownerId === leaver.id).length,
      agreements: contractItems.agreements.filter((agreement) => agreement.ownerId === leaver.id).length,
      obligations: contractItems.obligations.filter((obligation) => obligation.ownerId === leaver.id).length,
    }))
    .filter((leaver) => leaver.owns + leaver.backs + leaver.activeAccess + leaver.openNotices + leaver.arrangements + leaver.risks + leaver.agreements + leaver.obligations > 0);
}

/** The items to hand over: every one still theirs when none are named, else each named one (a 400 for one no longer theirs). */
function chosenItems(input: unknown, footprint: PersonFootprint): {kind: HandOverItem; id: string}[] {
  const all = [
    ...footprint.owns.map((app) => ({kind: HAND_OVER_ITEM.owner, id: app.id})),
    ...footprint.backs.map((app) => ({kind: HAND_OVER_ITEM.backupOwner, id: app.id})),
    ...footprint.notices.map((notice) => ({kind: HAND_OVER_ITEM.notice, id: notice.matchId})),
  ];
  if (input === undefined || input === null) {
    return all;
  }
  if (!Array.isArray(input) || input.length === 0) {
    throw new ValidationError('items must be a list of {kind, id}, or left out to hand everything over');
  }
  return input.map((item: {kind?: unknown; id?: unknown}) => {
    if (!(HAND_OVER_ITEMS as readonly unknown[]).includes(item?.kind)) {
      throw new ValidationError(`Each item's kind must be one of: ${HAND_OVER_ITEMS.join(', ')}`);
    }
    const found = all.find((candidate) => candidate.kind === item.kind && candidate.id === item.id);
    if (!found) {
      throw noLongerTheirs(String(item.kind));
    }
    return found;
  });
}

/** The person things are handed to: active, in this workspace, and not the person handing over. Held until the change commits. */
async function activeRecipient(tx: AppDatabase, workspaceId: string, fromId: string, toPersonId: unknown): Promise<string> {
  const [to] =
    typeof toPersonId === 'string' && isUuid(toPersonId)
      ? await tx.select({id: people.id, name: people.name, status: people.status}).from(people).where(and(eq(people.workspaceId, workspaceId), eq(people.id, toPersonId))).for('share')
      : [];
  if (!to) {
    throw new ValidationError('toPersonId must be a person of this workspace');
  }
  if (to.id === fromId) {
    throw new ValidationError('Hand over to someone else');
  }
  if (to.status !== PERSON_STATUS.active) {
    throw new ValidationError(`${to.name} has left too: choose someone active`);
  }
  return to.id;
}

/** Moves the owner or backup role on one app from the leaver to `toId`; the owner can never also be the backup. */
async function handOverRole(tx: AppDatabase, workspaceId: string, appId: string, role: HandOverItem, fromId: string, toId: string, actor: Actor) {
  const [app] = await tx
    .select({ownerId: apps.ownerId, backupOwnerId: apps.backupOwnerId, archivedAt: apps.archivedAt})
    .from(apps)
    .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)))
    .for('update');
  if (app.archivedAt) {
    throw new ValidationError('This application was archived: reload the checklist');
  }
  const isOwner = role === HAND_OVER_ITEM.owner;
  // Checked again under the lock: another Admin may have handed it over since the footprint was read.
  if ((isOwner ? app.ownerId : app.backupOwnerId) !== fromId) {
    throw noLongerTheirs(role);
  }
  // The new owner who was the backup leaves the backup empty; a backup handed to the owner leaves it empty too.
  const next = isOwner
    ? {ownerId: toId, backupOwnerId: app.backupOwnerId === toId ? null : app.backupOwnerId}
    : {ownerId: app.ownerId, backupOwnerId: app.ownerId === toId ? null : toId};
  await tx.update(apps).set(next).where(eq(apps.id, appId));
  const changes = [
    {action: AUDIT_ACTION.appOwnerChanged, role: OWNERSHIP_ROLE.owner, fromValue: app.ownerId, toValue: next.ownerId},
    {action: AUDIT_ACTION.appBackupOwnerChanged, role: OWNERSHIP_ROLE.backupOwner, fromValue: app.backupOwnerId, toValue: next.backupOwnerId},
  ];
  for (const change of changes.filter(({fromValue, toValue}) => fromValue !== toValue)) {
    await recordAppEvent(tx, workspaceId, appId, {action: change.action, actor, fromValue: change.fromValue, toValue: change.toValue, note: HAND_OVER_NOTE});
    if (change.fromValue === fromId && change.toValue) {
      await tx.insert(ownershipChanges).values({id: newId(), workspaceId, appId, role: change.role, fromPersonId: fromId, toPersonId: change.toValue, reason: OWNERSHIP_CHANGE_REASON.leaver});
    }
  }
}

async function handOverNotice(tx: AppDatabase, workspaceId: string, matchId: string, fromId: string, toId: string, actor: Actor) {
  const [match] = await tx.select().from(appNoticeMatches).where(and(eq(appNoticeMatches.workspaceId, workspaceId), eq(appNoticeMatches.id, matchId))).for('update');
  // Checked again under the lock: still assigned to the leaver, and still open.
  if (match.assigneeId !== fromId || match.resolvedAt !== null || match.status === MATCH_STATUS.handled) {
    throw noLongerTheirs(HAND_OVER_ITEM.notice);
  }
  await tx.update(appNoticeMatches).set({assigneeId: toId}).where(eq(appNoticeMatches.id, match.id));
  await recordMatchEvent(tx, workspaceId, match, {action: AUDIT_ACTION.noticeAssigned, actor, fromValue: match.assigneeId, toValue: toId, snoozedUntil: null, note: HAND_OVER_NOTE, now: new Date()});
}

/**
 * Hands the leaver's apps (as owner or backup) and open notices to one active person: the items named, or all of them.
 * Each change records an ownership change or a reassignment and an audit event. Answers with the footprint as it is now.
 */
export async function handOver(db: AppDatabase, workspaceId: string, personId: string, input: HandOverInput, actor: Actor, caller = NO_ENTITY_CALLER): Promise<PersonFootprint> {
  await db.transaction(async (tx) => {
    const footprint = await personFootprint(tx, workspaceId, personId);
    const toId = await activeRecipient(tx, workspaceId, footprint.person.id, input.toPersonId);
    const items = chosenItems(input.items, footprint);
    if (items.length === 0) {
      throw new ValidationError('Nothing is left to hand over');
    }
    for (const item of items) {
      if (item.kind === HAND_OVER_ITEM.notice) {
        await handOverNotice(tx, workspaceId, item.id, footprint.person.id, toId, actor);
      } else {
        await handOverRole(tx, workspaceId, item.id, item.kind, footprint.person.id, toId, actor);
      }
    }
  });
  return personFootprint(db, workspaceId, personId, caller);
}
