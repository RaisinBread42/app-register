import {API_HEADER} from '@/lib/constants';
import {created, handlePublic, jsonObject} from '@/lib/api/http';
import {cognitoSettingsOrLog, isCognitoSignIn} from '@/lib/auth-provider';
import {visitorAddress} from '@/lib/rate-limit';
import {signInWithCognito, type CognitoSignInInput} from '@/lib/services/cognito-sign-in';
import {NotFoundError, UnauthorizedError} from '@/lib/services/errors';

/**
 * POST /api/sessions/cognito `{ code, codeVerifier, nonce, workspaceName? }` → 201 `{ token, expiresAt, workspace }` ([82]).
 * No token needed. The UI server calls it from `/auth/callback` after checking the state: it exchanges the code with
 * Cognito (PKCE), verifies the ID token and starts an App Register session in the person's starting workspace. Someone
 * in no workspace gets a 403 (`no-workspace`), unless they named one to start ([111]): then it is made, with them as its
 * Admin, rate limited per person and per visitor address (the last X-Forwarded-For entry; 429). 404 unless
 * AUTH_PROVIDER is `cognito`; 401 when any check fails; 403 when the email is not verified.
 */
export function POST(request: Request): Promise<Response> {
  return handlePublic(request, async ({db, body}) => {
    if (!isCognitoSignIn()) {
      throw new NotFoundError('Sign-in with AWS Cognito is off');
    }
    const settings = cognitoSettingsOrLog();
    if (!settings) {
      throw new UnauthorizedError('Sign-in with AWS Cognito is not set up yet');
    }
    const visitor = visitorAddress(request.headers.get(API_HEADER.forwardedFor));
    return created(await signInWithCognito(db, settings, jsonObject<CognitoSignInInput>(body), fetch, new Date(), visitor));
  });
}
