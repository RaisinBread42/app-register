import {and, asc, desc, eq, inArray, lte, sql} from 'drizzle-orm';
import {
  ALERT_RECIPIENTS_MAX,
  AUDIT_ACTION,
  CHANGE_KIND,
  ENTRA_SIGN_IN_WINDOW_DAYS,
  type ChangeKind,
  PROPOSAL_KIND,
  DIGEST_CHANGES_PER_APP,
  AUDIT_SUBJECT,
  DELIVERY_ERROR_MAX_LENGTH,
  DELIVERY_MAX_ATTEMPTS,
  DELIVERY_RETRY_BASE_MINUTES,
  DELIVERY_STALE_MINUTES,
  DELIVERY_STATUS,
  DIGEST_DEADLINE_WINDOWS_DAYS,
  DIGEST_WEEK_DAYS,
  EMAIL_PROVIDER,
  MATCH_STATUS,
  OPEN_MATCH_STATUSES,
  PERSON_STATUS,
  PRODUCT_NAME,
  ROUTES,
  SETTING_SWITCH,
  type DeliveryStatus,
  type EmailProvider,
  type MatchStatus,
  type NoticeSeverity,
} from '@/lib/constants';
import {canonicalTimeZone, daysBetween, todayIn} from '@/lib/contract-dates';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appNoticeMatches, auditEvents, digestDeliveries, digestRecipients, notices, people, workspaces} from '@/lib/db/schema';
import {addDaysIso} from '@/lib/notice-alerts';
import {NOTICE_SEVERITY_LABEL, indirectChangeWords} from '@/lib/ui/copy';
import {staleSources} from '@/lib/ui/freshness';
import {formatDate} from '@/lib/ui/register-view';
import {SYSTEM_ACTOR, actorColumns, type Actor} from './actor';
import {listActiveApps, type AppView} from './apps';
import {factsBetween, openProposalsFor} from './change-log';
import {errorCode, ValidationError} from './errors';
import {listMonitoringSources, type MonitoringSource} from './monitoring-sources';
import type {SendOptions} from './notice-alert-send';
import {assertActivePeople} from './people';
import {hasDemoData} from './workspaces';

/**
 * [40] The weekly digest (spec §3 P1, §10 item 30): one email per recipient about their own applications (those they
 * own or back up) only: notices first seen that week, or back in the queue that week, and still open; notice deadlines
 * and renewals in the next 30, 60 and 90 days (counted in each contract's time zone); sources out of date that their
 * applications rely on; and what was handled that week. No generic news.
 *
 * Weeks run Monday to Sunday in the workspace's digest time zone (UTC unless changed). A run (the daily job) sends the
 * digest of the last complete week: the first run on or after Monday 00:00 there sends it, and later runs that week
 * find it already sent, since the key (person, week) is unique. A recipient with nothing to report gets no email unless
 * the workspace asks for empty digests too. A failed send is retried after 1, 2, 4 and 8 hours within that week; a
 * claim no run finished is interrupted and never resent on its own (it may have gone out). Nothing is sent while
 * sending is off or while the workspace holds demo data ([38]). A dry run lists what the next run would send.
 */

export type DigestSettings = {isSendingEnabled: boolean; isSentWhenEmpty: boolean; timeZone: string; recipientIds: string[]};

/** The week a digest covers: Monday and Sunday, as dates in the digest time zone. */
export type DigestWeek = {start: string; end: string};

type DigestNotice = {title: string; severity: NoticeSeverity; appName: string};
type DigestDate = {date: string; appName: string; what: string; withinDays: number};
/** [85] One line of "New this week": a proposal to decide, or what changed on one application. */
type DigestChange = {appName: string; text: string};

/** Everything one recipient's digest says. */
export type DigestContent = {
  week: DigestWeek;
  timeZone: string;
  newNotices: DigestNotice[];
  deadlines: DigestDate[];
  staleSources: {name: string; appNames: string[]}[];
  handled: DigestNotice[];
  /** [85] Proposals waiting for a decision, then what the sync engine recorded that week, one line per application. */
  newThisWeek: DigestChange[];
};

