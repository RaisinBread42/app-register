import {and, count, eq, inArray, isNull, lte, or} from 'drizzle-orm';
import {MATCH_STATUS, OPEN_MATCH_STATUSES, PORTFOLIO_CSV_COLUMN, PORTFOLIO_CSV_COLUMNS} from '@/lib/constants';
import {toCsv} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {appNoticeMatches} from '@/lib/db/schema';
import {todayIso} from '@/lib/notice-alerts';
import {listActiveApps} from './apps';
import {assertNoDemoData, DEMO_DATA_NOT_EXPORTED} from './workspaces';

type Column = (typeof PORTFOLIO_CSV_COLUMNS)[number];

/**
 * [45] The portfolio report (spec §3 P2 reporting/export): every active application with its score, status, coverage,
 * scoring version and open notices (new or in review, or a snooze whose date has come: as the Notices inbox counts them),
 * as CSV. Every cell is escaped against spreadsheet formulas, as the application export is ([39]). Names no people, but
 * says where notices stand, so like the notices it is for a signed-in user or a full-access key. Refused while the
 * workspace holds demo data (D14).
 */
export async function exportPortfolioCsv(db: AppDatabase, workspaceId: string, today = todayIso()): Promise<string> {
  await assertNoDemoData(db, workspaceId, DEMO_DATA_NOT_EXPORTED);
  const apps = await listActiveApps(db, workspaceId, {}, today);
  const open = await db
    .select({appId: appNoticeMatches.appId, open: count()})
    .from(appNoticeMatches)
    .where(
      and(
        eq(appNoticeMatches.workspaceId, workspaceId),
        isNull(appNoticeMatches.resolvedAt),
        // A snooze whose date has come is open again (effectiveStatus), before the daily job has ended it.
        or(inArray(appNoticeMatches.status, [...OPEN_MATCH_STATUSES]), and(eq(appNoticeMatches.status, MATCH_STATUS.snoozed), lte(appNoticeMatches.snoozedUntil, today))),
      ),
    )
    .groupBy(appNoticeMatches.appId);
  const openOf = new Map(open.map((row) => [row.appId, row.open]));
  const rows = apps.map((app) => {
    const record: Record<Column, string> = {
      [PORTFOLIO_CSV_COLUMN.name]: app.name,
      [PORTFOLIO_CSV_COLUMN.kind]: app.kind,
      [PORTFOLIO_CSV_COLUMN.criticality]: app.criticality ?? '',
      [PORTFOLIO_CSV_COLUMN.score]: app.health.score === null ? '' : String(app.health.score),
      [PORTFOLIO_CSV_COLUMN.status]: app.health.status,
      [PORTFOLIO_CSV_COLUMN.coverageChecked]: String(app.health.coverage.checked),
      [PORTFOLIO_CSV_COLUMN.coverageTotal]: String(app.health.coverage.total),
      [PORTFOLIO_CSV_COLUMN.scoringVersion]: app.health.scoringVersion,
      [PORTFOLIO_CSV_COLUMN.openNotices]: String(openOf.get(app.id) ?? 0),
    };
    return PORTFOLIO_CSV_COLUMNS.map((column) => record[column]);
  });
  return toCsv([[...PORTFOLIO_CSV_COLUMNS], ...rows]);
}
