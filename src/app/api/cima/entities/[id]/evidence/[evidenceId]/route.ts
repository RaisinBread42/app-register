import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {getEvidence, updateEvidence} from '@/lib/services/cima-evidence';

type Context = {params: Promise<{id: string; evidenceId: string}>};

/** GET /api/cima/entities/:id/evidence/:evidenceId → `{ evidence }` ([95]): one evidence record with every version; anyone with a role on the entity. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(request, async ({db, workspaceId}) => ok({evidence: await getEvidence(db, workspaceId, id, evidenceId)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * PATCH /api/cima/entities/:id/evidence/:evidenceId `{ title?, source?, scope?, ownerUserId?, classification?, controlIds?,
 * assetIds? }` → `{ evidence }` ([95]): the compliance owner or a contributor changes the fields sent. An audit event per field.
 */
export async function PATCH(request: Request, {params}: Context): Promise<Response> {
  const {id, evidenceId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      ok({evidence: await updateEvidence(db, workspaceId, id, evidenceId, jsonObject(body), actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.evidence, id: evidenceId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