export type DigestPlanRow = {personId: string; name: string; itemCount: number; willSend: boolean; note: string};
export type DigestDryRun = {week: DigestWeek; plan: DigestPlanRow[]};
export type DigestRunResult = {isSendingEnabled: boolean; week: DigestWeek | null; sent: number; skipped: number; failed: number; interrupted: number};
export type DigestDeliveryView = {id: string; recipient: string; weekStart: string; status: DeliveryStatus; itemCount: number; attempts: number; lastError: string | null; sentAt: Date | null; provider: EmailProvider | null};

const MINUTE_MS = 60_000;
const DELIVERIES_SHOWN = 20;
const NOTHING_NEW = 'Not sent: nothing new for their applications this week';
const INTERRUPTED = 'Interrupted while sending: it may or may not have gone out';
/** Wide enough in UTC to hold any zone's week; each row is then checked against the zone's own dates. */
const ZONE_MARGIN_DAYS = 2;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The last complete Monday-to-Sunday week before `now`, in `timeZone`. */
export function digestWeek(now: Date, timeZone: string): DigestWeek {
  const today = todayIn(timeZone, now);
  const daysSinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + DIGEST_WEEK_DAYS - 1) % DIGEST_WEEK_DAYS;
  const start = addDaysIso(today, -daysSinceMonday - DIGEST_WEEK_DAYS);
  return {start, end: addDaysIso(start, DIGEST_WEEK_DAYS - 1)};
}

/** Whether an instant falls on a day of the week, in the week's time zone. */
const isInWeek = (at: Date | null, week: DigestWeek, timeZone: string) => at !== null && todayIn(timeZone, at) >= week.start && todayIn(timeZone, at) <= week.end;

/** How many things a digest lists. */
export const itemCount = (content: DigestContent) =>
  content.newNotices.length + content.deadlines.length + content.staleSources.length + content.handled.length + content.newThisWeek.length;

/** The digest email for one person: plain text, their applications only, names only. */
/** Line breaks and other control characters in a supplied value: each run becomes one space. */
const LINE_BREAKS_AND_CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;

/**
 * [85] A value people or machines supplied (a name, a title, a package from a deploy report) on one line of the email,
 * so it can never add lines of its own.
 */
export function oneLine(value: string): string {
  return value.replace(LINE_BREAKS_AND_CONTROLS, ' ');
}

export function digestMessage(content: DigestContent, person: {name: string; email: string}, from: string, appUrl?: string) {
  const range = `${formatDate(content.week.start)} to ${formatDate(content.week.end)}`;
  const count = itemCount(content);
  const soon = content.deadlines.filter((item) => item.withinDays === DIGEST_DEADLINE_WINDOWS_DAYS[0]).length;
  const headline = count === 0 ? 'nothing new' : [`${plural(content.newNotices.length, 'new notice')}`, `${plural(soon, 'deadline')} in ${DIGEST_DEADLINE_WINDOWS_DAYS[0]} days`].join(', ');
  const lines = [`Hello ${oneLine(person.name)},`, '', `Your applications in the week of ${range} (${content.timeZone}).`];
  const section = (title: string, items: string[], none: string) => lines.push('', `${title} (${items.length})`, ...(items.length ? items.map((item) => `- ${oneLine(item)}`) : [`- ${none}`]));
  section('New notices, or back in the queue', content.newNotices.map((notice) => `${NOTICE_SEVERITY_LABEL[notice.severity]}: ${notice.title} (${notice.appName})`), 'None this week.');
  let previous = 0;
  for (const days of DIGEST_DEADLINE_WINDOWS_DAYS) {
    const items = content.deadlines.filter((item) => item.withinDays === days).map((item) => `${formatDate(item.date)}: ${item.appName}, ${item.what}`);
    section(previous === 0 ? `Deadlines in the next ${days} days` : `Deadlines in ${previous + 1} to ${days} days`, items, 'None.');
    previous = days;
  }
  section('Sources out of date', content.staleSources.map((source) => `${source.name}: used by ${source.appNames.join(', ')}; their findings may be missing`), 'None: every source answered recently.');
  section('Handled this week', content.handled.map((notice) => `${notice.title} (${notice.appName})`), 'Nothing.');
  section('New this week', content.newThisWeek.map((change) => `${change.appName}: ${change.text}`), 'Nothing new from deploys or sources.');
  if (appUrl) {
    lines.push('', `Open ${PRODUCT_NAME}: ${appUrl.replace(/\/$/, '')}${ROUTES.home}`);
  }
  lines.push('', 'You get this weekly digest because you are on its list in Settings › Notifications. An Admin there can take you off it.');
  return {from, to: [person.email], subject: `${PRODUCT_NAME} weekly digest, ${range}: ${headline}`, text: lines.join('\n')};
}

