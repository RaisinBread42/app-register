import {redirect} from 'next/navigation';
import {API_HEADER} from '@/lib/constants';
import {visitorAddress} from '@/lib/rate-limit';
import {publicApiClient} from '@/lib/ui/api-client';
import {finishCognitoSignIn} from '@/lib/ui/cognito-callback';
import {forgetSignInReference, keepSession, keepSignInReference, takeCognitoFlow} from '@/lib/ui/session-cookie';

export const dynamic = 'force-dynamic';

/**
 * GET /auth/callback?code=&state= ([82]): where Cognito managed login sends the browser back. The flow cookie is read
 * once and deleted; the state must match it; the API then exchanges the code (PKCE) and verifies the ID token. The
 * App Register session goes into its httpOnly cookie, and the browser goes on (`cognito-callback.ts`). [111] The
 * visitor's address goes to the API for the rate limit on starting a workspace. Someone in no workspace yet goes to the
 * sign-in page with the API's short-lived reference to them kept for it (the page asks for their invitations with it);
 * once a sign-in gives a session (they joined or started a workspace), the reference goes.
 */
export async function GET(request: Request): Promise<Response> {
  const flow = await takeCognitoFlow();
  const client = publicApiClient();
  const visitor = visitorAddress(request.headers.get(API_HEADER.forwardedFor));
  const {session, destination, signInReference} = await finishCognitoSignIn(flow, new URL(request.url).searchParams, (input) =>
    client.signInWithCognito(input, visitor),
  );
  if (session) {
    await keepSession(session);
    await forgetSignInReference();
  }
  if (signInReference) {
    await keepSignInReference(signInReference);
  }
  redirect(destination);
}
