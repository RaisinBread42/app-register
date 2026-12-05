import {handle, jsonObject, ok} from '@/lib/api/http';
import {API_KEY_SCOPE, PROPOSAL_KIND, PROPOSAL_STATUS, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {decideProposal, type ProposalView} from '@/lib/services/change-log';
import {syncAppNoticesSafely} from '@/lib/services/notices';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/proposals/:id/decision `{ decision: accept | ignore, ownerId? }` → `{ proposal }` ([85]): accepting records it
 * (a new third-party service becomes a relationship of the app; [87] a new SaaS app is added to the register, owned by
 * `ownerId` or by the person with the decider's email); both keep who decided and when. Needs an Idempotency-Key.
 * A proposal is a person's judgement: an AI agent may list changes but not decide (403).
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const input = jsonObject<{decision?: unknown; ownerId?: unknown}>(body);
      const proposal = await decideProposal(db, workspaceId, id, input.decision, actor, {ownerId: input.ownerId});
      return ok({proposal}, {kind: RESOURCE_KIND.proposal, id: proposal.id});
    },
    {
      requiredScope: API_KEY_SCOPE.appsWrite,
      isRefusedToAgents: true,
      // [87] A SaaS app just added gets its first score, as one added by hand does.
      afterCommit: async ({db, workspaceId}, result) => {
        const {proposal} = result.body as {proposal: ProposalView};
        if (proposal.kind === PROPOSAL_KIND.saasApp && proposal.status === PROPOSAL_STATUS.accepted && proposal.app) {
          await syncAppNoticesSafely(db, workspaceId, proposal.app.id, SCORE_CAUSE.appEdit);
        }
      },
    },
  );
}
