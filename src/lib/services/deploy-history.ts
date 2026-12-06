import {and, asc, desc, eq, inArray, lte, max, sql} from 'drizzle-orm';
import {
  CHANGE_KIND,
  DEPLOY_ENVIRONMENT_PRODUCTION,
  DEPLOY_HISTORY_PAGE_DEFAULT,
  DEPLOY_HISTORY_PAGE_MAX,
  DEPLOY_REPORT_FACTS_MAX,
  LAST_DEPLOYED_MAX_ENVIRONMENTS,
  type ChangeKind,
  type NoticeSeverity,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid} from '@/lib/db/ids';
import {apps, changeLogEntries, deployReports, notices} from '@/lib/db/schema';
import type {DeployReportView} from './deploy-reports';
import {NotFoundError, ValidationError} from './errors';

/**
 * [128] Deploys: an application's deploy reports ([85]), newest first, each with what it changed (counted from its facts
 * in the change log, and the facts themselves), and when each environment was last deployed. Read-only. A page is a few
 * batched queries whatever its size (no query per report); `before` (a report's id) pages back from that report.
 * Archived applications keep their history. Deploy reports hold no personal data.
 */

/** One fact a deploy recorded: a package added, removed or moved, or a notice it resolved (with that notice). */
export type DeployFactView = {
  id: string;
  kind: ChangeKind;
  subject: string;
  fromValue: string | null;
  toValue: string | null;
  notice: {id: string; title: string; severity: NoticeSeverity; externalId: string | null; sourceName: string} | null;
};

/** A deploy report with its facts: at most DEPLOY_REPORT_FACTS_MAX of them, while `changes` counts them all. */
export type DeployReportDetail = DeployReportView & {facts: DeployFactView[]};

export type LastDeployed = {environment: string; receivedAt: Date};

export type DeployHistoryPage = {reports: DeployReportDetail[]; nextCursor: string | null; lastDeployed: LastDeployed[]};

export type DeployHistoryQuery = {limit?: string | null; before?: string | null};

/** The kinds of fact a deploy records. */
const DEPLOY_FACT_KINDS: ChangeKind[] = [CHANGE_KIND.packageAdded, CHANGE_KIND.packageRemoved, CHANGE_KIND.packageChanged, CHANGE_KIND.noticeResolved];

/** One page of the application's deploy reports, newest first, and when each environment was last deployed. */
export async function listDeployReports(db: AppDatabase, workspaceId: string, appId: string, query: DeployHistoryQuery = {}): Promise<DeployHistoryPage> {
  const limit = pageLimit(query.limit);
  await assertAppInWorkspace(db, workspaceId, appId);
  const ofApp = and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId));
  // One more than a page says whether there is an older one.
  const rows = await db
    .select()
    .from(deployReports)
    .where(and(ofApp, await beforeCursor(db, workspaceId, appId, query.before)))
    .orderBy(desc(deployReports.receivedAt), desc(deployReports.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const ids = page.map((row) => row.id);
  const [counts, facts] = ids.length ? await Promise.all([countsOf(db, workspaceId, ids), factsOf(db, workspaceId, ids)]) : [[], []];
  const count = (id: string, kind: ChangeKind) => counts.find((row) => row.reportId === id && row.kind === kind)?.n ?? 0;
  return {
    reports: page.map((row) => ({
      id: row.id,
      appId: row.appId,
      buildId: row.buildId,
      environment: row.environment,
      component: row.component,
      commit: row.commitSha,
      packageCount: row.packageCount,
      receivedAt: row.receivedAt,
      changes: {added: count(row.id, CHANGE_KIND.packageAdded), removed: count(row.id, CHANGE_KIND.packageRemoved), changed: count(row.id, CHANGE_KIND.packageChanged), noticesResolved: count(row.id, CHANGE_KIND.noticeResolved)},
      facts: facts.filter((fact) => fact.reportId === row.id).map(factView),
    })),
    nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    lastDeployed: await lastDeployed(db, workspaceId, appId),
  };
}

/** `limit` as asked, or the default; a 400 outside 1 to DEPLOY_HISTORY_PAGE_MAX. */
function pageLimit(value: string | null | undefined): number {
  const limit = value ? Number(value) : DEPLOY_HISTORY_PAGE_DEFAULT;
  if (!Number.isInteger(limit) || limit < 1 || limit > DEPLOY_HISTORY_PAGE_MAX) {
    throw new ValidationError(`limit must be a whole number from 1 to ${DEPLOY_HISTORY_PAGE_MAX}`);
  }
  return limit;
}

/** 404 unless the id is an application of this workspace, active or archived (its history stays). */
async function assertAppInWorkspace(db: AppDatabase, workspaceId: string, appId: string): Promise<void> {
  const [app] = isUuid(appId) ? await db.select({id: apps.id}).from(apps).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId))) : [];
  if (!app) {
    throw new NotFoundError('App not found');
  }
}

