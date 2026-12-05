import {RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {createLegalEntity, listLegalEntities} from '@/lib/services/legal-entities';

/**
 * GET /api/cima/entities → `{ entities }` ([93]): the legal entities the caller can see, active first. A workspace Admin
 * (the tenant admin) sees every one; anyone else only those they hold a role on.
 */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, session, scopes}) => ok({entities: await listLegalEntities(db, workspaceId, entityCaller({session, scopes}))}));
}

/**
 * POST /api/cima/entities `{ legalName, licenceType, regulatedStatus?, timeZone?, riskProfile?, governingBody?,
 * reportingContactIds?, complianceOwnerUserId? }` → 201 `{ entity }` ([93], Admin only): adds a legal entity; an audit event.
 */
export function POST(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor, session}) => {
      const entity = await createLegalEntity(db, workspaceId, jsonObject(body), actor, session?.userId ?? null);
      return created({entity}, {kind: RESOURCE_KIND.legalEntity, id: entity.id});
    },
    {isAdminOnly: true},
  );
}
