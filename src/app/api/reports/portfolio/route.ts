import {CSV_CONTENT_TYPE} from '@/lib/constants';
import {handle, text} from '@/lib/api/http';
import {exportPortfolioCsv} from '@/lib/services/portfolio-report';

/**
 * GET /api/reports/portfolio → the portfolio report as CSV ([45]): each active application's score, status, coverage,
 * scoring version and open notices, with cells safe from spreadsheet formulas. It names no people, but it says where
 * notices stand, which keys scoped to the register may not read: like the notices, it needs a signed-in user or a
 * full-access key.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => text(await exportPortfolioCsv(db, workspaceId), CSV_CONTENT_TYPE));
}
