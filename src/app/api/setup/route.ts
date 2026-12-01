import {created, handlePublic, jsonObject, ok} from '@/lib/api/http';
import {assertPasswordSignIn, isCognitoSignIn} from '@/lib/auth-provider';
import {ENV} from '@/lib/constants';
import {startSession} from '@/lib/services/sessions';
import {createFirstAdmin, getUser, isSetupNeeded, type FirstAdminInput} from '@/lib/services/users';
import {getWorkspace} from '@/lib/services/workspaces';

/** GET /api/setup → `{ isNeeded }` ([37]): true until the first user exists. No token needed. [82] Never with Cognito sign-in. */
export function GET(request: Request): Promise<Response> {
  return handlePublic(request, async ({db}) => ok({isNeeded: !isCognitoSignIn() && (await isSetupNeeded(db))}));
}

/**
 * POST /api/setup `{ setupPassword, name, email, password }` → 201 `{ token, expiresAt, user, workspace }` ([37]).
 * Creates the first Admin, signed in at once. `setupPassword` is the old shared UI_PASSWORD;
 * with none set, setup is locked (403). Refused once any user exists (400). [82] 404 with Cognito sign-in.
 */
export function POST(request: Request): Promise<Response> {
  return handlePublic(request, async ({db, body}) => {
    assertPasswordSignIn();
    const {userId, workspaceId} = await createFirstAdmin(db, jsonObject<FirstAdminInput>(body), process.env[ENV.uiPassword]);
    const session = await startSession(db, userId, workspaceId);
    const {id, name, email, role} = await getUser(db, workspaceId, userId);
    return created({...session, user: {id, name, email, role}, workspace: await getWorkspace(db, workspaceId)});
  });
}
