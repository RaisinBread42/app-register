import {randomBytes, timingSafeEqual} from 'node:crypto';
import {and, desc, eq, gt, isNull} from 'drizzle-orm';
import {
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  MEMBER_ROLE,
  MS_PER_DAY,
  NOTICE_ORIGIN,
  SHARE_LINK_DEFAULT_DAYS,
  SHARE_LINK_MAX_DAYS,
  SHARE_TOKEN_BYTES,
  SHARE_TOKEN_PATTERN,
  type AuditAction,
  type ComingUpTone,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {auditEvents, memberships, shareLinks, users, workspaces} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import type {App, MonitoringSource, Notice} from '@/lib/ui/api-client';
import {kindSummary, todayQueue, type InboxRow} from '@/lib/ui/notice-inbox';
import {noticePill, type NoticePill} from '@/lib/ui/notice-panel';
import {comingUpTag, dateKindWords, freshnessLine, freshSourcesNote, isHeroLoud, portfolioSummary, shortDate, upcomingDates, type PortfolioSummary} from '@/lib/ui/overview';
import {SHARED_NOTICE_WORDS} from '@/lib/ui/copy';
import {appInitials} from '@/lib/ui/register-view';
import {actorColumns, type Actor} from './actor';
import {listActiveApps} from './apps';
import {NotFoundError, ValidationError} from './errors';
import {listMonitoringSources} from './monitoring-sources';
import {listNotices} from './notices';

/**
 * [90] Read-only share links to the workspace summary. An Admin makes one (it works for SHARE_LINK_DEFAULT_DAYS days
 * unless they pick another length, at most SHARE_LINK_MAX_DAYS) and can revoke it; both are audit events. The token is
 * 256 random bits, shown once and stored only as its SHA-256 hash, and checked in constant time. A link works only while
 * it is unexpired, unrevoked and its maker is still a member of the workspace; anything else reads exactly like an
 * unknown token. The summary is worked out here, read-only, with the Overview's own rules, and holds no email and no
 * name but the sharer's: owners are initials.
 */

/** A share link as Settings lists it. Never holds the token. */
export type ShareLinkView = {id: string; createdBy: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null};

/** One application that needs attention today, as the shared page shows it. */
export type SharedAttentionItem = {appId: string; appName: string; why: string; pill: NoticePill; ownerInitials: string};
export type SharedDate = {key: string; date: string; appName: string; what: string; tag: {label: string; tone: ComingUpTone}};

/** Everything the public page shows: nothing more leaves the workspace. */
export type SharedSummary = {
  workspaceName: string;
  sharedBy: string;
  expiresAt: string;
  asOf: string;
  appCount: number;
  checked: string | null;
  attention: {items: SharedAttentionItem[]; kinds: string; isLoud: boolean};
  dates: SharedDate[];
  portfolio: PortfolioSummary;
  sourcesNote: string | null;
};

const SHARE_LINK_NOT_FOUND = 'Share link not found';
/** [90] What an expired, revoked or unknown token answers, word for word the same. */
export const SHARE_LINK_UNAVAILABLE = 'This link is no longer available';
const DAYS_WORDS = `a whole number of days from 1 to ${SHARE_LINK_MAX_DAYS}`;

const hashToken = (token: string) => sha256Hex(token);
const isActive = (now: Date) => and(isNull(shareLinks.revokedAt), gt(shareLinks.expiresAt, now));

/**
 * The link's maker is still an Admin of its workspace. [90] Links stop when their maker leaves or stops being Admin:
 * removeUser and changeRole revoke them then (revokeLinksOfMaker), and this keeps any other path from opening one.
 */
const makerIsAdmin = () =>
  and(eq(memberships.workspaceId, shareLinks.workspaceId), eq(memberships.userId, shareLinks.createdByUserId), eq(memberships.role, MEMBER_ROLE.admin));

const linkColumns = {
  id: shareLinks.id,
  createdBy: users.name,
  createdAt: shareLinks.createdAt,
  expiresAt: shareLinks.expiresAt,
  revokedAt: shareLinks.revokedAt,
};

function validDays(value: unknown): number {
  if (value === undefined || value === null) {
    return SHARE_LINK_DEFAULT_DAYS;
  }
  const days = Number.isInteger(value) ? (value as number) : 0;
  if (days < 1 || days > SHARE_LINK_MAX_DAYS) {
    throw new ValidationError(`expiresInDays must be ${DAYS_WORDS}`);
  }
  return days;
}

async function recordShareEvent(tx: AppDatabase, workspaceId: string, action: AuditAction, actor: Actor, linkId: string, toValue: string | null, now: Date): Promise<void> {
  await tx.insert(auditEvents).values({id: newId(), workspaceId, occurredAt: now, ...actorColumns(actor), action, subjectKind: AUDIT_SUBJECT.shareLink, subjectId: linkId, fromValue: null, toValue});
}

/** An Admin makes a link; the returned token is the only copy. The audit event records its expiry, never the token. */
export async function createShareLink(
  db: AppDatabase,
  workspaceId: string,
  userId: string,
  input: {expiresInDays?: unknown},
  actor: Actor,
  now = new Date(),
): Promise<{link: ShareLinkView; token: string}> {
  const days = validDays(input.expiresInDays);
  const token = randomBytes(SHARE_TOKEN_BYTES).toString('base64url');
  const id = newId();
  const expiresAt = new Date(now.getTime() + days * MS_PER_DAY);
  await db.transaction(async (tx) => {
    await tx.insert(shareLinks).values({id, workspaceId, tokenHash: hashToken(token), createdByUserId: userId, createdAt: now, expiresAt});
    await recordShareEvent(tx, workspaceId, AUDIT_ACTION.shareLinkCreated, actor, id, expiresAt.toISOString().slice(0, 10), now);
  });
  return {link: await getShareLink(db, workspaceId, id), token};
}

/** The links that would open now (not revoked, not expired, their maker still an Admin here), newest first. */
export async function listShareLinks(db: AppDatabase, workspaceId: string, now = new Date()): Promise<ShareLinkView[]> {
  return db
    .select(linkColumns)
    .from(shareLinks)
    .innerJoin(users, eq(users.id, shareLinks.createdByUserId))
    .innerJoin(memberships, makerIsAdmin())
    .where(and(eq(shareLinks.workspaceId, workspaceId), isActive(now)))
    .orderBy(desc(shareLinks.createdAt), desc(shareLinks.id));
}

/** One link of this workspace, working or not; a link of another workspace is not found. */
export async function getShareLink(db: AppDatabase, workspaceId: string, id: string): Promise<ShareLinkView> {
  const [row] = isUuid(id)
    ? await db
        .select(linkColumns)
        .from(shareLinks)
        .innerJoin(users, eq(users.id, shareLinks.createdByUserId))
        .where(and(eq(shareLinks.workspaceId, workspaceId), eq(shareLinks.id, id)))
    : [];
  if (!row) {
    throw new NotFoundError(SHARE_LINK_NOT_FOUND);
  }
  return row;
}

/** An Admin revokes a link: it stops working at once. Revoking it again changes nothing and records nothing. */
export async function revokeShareLink(db: AppDatabase, workspaceId: string, id: string, actor: Actor, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    await getShareLink(tx, workspaceId, id);
    const [revoked] = await tx
      .update(shareLinks)
      .set({revokedAt: now})
      .where(and(eq(shareLinks.id, id), isNull(shareLinks.revokedAt)))
      .returning({id: shareLinks.id});
    if (revoked) {
      await recordShareEvent(tx, workspaceId, AUDIT_ACTION.shareLinkRevoked, actor, id, null, now);
    }
  });
}

