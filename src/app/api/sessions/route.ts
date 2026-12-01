import {created, handlePublic, jsonObject} from '@/lib/api/http';
import {assertPasswordSignIn} from '@/lib/auth-provider';
import {signIn} from '@/lib/services/sessions';

/**
 * POST /api/sessions `{ email, password }` → 201 `{ token, expiresAt, user, workspace }` ([37]).
 * No token needed. The token is the bearer for every later request; the UI keeps it in an
 * httpOnly cookie. A wrong email or password is a 401 that never says which was wrong. [82] 404 with Cognito sign-in.
 */
export function POST(request: Request): Promise<Response> {
  return handlePublic(request, async ({db, body}) => {
    assertPasswordSignIn();
    return created(await signIn(db, jsonObject(body)));
  });
}