/** The workspace's digest settings; recipients who have since left are left out. */
export async function getDigestSettings(db: AppDatabase, workspaceId: string): Promise<DigestSettings> {
  const [row] = await db
    .select({isSendingEnabled: workspaces.digestSendingEnabled, isSentWhenEmpty: workspaces.digestWhenEmpty, timeZone: workspaces.digestTimeZone})
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const recipients = await activeRecipients(db, workspaceId);
  return {...row, recipientIds: recipients.map((person) => person.id)};
}

async function activeRecipients(db: AppDatabase, workspaceId: string): Promise<{id: string; name: string; email: string}[]> {
  return db
    .select({id: people.id, name: people.name, email: people.email})
    .from(digestRecipients)
    .innerJoin(people, and(eq(people.id, digestRecipients.personId), eq(people.workspaceId, digestRecipients.workspaceId)))
    .where(and(eq(digestRecipients.workspaceId, workspaceId), eq(people.status, PERSON_STATUS.active)))
    .orderBy(asc(people.name), asc(people.id));
}

function validRecipientIds(value: unknown): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.length > ALERT_RECIPIENTS_MAX || !value.every((id) => typeof id === 'string' && isUuid(id))) {
    throw new ValidationError(`recipientIds: a list of at most ${ALERT_RECIPIENTS_MAX} person ids`);
  }
  return [...new Set(value as string[])];
}

/** Changes who gets the digest, whether it is sent, whether empty weeks are sent, and its time zone; an audit event says what (counts only). */
export async function updateDigestSettings(
  db: AppDatabase,
  workspaceId: string,
  input: {isSendingEnabled?: unknown; isSentWhenEmpty?: unknown; timeZone?: unknown; recipientIds?: unknown},
  actor: Actor = SYSTEM_ACTOR,
): Promise<DigestSettings> {
  for (const key of ['isSendingEnabled', 'isSentWhenEmpty'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') {
      throw new ValidationError(`${key}: true or false`);
    }
  }
  const timeZone = input.timeZone === undefined ? undefined : typeof input.timeZone === 'string' ? canonicalTimeZone(input.timeZone) : null;
  if (timeZone === null) {
    throw new ValidationError('timeZone: an IANA time zone such as Europe/London');
  }
  const recipientIds = validRecipientIds(input.recipientIds);
  return db.transaction(async (tx) => {
    await tx.select({id: workspaces.id}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
    const before = await getDigestSettings(tx, workspaceId);
    if (recipientIds !== undefined) {
      await assertActivePeople(tx, workspaceId, recipientIds);
      await tx.delete(digestRecipients).where(eq(digestRecipients.workspaceId, workspaceId));
      if (recipientIds.length) {
        await tx.insert(digestRecipients).values(recipientIds.map((personId) => ({workspaceId, personId})));
      }
    }
    await tx
      .update(workspaces)
      .set({
        digestSendingEnabled: (input.isSendingEnabled as boolean | undefined) ?? before.isSendingEnabled,
        digestWhenEmpty: (input.isSentWhenEmpty as boolean | undefined) ?? before.isSentWhenEmpty,
        digestTimeZone: timeZone ?? before.timeZone,
      })
      .where(eq(workspaces.id, workspaceId));
    const after = await getDigestSettings(tx, workspaceId);
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      await tx.insert(auditEvents).values({
        id: newId(),
        workspaceId,
        occurredAt: new Date(),
        ...actorColumns(actor),
        action: AUDIT_ACTION.notificationsChanged,
        subjectKind: AUDIT_SUBJECT.workspace,
        subjectId: workspaceId,
        fromValue: before.isSendingEnabled ? SETTING_SWITCH.on : SETTING_SWITCH.off,
        toValue: after.isSendingEnabled ? SETTING_SWITCH.on : SETTING_SWITCH.off,
        note: `Weekly digest ${after.isSendingEnabled ? SETTING_SWITCH.on : SETTING_SWITCH.off}: ${plural(after.recipientIds.length, 'recipient')}, ${after.isSentWhenEmpty ? 'empty weeks sent too' : 'empty weeks not sent'}, weeks in ${after.timeZone}`,
      });
    }
    return after;
  });
}

