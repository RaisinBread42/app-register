import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {createProvider, providerRegister} from '@/lib/services/cima-providers';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/cima/entities/:id/providers → `{ providers, concentration, suggestions }` ([97]): every provider of the entity
 * with its apps and arrangements, the concentration by provider and by jurisdiction, and the register's suppliers and
 * hosting providers offered for linking. Anyone with a role on the entity, or a tenant admin.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await providerRegister(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}

/** POST /api/cima/entities/:id/providers `{ legalName, services?, isAffiliate?, appIds? }` → 201 `{ provider }` ([97]): records a provider; an audit event. */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const provider = await createProvider(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({provider}, {kind: RESOURCE_KIND.cimaProvider, id: provider.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
