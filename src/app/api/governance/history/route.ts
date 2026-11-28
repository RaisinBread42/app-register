import {API_QUERY} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {governanceHistory} from '@/lib/services/governance-history';

/**
 * GET /api/governance/history?period=&from=&to=&appId=&ownerId=&change=&before= → `{ history }` ([50]):
 * one page of what changed across the portfolio, newest first, with the period's summary. Read-only.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => {
    const query = new URL(request.url).searchParams;
    const history = await governanceHistory(db, workspaceId, {
      period: query.get(API_QUERY.period),
      from: query.get(API_QUERY.from),
      to: query.get(API_QUERY.to),
      appId: query.get(API_QUERY.appId),
      ownerId: query.get(API_QUERY.ownerId),
      change: query.get(API_QUERY.change),
      before: query.get(API_QUERY.before),
    });
    return ok({history});
  });
}
