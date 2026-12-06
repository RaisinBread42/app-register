import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {getLegalEntity, updateLegalEntity} from '@/lib/services/legal-entities';

type Context = {params: Promise<{id: string}>};

/** GET /api/cima/entities/:id → `{ entity }` ([93]): anyone with a role on it, or a tenant admin. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId, session}) => ok({entity: await getLegalEntity(db, workspaceId, id, session?.userId ?? null)}), {
    entity: {id, action: ENTITY_ACTION.read},
  });
}

/**
 * PATCH /api/cima/entities/:id `{ any profile field }` → `{ entity }` ([93]): the compliance owner or a tenant admin
 * changes the profile; only the fields sent change. An audit event naming the fields; an archived entity is a 400.
 */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({entity: await updateLegalEntity(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.legalEntity, id}),
    {entity: {id, action: ENTITY_ACTION.manage}},
  );
}