/** What the workspace's digests draw on this run: the applications, the sources out of date, and the week's notices. */
type RunFacts = {apps: AppView[]; stale: MonitoringSource[]; matches: MatchFact[]; changes: ChangeFact[]; proposals: ProposalFact[]; now: Date};
type ChangeFact = Awaited<ReturnType<typeof factsBetween>>[number];
type ProposalFact = Awaited<ReturnType<typeof openProposalsFor>>[number];
type MatchFact = {noticeId: string; appId: string; title: string; severity: NoticeSeverity; status: MatchStatus; firstSeenAt: Date; statusChangedAt: Date | null; resolvedAt: Date | null};

async function runFacts(db: AppDatabase, workspaceId: string, week: DigestWeek, timeZone: string, now: Date): Promise<RunFacts> {
  const apps = await listActiveApps(db, workspaceId);
  const stale = staleSources(await listMonitoringSources(db, workspaceId), now);
  const from = new Date(`${addDaysIso(week.start, -ZONE_MARGIN_DAYS)}T00:00:00Z`);
  const to = new Date(`${addDaysIso(week.end, ZONE_MARGIN_DAYS)}T00:00:00Z`);
  const matches = apps.length
    ? await db
        .select({
          noticeId: appNoticeMatches.noticeId,
          appId: appNoticeMatches.appId,
          title: notices.title,
          severity: notices.severity,
          status: appNoticeMatches.status,
          firstSeenAt: appNoticeMatches.firstSeenAt,
          statusChangedAt: appNoticeMatches.statusChangedAt,
          resolvedAt: appNoticeMatches.resolvedAt,
        })
        .from(appNoticeMatches)
        .innerJoin(notices, and(eq(notices.id, appNoticeMatches.noticeId), eq(notices.workspaceId, appNoticeMatches.workspaceId)))
        .where(
          and(
            eq(appNoticeMatches.workspaceId, workspaceId),
            inArray(
              appNoticeMatches.appId,
              apps.map((app) => app.id),
            ),
            sql`(${appNoticeMatches.firstSeenAt} >= ${from.toISOString()}::timestamptz and ${appNoticeMatches.firstSeenAt} < ${to.toISOString()}::timestamptz
              or ${appNoticeMatches.statusChangedAt} >= ${from.toISOString()}::timestamptz and ${appNoticeMatches.statusChangedAt} < ${to.toISOString()}::timestamptz)`,
          ),
        )
    : [];
  const appIds = apps.map((app) => app.id);
  const changes = await factsBetween(db, workspaceId, appIds, from, to);
  const proposals = await openProposalsFor(db, workspaceId, appIds);
  return {apps, stale, matches: matches as MatchFact[], changes, proposals, now};
}

/** One line per notice per application, however many of its components matched. */
function oncePerApp(matches: MatchFact[]): MatchFact[] {
  const seen = new Set<string>();
  return matches.filter((match) => !seen.has(`${match.noticeId}:${match.appId}`) && Boolean(seen.add(`${match.noticeId}:${match.appId}`)));
}

/**
 * One person's digest: only the applications they own or back up. A notice counts as new when it was first seen that
 * week, or came back to the queue that week (reopened, or its snooze ended), and is still open (new or in review, not
 * snoozed). Deadline days are counted in each contract's own time zone, as the rest of the register does.
 */
