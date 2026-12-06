import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, ok, signedInPerson} from '@/lib/api/http';
import {approveClause} from '@/lib/services/cima-contracts';

/**
 * POST /api/cima/entities/:id/clauses/:clauseId/approve → `{ agreement }` ([98], T04): the compliance owner or an
 * independent reviewer, signed in, approves a clause that is not verified yet (an AI's reading); never the person who
 * recorded it. An API key or an AI agent is refused (403); approving it again is a 400.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; clauseId: string}>}): Promise<Response> {
  const {id, clauseId} = await params;
  return handle(
    request,
    async ({db, workspaceId, actor, session, scopes}) => {
      signedInPerson(session);
      const agreement = await approveClause(db, workspaceId, id, clauseId, actor, entityCaller({session, scopes}));
      return ok({agreement}, {kind: RESOURCE_KIND.cimaAgreement, id: agreement.id});
    },
    {entity: {id, action: ENTITY_ACTION.approve}},
  );
}