/** Only reports older than the report `before` (by time received, then id); a 400 unless it is one of this app's reports. */
async function beforeCursor(db: AppDatabase, workspaceId: string, appId: string, before: string | null | undefined) {
  if (!before) {
    return undefined;
  }
  const [cursor] = isUuid(before)
    ? await db
        .select({id: deployReports.id})
        .from(deployReports)
        .where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId), eq(deployReports.id, before)))
    : [];
  if (!cursor) {
    throw new ValidationError('before must be the id of a deploy report of this application (nextCursor of the page before)');
  }
  // Compared in the database, so the time keeps every digit Postgres stored.
  return sql`(${deployReports.receivedAt}, ${deployReports.id}) < (select c.received_at, c.id from deploy_reports c where c.workspace_id = ${workspaceId} and c.id = ${cursor.id})`;
}

/** How many facts of each kind each report recorded. */
function countsOf(db: AppDatabase, workspaceId: string, reportIds: string[]) {
  return db
    .select({reportId: sql<string>`${changeLogEntries.deployReportId}`, kind: changeLogEntries.kind, n: sql<number>`count(*)::int`})
    .from(changeLogEntries)
    .where(and(eq(changeLogEntries.workspaceId, workspaceId), inArray(changeLogEntries.deployReportId, reportIds), inArray(changeLogEntries.kind, DEPLOY_FACT_KINDS)))
    .groupBy(changeLogEntries.deployReportId, changeLogEntries.kind);
}

/** The first DEPLOY_REPORT_FACTS_MAX facts of each report (resolved notices first, then by kind and package), in one query. */
function factsOf(db: AppDatabase, workspaceId: string, reportIds: string[]) {
  const ranked = db.$with('ranked').as(
    db
      .select({
        id: changeLogEntries.id,
        reportId: sql<string>`${changeLogEntries.deployReportId}`.as('report_id'),
        kind: changeLogEntries.kind,
        subject: changeLogEntries.subject,
        fromValue: changeLogEntries.fromValue,
        toValue: changeLogEntries.toValue,
        noticeId: changeLogEntries.noticeId,
        noticeTitle: sql<string | null>`${notices.title}`.as('notice_title'),
        noticeSeverity: sql<string | null>`${notices.severity}`.as('notice_severity'),
        noticeExternalId: sql<string | null>`${notices.externalId}`.as('notice_external_id'),
        noticeSourceName: sql<string | null>`${notices.sourceName}`.as('notice_source_name'),
        position: sql<number>`row_number() over (partition by ${changeLogEntries.deployReportId} order by ${changeLogEntries.kind}, ${changeLogEntries.subject}, ${changeLogEntries.id})`.as('position'),
      })
      .from(changeLogEntries)
      .leftJoin(notices, and(eq(notices.id, changeLogEntries.noticeId), eq(notices.workspaceId, changeLogEntries.workspaceId)))
      .where(and(eq(changeLogEntries.workspaceId, workspaceId), inArray(changeLogEntries.deployReportId, reportIds), inArray(changeLogEntries.kind, DEPLOY_FACT_KINDS))),
  );
  return db.with(ranked).select().from(ranked).where(lte(ranked.position, DEPLOY_REPORT_FACTS_MAX)).orderBy(asc(ranked.position));
}

type FactRow = Awaited<ReturnType<typeof factsOf>>[number];

function factView(row: FactRow): DeployFactView {
  return {
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    fromValue: row.fromValue,
    toValue: row.toValue,
    notice:
      row.noticeId === null
        ? null
        : {id: row.noticeId, title: row.noticeTitle ?? '', severity: row.noticeSeverity as NoticeSeverity, externalId: row.noticeExternalId, sourceName: row.noticeSourceName ?? ''},
  };
}

/** The latest report of each environment the app has reported, production first, then by name. */
async function lastDeployed(db: AppDatabase, workspaceId: string, appId: string): Promise<LastDeployed[]> {
  const rows = await db
    .select({environment: deployReports.environment, receivedAt: max(deployReports.receivedAt)})
    .from(deployReports)
    .where(and(eq(deployReports.workspaceId, workspaceId), eq(deployReports.appId, appId)))
    .groupBy(deployReports.environment)
    .orderBy(sql`${deployReports.environment} = ${DEPLOY_ENVIRONMENT_PRODUCTION} desc`, asc(deployReports.environment))
    .limit(LAST_DEPLOYED_MAX_ENVIRONMENTS);
  return rows.flatMap((row) => (row.receivedAt ? [{environment: row.environment, receivedAt: row.receivedAt}] : []));
}
