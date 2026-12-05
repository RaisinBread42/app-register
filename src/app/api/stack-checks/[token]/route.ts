import {handlePublic, ok} from '@/lib/api/http';
import {getStackCheck} from '@/lib/services/stack-checks';

type Context = {params: Promise<{token: string}>};

/** GET /api/stack-checks/:token → `{ check: StackCheck }` ([91]): a shared result, for anyone with the link; 404 once it expired. */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {token} = await params;
  return handlePublic(request, async ({db}) => ok({check: await getStackCheck(db, token)}));
}
