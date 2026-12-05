import {handle, jsonObject, ok} from '@/lib/api/http';
import {RESOURCE_KIND} from '@/lib/constants';
import {addCandidates, afterAdding, type AddInput} from '@/lib/services/discovery';

/**
 * POST /api/discovery/add `{ items: [{ id, ownerId? }] }` → `{ import, withoutRepository }` ([84], Admin only): adds the
 * ticked candidates in one go, each owned by the person picked or the guessed owner (`ownerId` empty or left out), a
 * repository or Azure resource linked to its new app. All or nothing: past the free plan's limit (403), with a row that
 * has no owner, two ticked rows of one name, or a row named like an active application (400), it adds none and says why.
 * `withoutRepository` lists the apps this add created from a found repository that are not linked to it, never silently.
 * Needs an Idempotency-Key; a repeat answers the same counts, and every app added from a found repository that is still
 * not linked to it. Then each new app's repository is read and it gets its first score.
 */
export function POST(request: Request): Promise<Response> {
  let added: string[] = [];
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const {counts, appIds, withoutRepository} = await addCandidates(db, workspaceId, jsonObject<AddInput>(body), actor);
      added = appIds;
      return ok({import: counts, withoutRepository}, {kind: RESOURCE_KIND.discoveryAdd, id: workspaceId, counts});
    },
    {isAdminOnly: true, afterCommit: ({db, workspaceId}) => afterAdding(db, workspaceId, added)},
  );
}