export function digestContent(facts: RunFacts, personId: string, week: DigestWeek, timeZone: string): DigestContent {
  const mine = facts.apps.filter((app) => app.owner.id === personId || app.backupOwner?.id === personId);
  const nameOf = new Map(mine.map((app) => [app.id, app.name]));
  const myMatches = oncePerApp(facts.matches.filter((match) => nameOf.has(match.appId)));
  const asNotice = (match: MatchFact): DigestNotice => ({title: match.title, severity: match.severity, appName: nameOf.get(match.appId)!});
  const isNew = (match: MatchFact) =>
    OPEN_MATCH_STATUSES.includes(match.status) &&
    match.resolvedAt === null &&
    (isInWeek(match.firstSeenAt, week, timeZone) || (match.status === MATCH_STATUS.new && isInWeek(match.statusChangedAt, week, timeZone)));
  const deadlines: DigestDate[] = [];
  const horizon = DIGEST_DEADLINE_WINDOWS_DAYS[DIGEST_DEADLINE_WINDOWS_DAYS.length - 1];
  for (const app of mine) {
    const today = todayIn(app.contract?.timeZone ?? timeZone, facts.now);
    for (const [date, what] of [
      [app.noticeDeadline, 'notice deadline'],
      [app.renewalDate, 'renewal'],
    ] as const) {
      const daysLeft = date ? daysBetween(today, date) : -1;
      if (date && daysLeft >= 0 && daysLeft <= horizon) {
        deadlines.push({date, appName: app.name, what, withinDays: DIGEST_DEADLINE_WINDOWS_DAYS.find((days) => daysLeft <= days)!});
      }
    }
  }
  const myNames = new Set(mine.map((app) => app.name));
  return {
    week,
    timeZone,
    newNotices: myMatches.filter(isNew).map(asNotice),
    deadlines: deadlines.sort((a, b) => a.date.localeCompare(b.date) || a.appName.localeCompare(b.appName)),
    staleSources: facts.stale.map((source) => ({name: source.name, appNames: source.appNames.filter((name) => myNames.has(name))})).filter((source) => source.appNames.length > 0),
    handled: myMatches.filter((match) => match.status === MATCH_STATUS.handled && isInWeek(match.statusChangedAt, week, timeZone)).map(asNotice),
    newThisWeek: [
      ...facts.proposals.filter((proposal) => nameOf.has(proposal.appId) && isInWeek(proposal.proposedAt, week, timeZone)).map((proposal) => ({appName: nameOf.get(proposal.appId)!, text: proposalLine(proposal)})),
      ...mine.flatMap((app) => {
        const changes = facts.changes.filter((change) => change.appId === app.id && isInWeek(change.occurredAt, week, timeZone));
        const text = changes.length ? changesLine(changes) : '';
        return text ? [{appName: app.name, text}] : [];
      }),
    ],
  };
}

/** [85] A proposal to decide, in a few words; [86] an Azure resource names what it is. */
function proposalLine(proposal: ProposalFact): string {
  switch (proposal.kind) {
    case PROPOSAL_KIND.thirdPartyService:
      return `add ${proposal.subjectName} as a third-party service? (${proposal.evidence} arrived; decide in ${PRODUCT_NAME})`;
    case PROPOSAL_KIND.azureEnvironment:
      return `add the Azure ${proposal.subjectDetail} ${proposal.subjectName} as an environment? (decide in ${PRODUCT_NAME})`;
    case PROPOSAL_KIND.azureLink:
      return `link the Azure ${proposal.subjectDetail} ${proposal.subjectName}? (decide in ${PRODUCT_NAME})`;
    case PROPOSAL_KIND.saasApp:
    case PROPOSAL_KIND.repositoryApp:
    case PROPOSAL_KIND.azureApp:
      return `add ${proposal.subjectName} to the register? (decide in ${PRODUCT_NAME})`;
  }
}

/** [85] What changed on one application in the week, in a few words each: "added twilio 5.3.0, xlsx 0.20.3 → 0.20.4". */
function changesLine(changes: ChangeFact[]): string {
  const words = changes.map(changeWords).filter((text) => text !== '');
  const shown = words.slice(0, DIGEST_CHANGES_PER_APP).join(', ');
  return words.length > DIGEST_CHANGES_PER_APP ? `${shown} and ${words.length - DIGEST_CHANGES_PER_APP} more` : shown;
}

/** One change in a few words; a kind this digest does not know says nothing (never a blank item). */
function changeWords(change: ChangeFact): string {
  const kind = change.kind as ChangeKind;
  switch (kind) {
    case CHANGE_KIND.packageAdded:
      return `added ${change.subject} ${change.toValue}`;
    case CHANGE_KIND.packageRemoved:
      return `removed ${change.subject}`;
    case CHANGE_KIND.packageChanged:
      return `${change.subject} ${change.fromValue} → ${change.toValue}`;
    case CHANGE_KIND.noticeResolved:
      return `a notice on ${change.subject} closed by build ${change.buildId}`;
    case CHANGE_KIND.runtimeChanged:
      return `${change.subject} runtime ${change.fromValue} → ${change.toValue}`;
    case CHANGE_KIND.signInPeopleChanged:
      return `people who signed in, last ${ENTRA_SIGN_IN_WINDOW_DAYS} days: ${change.fromValue} → ${change.toValue}`;
    case CHANGE_KIND.indirectPackagesChanged:
      return indirectChangeWords(change.toValue);
    case CHANGE_KIND.advisoryFound:
      return `advisory ${change.toValue} found on ${change.subject} (indirect)`;
    default:
      kind satisfies never;
      return '';
  }
}

