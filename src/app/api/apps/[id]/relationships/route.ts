import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {API_KEY_SCOPE, RESOURCE_KIND} from '@/lib/constants';
import {addRelationship, listRelationships} from '@/lib/services/relationships';

type Context = {params: Promise<{id: string}>};

/** GET /api/apps/:id/relationships → `{ relationships: { dependsOn, usedBy } }` ([44]): verified relationships only, in both directions. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({relationships: await listRelationships(db, workspaceId, id)}), {requiredScope: API_KEY_SCOPE.appsRead});
}

/**
 * POST /api/apps/:id/relationships `{ targetKind, targetAppId | targetName, description, verification, sourceName }` → 201
 * `{ relationship }` ([44]): records a verified relationship (verification is required: person, or source with its name),
 * with an audit event. Needs an Idempotency-Key: a repeat answers with the relationship it recorded the first time.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      const relationship = await addRelationship(db, workspaceId, id, jsonObject(body), actor);
      return created({relationship}, {kind: RESOURCE_KIND.relationship, id: relationship.id});
    },
    {requiredScope: API_KEY_SCOPE.appsWrite},
  );
}
