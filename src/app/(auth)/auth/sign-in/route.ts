import {redirect} from 'next/navigation';
import {ROUTES, SIGN_IN_ERROR, UI_QUERY} from '@/lib/constants';
import {cognitoSettingsOrLog, isCognitoSignIn} from '@/lib/auth-provider';
import {signInWithError} from '@/lib/ui/cognito-callback';
import {startCognitoSignIn} from '@/lib/ui/cognito-flow';
import {keepCognitoFlow} from '@/lib/ui/session-cookie';
import {safeNextPath} from '@/lib/ui/ui-access';

export const dynamic = 'force-dynamic';

/**
 * GET /auth/sign-in?next= ([82]): "Sign in or create an account" leads here. With Cognito sign-in set up, it starts a
 * fresh flow (PKCE verifier, state, nonce and the page to return to, in a short-lived httpOnly cookie) and sends the
 * browser to Cognito managed login. Half set up: back to sign-in, saying so; the log names what is missing.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isCognitoSignIn()) {
    redirect(ROUTES.signIn);
  }
  const settings = cognitoSettingsOrLog();
  if (!settings) {
    redirect(signInWithError(SIGN_IN_ERROR.notConfigured));
  }
  const next = safeNextPath(new URL(request.url).searchParams.get(UI_QUERY.next), ROUTES.home);
  const {url, flow} = startCognitoSignIn(settings, next);
  await keepCognitoFlow(flow);
  redirect(url);
}
