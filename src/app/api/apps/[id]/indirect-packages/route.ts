import {API_KEY_SCOPE} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {listIndirectPackages} from '@/lib/services/indirect-packages';

type Context = {params: Promise<{id: string}>};

/** [130] GET /api/apps/:id/indirect-packages → `{ indirectPackages: IndirectPackage[] }`, at risk first. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({indirectPackages: await listIndirectPackages(db, workspaceId, id)}), {
    requiredScope: API_KEY_SCOPE.dependenciesRead,
  });
}
