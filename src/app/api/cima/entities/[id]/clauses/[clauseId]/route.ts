import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {recordClause} from '@/lib/services/cima-contracts';

/**
 * PATCH /api/cima/entities/:id/clauses/:clauseId `{ status?, pageReference?, evidence?, source? }` → `{ agreement }` ([98],
 * AC2): records a clause of an agreement's current version; only the fields sent change. A reading with `source: "ai"`,
 * or one recorded without a signed-in person, stays unverified until a person approves it.
 */
export async function PATCH(request: Request, {params}: {params: Promise<{id: string; clauseId: string}>}): Promise<Response> {
  const {id, clauseId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const agreement = await recordClause(db, workspaceId, id, clauseId, jsonObject(body), actor, entityCaller({session, scopes}));
      return ok({agreement}, {kind: RESOURCE_KIND.cimaAgreement, id: agreement.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
