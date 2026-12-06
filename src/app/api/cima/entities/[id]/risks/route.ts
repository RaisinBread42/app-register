import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {createRisk, riskRegister} from '@/lib/services/cima-risks';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/cima/entities/:id/risks → `{ risks, policy }` ([99]): the entity's risk register, escalated risks first, and
 * its risk policy (the tolerance its governing body approved, and the reassessment interval). Anyone with a role on it.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await riskRegister(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}

/** POST /api/cima/entities/:id/risks `{ title, ratings?, rationale?, controls?, treatment?, ownerId?, reviewOn? }` → 201 `{ risk }` ([99]): records a risk; an audit event. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const risk = await createRisk(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({risk}, {kind: RESOURCE_KIND.cimaRisk, id: risk.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
