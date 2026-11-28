import {and, eq, inArray, isNull, ne} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  ENTERED_NOTICE_APPS_MAX,
  ENTERED_NOTICE_CATEGORIES,
  ENTERED_NOTICE_COMPONENT,
  ENTERED_NOTICE_SEVERITIES,
  ENTERED_NOTICE_URL_MAX_LENGTH,
  MATCH_CONFIDENCE,
  MATCH_STATUS,
  NOTICE_ORIGIN,
  NOTICE_SOURCE,
  NOTICE_SUMMARY_MAX_LENGTH,
  NOTICE_TITLE_MAX_LENGTH,
  type AuditAction,
  type EnteredNoticeCategory,
  type EnteredNoticeSeverity,
  type NoticeSeverity,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appNoticeMatches, apps, notices} from '@/lib/db/schema';
import type {Actor} from './actor';
import {activeAppsIn} from './app-scope';
import type {EnteredNoticeFacts} from './entered-health';
import {NotFoundError, ValidationError} from './errors';
import {recordMatchEvent} from './notice-actions';
import {SOURCE_NAME} from './notices';
import {recordDriftBeforeEdit} from './score-history';
import {atMost, optionalDate, optionalHttpsUrl, requiredText} from './validation';

/**
 * [36] Licensing and pricing notices a person enters (spec §3 P0, §9). No free public source
 * reports these changes, so they are recorded by hand, labelled "Entered by a person", and
 * linked to the apps they concern. From there they go through the inbox, the actions and the
 * audit trail like any other notice. No check ever resolves one: it counts towards the app's
 * licence or pricing score until it is marked handled for that app.
 */

export type EnteredNoticeInput = {
  category?: unknown;
  severity?: unknown;
  title?: unknown;
  summary?: unknown;
  effectiveOn?: unknown;
  sourceUrl?: unknown;
  appIds?: unknown;
};

const MATCH_REASON = 'A person linked this notice to the application.';
const ONLY_ENTERED = 'Only a licensing or pricing notice entered by a person can be linked to more applications';

/** Stores the notice and links it to each app, with an audit event per app. Returns the notice's id. */
export async function enterNotice(db: AppDatabase, workspaceId: string, input: EnteredNoticeInput, actor: Actor, now = new Date()): Promise<string> {
  const notice = validateNotice(input);
  const appIds = validateAppIds(input.appIds);
  await recordDriftFor(db, workspaceId, appIds);
  const id = newId();
  await db.transaction(async (tx) => {
    await assertActiveApps(tx, workspaceId, appIds);
    await tx.insert(notices).values({
      id,
      workspaceId,
      dedupeKey: `entered:${id}`,
      ...notice,
      source: NOTICE_SOURCE.manual,
      sourceName: SOURCE_NAME.manual,
      externalId: null,
      origin: NOTICE_ORIGIN.person,
      publishedAt: null,
      firstSeenAt: now,
      lastSeenAt: now,
    });
    await linkApps(tx, workspaceId, {id, category: notice.category}, appIds, AUDIT_ACTION.noticeEntered, actor, now);
  });
  return id;
}

/** Links an entered notice to more apps; one it already concerns is left as it is. Returns the apps newly linked. */
export async function linkEnteredNotice(
  db: AppDatabase,
  workspaceId: string,
  noticeId: string,
  input: {appIds?: unknown},
  actor: Actor,
  now = new Date(),
): Promise<string[]> {
  const appIds = validateAppIds(input.appIds);
  await recordDriftFor(db, workspaceId, appIds);
  return db.transaction(async (tx) => {
    const [notice] = isUuid(noticeId)
      ? await tx
          .select({id: notices.id, category: notices.category})
          .from(notices)
          .where(and(eq(notices.workspaceId, workspaceId), eq(notices.id, noticeId)))
      : [];
    if (!notice) {
      throw new NotFoundError('Notice not found');
    }
    if (!isEnteredCategory(notice.category)) {
      throw new ValidationError(ONLY_ENTERED);
    }
    await assertActiveApps(tx, workspaceId, appIds);
    return linkApps(tx, workspaceId, {id: notice.id, category: notice.category}, appIds, AUDIT_ACTION.noticeLinked, actor, now);
  });
}

