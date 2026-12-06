import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, ok} from '@/lib/api/http';
import {generateSnapshot, listSnapshots} from '@/lib/services/cima-report-snapshots';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/cima/entities/:id/report-snapshots → `{ snapshots }` ([106]): the entity's report snapshots, newest first, each
 * with its status and its nine reports' row counts and SHA-256. Anyone with a role on the entity, or a tenant admin.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({snapshots: await listSnapshots(db, workspaceId, id)}), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * POST /api/cima/entities/:id/report-snapshots → 201 `{ snapshot }` ([106], T12): the compliance owner or a contributor,
 * signed in, freezes all nine reports as they stand now (no fields: a body with any is a 400). A draft until someone else
 * approves it. Rate-limited; an audit event.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const snapshot = await generateSnapshot(db, workspaceId, id, body, actor, entityCaller({session, scopes}));
      return created({snapshot}, {kind: RESOURCE_KIND.reportSnapshot, id: snapshot.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
