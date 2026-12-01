import {created, handlePublic, jsonObject} from '@/lib/api/http';
import {cognitoSettingsOrLog, isCognitoSignIn} from '@/lib/auth-provider';
import {signInWithCognito, type CognitoSignInInput} from '@/lib/services/cognito-sign-in';
import {NotFoundError, UnauthorizedError} from '@/lib/services/errors';

/**
 * POST /api/sessions/cognito `{ code, codeVerifier, nonce }` → 201 `{ token, expiresAt, workspace }` ([82]). No token
 * needed. The UI server calls it from `/auth/callback` after checking the state: it exchanges the code with Cognito
 * (PKCE), verifies the ID token and starts an App Register session in the person's starting workspace (someone new with
 * no invitation gets one of their own). 404 unless AUTH_PROVIDER is `cognito`; 401 when any check fails; 403 when the
 * email is not verified.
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
    return created(await signInWithCognito(db, settings, jsonObject<CognitoSignInInput>(body)));
  });
}
