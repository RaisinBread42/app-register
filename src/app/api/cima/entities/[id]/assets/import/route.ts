import {API_QUERY, CSV_IMPORT_MAX_BYTES, ENTITY_ACTION, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {entityCaller, handle, ok} from '@/lib/api/http';
import {commitAssetImport} from '@/lib/services/entity-assets';
import {syncAppNoticesSafely} from '@/lib/services/notices';

/**
 * POST /api/cima/entities/:id/assets/import?onDuplicate=update|skip&planHash=&accept=2,5 → `{ import }` ([96]): the body is
 * the same CSV file as the dry run. Saves only the accepted rows without an error and links each to the entity; refuses
 * (400) when the file or the register changed since the dry run. A repeat with the same Idempotency-Key answers the same counts.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  const query = new URL(request.url).searchParams;
  let written: string[] = [];
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const options = {onDuplicate: query.get(API_QUERY.onDuplicate), planHash: query.get(API_QUERY.planHash), accept: query.get(API_QUERY.accept)};
      const {counts, appIds} = await commitAssetImport(db, workspaceId, id, body, options, actor, entityCaller({session, scopes}));
      written = appIds;
      return ok({import: counts}, {kind: RESOURCE_KIND.appImport, id, counts});
    },
    {
      maxBodyBytes: CSV_IMPORT_MAX_BYTES, isStrictUtf8: true, entity: {id, action: ENTITY_ACTION.record},
      // Contract dates in the file may raise deadline notices, as when an app is added by hand.
      afterCommit: async ({db, workspaceId}) => {
        for (const appId of written) {
          await syncAppNoticesSafely(db, workspaceId, appId, SCORE_CAUSE.appEdit);
        }
      },
    },
  );
}