/** Each app's entered licensing and pricing notices that still count: linked and not handled. */
export async function enteredNoticesByApp(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<Map<string, EnteredNoticeFacts[]>> {
  const rows = appIds.length
    ? await db
        .select({appId: appNoticeMatches.appId, category: notices.category, severity: notices.severity, title: notices.title, effectiveOn: notices.dueOn})
        .from(appNoticeMatches)
        .innerJoin(notices, and(eq(notices.id, appNoticeMatches.noticeId), eq(notices.workspaceId, workspaceId)))
        .where(
          and(
            eq(appNoticeMatches.workspaceId, workspaceId),
            inArray(appNoticeMatches.appId, appIds),
            inArray(notices.category, ENTERED_NOTICE_CATEGORIES),
            isNull(appNoticeMatches.resolvedAt),
            ne(appNoticeMatches.status, MATCH_STATUS.handled),
          ),
        )
    : [];
  const byApp = new Map<string, EnteredNoticeFacts[]>();
  for (const {appId, ...notice} of rows) {
    const facts = {...notice, category: notice.category as EnteredNoticeCategory, severity: notice.severity as EnteredNoticeSeverity};
    byApp.set(appId, [...(byApp.get(appId) ?? []), facts]);
  }
  return byApp;
}

/** [33] Dates that passed since each app's last reading are recorded as such before the notice moves its score. */
async function recordDriftFor(db: AppDatabase, workspaceId: string, appIds: string[]): Promise<void> {
  // Always in the same order, so two requests naming the same apps never wait on each other's locks.
  for (const appId of [...appIds].sort()) {
    await recordDriftBeforeEdit(db, workspaceId, appId);
  }
}

function validateNotice(input: EnteredNoticeInput) {
  const category = input.category;
  if (!isEnteredCategory(category)) {
    throw new ValidationError(`Kind must be one of: ${ENTERED_NOTICE_CATEGORIES.join(', ')}`);
  }
  const severity = input.severity;
  if (!(ENTERED_NOTICE_SEVERITIES as readonly unknown[]).includes(severity)) {
    throw new ValidationError(`Severity must be one of: ${ENTERED_NOTICE_SEVERITIES.join(', ')}`);
  }
  return {
    category,
    severity: severity as NoticeSeverity,
    // One line: the inbox and lists show it as a title.
    title: atMost(requiredText(input.title, 'title').replace(/\s+/g, ' '), NOTICE_TITLE_MAX_LENGTH, 'title'),
    summary: atMost(requiredText(input.summary, 'what changed'), NOTICE_SUMMARY_MAX_LENGTH, 'what changed'),
    dueOn: optionalDate(input.effectiveOn, 'effective date'),
    sourceUrl: optionalHttpsUrl(input.sourceUrl, 'link', ENTERED_NOTICE_URL_MAX_LENGTH),
  };
}

function isEnteredCategory(value: unknown): value is EnteredNoticeCategory {
  return (ENTERED_NOTICE_CATEGORIES as readonly unknown[]).includes(value);
}

function validateAppIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > ENTERED_NOTICE_APPS_MAX) {
    throw new ValidationError(`Choose between 1 and ${ENTERED_NOTICE_APPS_MAX} applications`);
  }
  if (!value.every((id): id is string => typeof id === 'string' && isUuid(id))) {
    throw new ValidationError('Every application must be an active application in this workspace');
  }
  return [...new Set(value)];
}

async function assertActiveApps(tx: AppDatabase, workspaceId: string, appIds: string[]): Promise<void> {
  const found = await tx
    .select({id: apps.id})
    .from(apps)
    .where(and(activeAppsIn(workspaceId), inArray(apps.id, appIds)));
  if (found.length !== appIds.length) {
    throw new ValidationError('Every application must be an active application in this workspace');
  }
}

async function linkApps(
  tx: AppDatabase,
  workspaceId: string,
  notice: {id: string; category: EnteredNoticeCategory},
  appIds: string[],
  action: AuditAction,
  actor: Actor,
  now: Date,
): Promise<string[]> {
  const linked: string[] = [];
  for (const appId of appIds) {
    const [match] = await tx
      .insert(appNoticeMatches)
      .values({
        id: newId(),
        workspaceId,
        noticeId: notice.id,
        appId,
        component: ENTERED_NOTICE_COMPONENT[notice.category],
        version: null,
        region: null,
        matchReason: MATCH_REASON,
        confidence: MATCH_CONFIDENCE.high,
        firstSeenAt: now,
        lastSeenAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (match) {
      await recordMatchEvent(tx, workspaceId, match, {action, actor, fromValue: null, toValue: null, snoozedUntil: null, note: null, now});
      linked.push(appId);
    }
  }
  return linked;
}
