import {handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {addCandidates, afterAdding, type AddInput} from '@/lib/services/discovery';

/**
 * POST /api/discovery/add `{ items: [{ id, ownerId? }] }` → `{ import }` ([84], Admin only): adds the ticked candidates in
 * one go, each owned by the person picked or the guessed owner, a repository linked to its new app. All or nothing: past
 * the free plan's limit (403), or with a row that has no owner (400), it adds none and says why. Needs an
 * Idempotency-Key; a repeat answers the same counts. Then each new app's repository is read and it gets its first score.
 */
export function POST(request: Request): Promise<Response> {
  let added: string[] = [];
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const {counts, appIds} = await addCandidates(db, workspaceId, jsonObject<AddInput>(body), actor);
      added = appIds;
      return ok({import: counts}, {kind: RESOURCE_KIND.appImport, id: workspaceId, counts});
    },
    {isAdminOnly: true, afterCommit: ({db, workspaceId}) => afterAdding(db, workspaceId, added)},
  );
}
