import {handle, hasAdminRights, jsonObject, ok} from '@/lib/api/http';
import {API_KEY_SCOPE, LINKING_CANDIDATE_KINDS, PROPOSAL_KIND, PROPOSAL_STATUS, RESOURCE_KIND, SCORE_CAUSE} from '@/lib/constants';
import {decideProposal, getProposal, type ProposalView} from '@/lib/services/change-log';
import {afterAdding} from '@/lib/services/discovery';
import {ForbiddenError} from '@/lib/services/errors';
import {syncAppNoticesSafely} from '@/lib/services/notices';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/proposals/:id/decision `{ decision: accept | ignore, ownerId? }` → `{ proposal }` ([85]): accepting records it
 * (a new third-party service becomes a relationship of the app; [87] a new SaaS app is added to the register, owned by
 * `ownerId` or by the person with the decider's email); both keep who decided and when. Needs an Idempotency-Key.
 * A proposal is a person's judgement: an AI agent may list changes but not decide (403). [84] A candidate whose accepting
 * links a source (a found repository or Azure resource) is decided only by an Admin with full rights, as the bulk add is:
 * a Member or a restricted key gets 403 for accept and ignore alike.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, scopes, session}) => {
      const input = jsonObject<{decision?: unknown; ownerId?: unknown}>(body);
      if (LINKING_CANDIDATE_KINDS.includes((await getProposal(db, workspaceId, id)).kind) && !hasAdminRights({scopes, session})) {
        throw new ForbiddenError('Only an Admin can add or ignore what a source found: adding it links that source');
      }
      const proposal = await decideProposal(db, workspaceId, id, input.decision, actor, {ownerId: input.ownerId});
      return ok({proposal}, {kind: RESOURCE_KIND.proposal, id: proposal.id});
    },
    {
      requiredScope: API_KEY_SCOPE.appsWrite,
      isRefusedToAgents: true,
      // [87] A SaaS app just added gets its first score, as one added by hand does. [84] An app added from a found
      // repository or Azure resource gets what the bulk add gives it: its repository read, then its first score.
      afterCommit: async ({db, workspaceId}, result) => {
        const {proposal} = result.body as {proposal: ProposalView};
        if (proposal.status !== PROPOSAL_STATUS.accepted || !proposal.app) {
          return;
        }
        if (LINKING_CANDIDATE_KINDS.includes(proposal.kind)) {
          await afterAdding(db, workspaceId, [proposal.app.id]);
        } else if (proposal.kind === PROPOSAL_KIND.saasApp) {
          await syncAppNoticesSafely(db, workspaceId, proposal.app.id, SCORE_CAUSE.appEdit);
        }
      },
    },
  );
}
