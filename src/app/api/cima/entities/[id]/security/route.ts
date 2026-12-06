import {ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {getSecurityOverview} from '@/lib/services/cima-security';

/**
 * GET /api/cima/entities/:id/security → `{ tasks, results, notices }` ([103]): the entity's technical security evidence
 * tasks with their state, the outside results imported, and the critical dependency notices on its applications with the
 * remediation assigned; anyone with a role on the entity.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await getSecurityOverview(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}
