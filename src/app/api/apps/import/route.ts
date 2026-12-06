import {API_QUERY, CSV_IMPORT_MAX_BYTES, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {commitAppImport} from '@/lib/services/app-csv';
import {syncAppNoticesSafely} from '@/lib/services/notices';
import {linkSavedCodeLinks} from '@/lib/services/source-sync';

/**
 * POST /api/apps/import?onDuplicate=update|skip&planHash= → `{ import }` ([39]): the body is the same CSV file as
 * the dry run, and `planHash` the dry run's. Applies that plan in one transaction, or refuses (400) if the file or
 * the register changed since, or a row has an error. A repeat with the same Idempotency-Key answers the same counts.
 * [143] Then the Code links of the applications it wrote are linked, as after a save.
 */
export function POST(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams;
  let written: string[] = [];
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const {counts, appIds} = await commitAppImport(db, workspaceId, body, query.get(API_QUERY.onDuplicate), query.get(API_QUERY.planHash), actor);
      written = appIds;
      return ok({import: counts}, {kind: RESOURCE_KIND.appImport, id: workspaceId, counts});
    },
    {
      maxBodyBytes: CSV_IMPORT_MAX_BYTES, isStrictUtf8: true,
      // Contract dates in the file may raise deadline notices, as when an app is added by hand.
      afterCommit: async ({db, workspaceId, actor}) => {
        // [143] Their Code links are linked as after a save, without waiting on the code host: Check now links any not reached.
        void linkSavedCodeLinks(db, workspaceId, written, actor);
        for (const appId of written) {
          await syncAppNoticesSafely(db, workspaceId, appId, SCORE_CAUSE.appEdit);
        }
      },
    },
  );
}
