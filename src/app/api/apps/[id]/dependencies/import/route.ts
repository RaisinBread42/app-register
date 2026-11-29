import {API_KEY_SCOPE, DEPENDENCY_IMPORT_MAX_BYTES, RESOURCE_KIND} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {checkAfterWrite} from '@/lib/services/dependency-health';
import {importDependencies} from '@/lib/services/dependency-import';

type Context = {params: Promise<{id: string}>};

/**
 * POST /api/apps/:id/dependencies/import → `{ import: ImportSummary }`
 * The body is a package.json or package-lock.json, as it is on disk (at most
 * DEPENDENCY_IMPORT_MAX_BYTES). Afterwards the app's dependencies are checked
 * against the registry and advisories, for a bounded time.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, session}) => {
      // [59] An AI agent's import never removes what the file leaves out: agents delete nothing.
      const counts = await importDependencies(db, workspaceId, id, body, {isAddOnly: Boolean(session?.agentName)});
      return ok({import: counts}, {kind: RESOURCE_KIND.dependencyImport, id, counts});
    },
    {
      requiredScope: API_KEY_SCOPE.dependenciesWrite,
      maxBodyBytes: DEPENDENCY_IMPORT_MAX_BYTES,
      afterCommit: ({db, workspaceId}) => checkAfterWrite(db, workspaceId, id),
    },
  );
}
