import {RESOURCE_KIND} from '@/lib/constants';
import {created, handle, signedInPerson} from '@/lib/api/http';
import {checkAfterWrite} from '@/lib/services/dependency-health';
import {keepStackCheck} from '@/lib/services/stack-checks';

type Context = {params: Promise<{token: string}>};

/**
 * POST /api/stack-checks/:token/application → 201 `{ app: AppDetail }` ([91] "Keep watching this, free"): the checked
 * packages become an in-house application of the signed-in person's workspace, owned by them. Only a person signed in
 * themselves (not an API key or an AI agent). Afterwards its dependencies are checked, for a bounded time.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {token} = await params;
  return handle(
    request,
    async ({db, workspaceId, session, actor}) => {
      const app = await keepStackCheck(db, workspaceId, signedInPerson(session).userId, token, actor);
      return created({app}, {kind: RESOURCE_KIND.app, id: app.id});
    },
    {afterCommit: ({db, workspaceId}, result) => checkAfterWrite(db, workspaceId, (result.body as {app: {id: string}}).app.id)},
  );
}