/** What the next run would send to whom for the last complete week; sends nothing and records nothing. */
export async function dryRunWeeklyDigests(db: AppDatabase, workspaceId: string, now = new Date()): Promise<DigestDryRun> {
  const settings = await getDigestSettings(db, workspaceId);
  const week = digestWeek(now, settings.timeZone);
  const facts = await runFacts(db, workspaceId, week, settings.timeZone, now);
  const recipients = await activeRecipients(db, workspaceId);
  const done = await db
    .select({personId: digestDeliveries.personId, status: digestDeliveries.status, nextAttemptAt: digestDeliveries.nextAttemptAt})
    .from(digestDeliveries)
    .where(and(eq(digestDeliveries.workspaceId, workspaceId), eq(digestDeliveries.weekStart, week.start)));
  const deliveryOf = new Map(done.map((row) => [row.personId, row]));
  const plan = recipients.map((person): DigestPlanRow => {
    const count = itemCount(digestContent(facts, person.id, week, settings.timeZone));
    const delivery = deliveryOf.get(person.id);
    // The same rule as a run's claim: a failed digest goes again only once its wait is over, and never after its last try.
    if (delivery && (delivery.status !== DELIVERY_STATUS.failed || delivery.nextAttemptAt === null || delivery.nextAttemptAt > now)) {
      const why = delivery.status !== DELIVERY_STATUS.failed ? `Already handled this week (${delivery.status})` : delivery.nextAttemptAt ? 'Failed: tried again after its wait' : 'Failed on every try: not sent again on its own';
      return {personId: person.id, name: person.name, itemCount: count, willSend: false, note: why};
    }
    if (count === 0 && !settings.isSentWhenEmpty) {
      return {personId: person.id, name: person.name, itemCount: 0, willSend: false, note: 'Nothing new for their applications: no email'};
    }
    return {personId: person.id, name: person.name, itemCount: count, willSend: true, note: `${plural(count, 'item')} to report`};
  });
  return {week, plan};
}

/** Claims this week's digest for a person: a new row, or a failed one whose wait is over. Null when another run has it or it is done. */
async function claim(db: AppDatabase, workspaceId: string, personId: string, week: DigestWeek, now: Date): Promise<{id: string; attempts: number} | null> {
  const [created] = await db
    .insert(digestDeliveries)
    .values({id: newId(), workspaceId, personId, weekStart: week.start, status: DELIVERY_STATUS.sending, claimedAt: now, attempts: 1})
    .onConflictDoNothing()
    .returning({id: digestDeliveries.id, attempts: digestDeliveries.attempts});
  if (created) {
    return created;
  }
  const [retried] = await db
    .update(digestDeliveries)
    .set({status: DELIVERY_STATUS.sending, claimedAt: now, attempts: sql`${digestDeliveries.attempts} + 1`})
    .where(
      and(
        eq(digestDeliveries.workspaceId, workspaceId),
        eq(digestDeliveries.personId, personId),
        eq(digestDeliveries.weekStart, week.start),
        eq(digestDeliveries.status, DELIVERY_STATUS.failed),
        lte(digestDeliveries.nextAttemptAt, now),
      ),
    )
    .returning({id: digestDeliveries.id, attempts: digestDeliveries.attempts});
  return retried ?? null;
}

