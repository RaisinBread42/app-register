import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {listFindings, openFinding} from '@/lib/services/cima-findings';

type Context = {params: Promise<{id: string}>};

/** GET /api/cima/entities/:id/findings → `{ findings }` ([95]): the entity's findings with their retests; anyone with a role on the entity. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({findings: await listFindings(db, workspaceId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * POST /api/cima/entities/:id/findings `{ title, severity, source, action?, ownerUserId?, dueOn?, controlIds? }` → 201
 * `{ finding }` ([95]): the compliance owner or a contributor opens a finding; its controls read as failed while it is open.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const finding = await openFinding(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({finding}, {kind: RESOURCE_KIND.finding, id: finding.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