/**
 * [90] Revokes every working link a person made in this workspace, each an audit event: called in the same transaction
 * that removes them or makes them a Member, so their links never open again, even if they come back.
 */
export async function revokeLinksOfMaker(tx: AppDatabase, workspaceId: string, userId: string, actor: Actor, now: Date): Promise<void> {
  const revoked = await tx
    .update(shareLinks)
    .set({revokedAt: now})
    .where(and(eq(shareLinks.workspaceId, workspaceId), eq(shareLinks.createdByUserId, userId), isNull(shareLinks.revokedAt)))
    .returning({id: shareLinks.id});
  for (const {id} of revoked) {
    await recordShareEvent(tx, workspaceId, AUDIT_ACTION.shareLinkRevoked, actor, id, null, now);
  }
}

/**
 * The workspace a token opens, or null for a malformed, unknown, expired or revoked token, or one whose maker has left
 * the workspace or is no longer an Admin there: the caller answers all of them the same way. The stored hash is compared in constant time.
 */
export async function findSharedWorkspace(
  db: AppDatabase,
  token: string,
  now = new Date(),
): Promise<{workspaceId: string; workspaceName: string; sharedBy: string; expiresAt: Date} | null> {
  if (!SHARE_TOKEN_PATTERN.test(token)) {
    return null;
  }
  const hash = hashToken(token);
  const [row] = await db
    .select({tokenHash: shareLinks.tokenHash, workspaceId: shareLinks.workspaceId, workspaceName: workspaces.name, sharedBy: users.name, expiresAt: shareLinks.expiresAt})
    .from(shareLinks)
    .innerJoin(workspaces, eq(workspaces.id, shareLinks.workspaceId))
    .innerJoin(users, eq(users.id, shareLinks.createdByUserId))
    .innerJoin(memberships, makerIsAdmin())
    .where(and(eq(shareLinks.tokenHash, hash), isActive(now)));
  if (!row || !timingSafeEqual(Buffer.from(row.tokenHash), Buffer.from(hash))) {
    return null;
  }
  return {workspaceId: row.workspaceId, workspaceName: row.workspaceName, sharedBy: row.sharedBy, expiresAt: row.expiresAt};
}