/** The run the daily job calls: sends each recipient the digest of the last complete week, once. */
export async function sendWeeklyDigests(db: AppDatabase, workspaceId: string, options: SendOptions): Promise<DigestRunResult> {
  const now = options.now ?? new Date();
  const settings = await getDigestSettings(db, workspaceId);
  const result: DigestRunResult = {isSendingEnabled: false, week: null, sent: 0, skipped: 0, failed: 0, interrupted: 0};
  if (!settings.isSendingEnabled || (await hasDemoData(db, workspaceId))) {
    return result;
  }
  const from = options.from.trim();
  if (!from) {
    throw new ValidationError('A from-address is required to send the weekly digest');
  }
  const week = digestWeek(now, settings.timeZone);
  const stale = new Date(now.getTime() - DELIVERY_STALE_MINUTES * MINUTE_MS);
  const interrupted = await db
    .update(digestDeliveries)
    .set({status: DELIVERY_STATUS.interrupted, lastError: INTERRUPTED})
    .where(and(eq(digestDeliveries.workspaceId, workspaceId), eq(digestDeliveries.status, DELIVERY_STATUS.sending), lte(digestDeliveries.claimedAt, stale)))
    .returning({id: digestDeliveries.id});
  const facts = await runFacts(db, workspaceId, week, settings.timeZone, now);
  Object.assign(result, {isSendingEnabled: true, week, interrupted: interrupted.length});
  for (const person of await activeRecipients(db, workspaceId)) {
    const claimed = await claim(db, workspaceId, person.id, week, now);
    if (!claimed) {
      continue;
    }
    const mine = (status: DeliveryStatus) => and(eq(digestDeliveries.id, claimed.id), eq(digestDeliveries.status, status));
    const content = digestContent(facts, person.id, week, settings.timeZone);
    const count = itemCount(content);
    if (count === 0 && !settings.isSentWhenEmpty) {
      await db.update(digestDeliveries).set({status: DELIVERY_STATUS.skipped, itemCount: 0, lastError: NOTHING_NEW, nextAttemptAt: null}).where(mine(DELIVERY_STATUS.sending));
      result.skipped += 1;
      continue;
    }
    try {
      await options.email.send(digestMessage(content, person, from, options.appUrl));
    } catch (error: unknown) {
      // The error's name only: a message may quote the recipient's address.
      const name = (error instanceof Error ? error.name : 'Error').slice(0, DELIVERY_ERROR_MAX_LENGTH);
      const wait = DELIVERY_RETRY_BASE_MINUTES * 2 ** (claimed.attempts - 1);
      const nextAttemptAt = claimed.attempts < DELIVERY_MAX_ATTEMPTS ? new Date(now.getTime() + wait * MINUTE_MS) : null;
      await db.update(digestDeliveries).set({status: DELIVERY_STATUS.failed, itemCount: count, lastError: name, nextAttemptAt}).where(mine(DELIVERY_STATUS.sending));
      console.error('weekly digest send failed', {deliveryId: claimed.id, name});
      result.failed += 1;
      continue;
    }
    // Sent: it must never go again. If recording that fails, the claim stays and later reads as interrupted.
    await db
      .update(digestDeliveries)
      .set({status: DELIVERY_STATUS.sent, itemCount: count, sentAt: now, lastError: null, nextAttemptAt: null, provider: options.provider ?? EMAIL_PROVIDER.sink})
      .where(mine(DELIVERY_STATUS.sending))
      .catch((error: unknown) => console.error('weekly digest sent but not recorded', {deliveryId: claimed.id, name: (error as Error | undefined)?.name, code: errorCode(error)}));
    result.sent += 1;
  }
  return result;
}

/** The latest digests, newest first, for Settings › Notifications (names, never addresses). */
export async function listDigestDeliveries(db: AppDatabase, workspaceId: string): Promise<DigestDeliveryView[]> {
  return db
    .select({
      id: digestDeliveries.id,
      recipient: people.name,
      weekStart: digestDeliveries.weekStart,
      status: digestDeliveries.status,
      itemCount: digestDeliveries.itemCount,
      attempts: digestDeliveries.attempts,
      lastError: digestDeliveries.lastError,
      sentAt: digestDeliveries.sentAt,
      provider: digestDeliveries.provider,
    })
    .from(digestDeliveries)
    .innerJoin(people, and(eq(people.id, digestDeliveries.personId), eq(people.workspaceId, digestDeliveries.workspaceId)))
    .where(eq(digestDeliveries.workspaceId, workspaceId))
    .orderBy(desc(digestDeliveries.weekStart), desc(digestDeliveries.createdAt))
    .limit(DELIVERIES_SHOWN);
}
