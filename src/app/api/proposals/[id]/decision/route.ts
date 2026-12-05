import {handle, jsonObject, ok} from '@/lib/api/http';
import {API_KEY_SCOPE, RESOURCE_KIND} from '@/lib/constants';
import {decideProposal} from '@/lib/services/change-log';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/proposals/:id/decision `{ decision: accept | ignore }` → `{ proposal }` ([85]): accepting records it (a new
 * third-party service becomes a relationship of the app); both keep who decided and when. Needs an Idempotency-Key.
 * A proposal is a person's judgement: an AI agent may list changes but not decide (403).
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const proposal = await decideProposal(db, workspaceId, id, jsonObject<{decision?: unknown}>(body).decision, actor);
      return ok({proposal}, {kind: RESOURCE_KIND.proposal, id: proposal.id});
    },
    {requiredScope: API_KEY_SCOPE.appsWrite, isRefusedToAgents: true},
  );
}