/** The lists as the API answers them (dates as ISO text), so the Overview's own rules read them unchanged. */
const asApiJson = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * What the public page says about a notice: a source's own title (OSV, endoflife.date, a status feed), but never words a
 * person typed (an entered notice, a hand-recorded advisory or end of support, a contract deadline), which could hold a
 * name or an email: those read as their kind only.
 */
function publicWhy({notice}: InboxRow): string {
  return notice.origin === NOTICE_ORIGIN.external ? notice.title : SHARED_NOTICE_WORDS[notice.category];
}

/** The first (most severe) row of each application in the queue. */
function onePerApp(queue: InboxRow[]): InboxRow[] {
  const firstOf = new Map<string, InboxRow>();
  for (const row of queue) {
    if (!firstOf.has(row.match.app.id)) firstOf.set(row.match.app.id, row);
  }
  return [...firstOf.values()];
}

/** The summary a working token opens, read-only, or null (see findSharedWorkspace). */
export async function sharedSummary(db: AppDatabase, token: string, now = new Date()): Promise<SharedSummary | null> {
  const shared = await findSharedWorkspace(db, token, now);
  if (!shared) {
    return null;
  }
  const today = now.toISOString().slice(0, 10);
  const [apps, notices, sources] = await Promise.all([
    listActiveApps(db, shared.workspaceId, {}, today).then((rows) => asApiJson<App[]>(rows)),
    listNotices(db, shared.workspaceId).then((rows) => asApiJson<Notice[]>(rows)),
    listMonitoringSources(db, shared.workspaceId).then((rows) => asApiJson<MonitoringSource[]>(rows)),
  ]);
  const ownerOf = new Map(apps.map((app) => [app.id, app.owner.name]));
  const queue = onePerApp(todayQueue(notices, today));
  return {
    workspaceName: shared.workspaceName,
    sharedBy: shared.sharedBy,
    expiresAt: shared.expiresAt.toISOString(),
    asOf: now.toISOString(),
    appCount: apps.length,
    checked: freshnessLine(sources, now).checked,
    attention: {
      items: queue.map((row) => ({
        appId: row.match.app.id,
        appName: row.match.app.name,
        why: publicWhy(row),
        pill: noticePill(row, today),
        ownerInitials: appInitials(ownerOf.get(row.match.app.id) ?? ''),
      })),
      kinds: kindSummary(queue),
      isLoud: isHeroLoud(queue, today),
    },
    dates: upcomingDates(apps, today).map((row) => ({
      key: `${row.appId}-${row.kind}`,
      date: shortDate(row.date, today),
      appName: row.appName,
      what: dateKindWords(row),
      tag: comingUpTag(row, today),
    })),
    portfolio: portfolioSummary(apps, notices),
    sourcesNote: freshSourcesNote(sources, now),
  };
}
