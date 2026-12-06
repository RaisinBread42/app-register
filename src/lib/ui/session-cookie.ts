import {cookies} from 'next/headers';
import {COGNITO_FLOW_COOKIE, COGNITO_SIGN_IN_REFERENCE_COOKIE, COGNITO_SIGNED_IN_AS_MINUTES, ROUTES, SESSION_COOKIE} from '@/lib/constants';
import {COGNITO_FLOW_SECONDS, flowCookieValue, readFlowCookie, type CognitoFlow} from './cognito-flow';

/**
 * [37] The session token lives in an httpOnly cookie (no script can read it), SameSite=Lax, Secure in production,
 * ending with the session. [82] So does a Cognito sign-in's flow, scoped to the callback path and read only once.
 */

const isSecure = () => process.env.NODE_ENV === 'production';

export async function keepSession(session: {token: string; expiresAt: string | Date}): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(),
    path: ROUTES.home,
    expires: new Date(session.expiresAt),
  });
}

export async function keepCognitoFlow(flow: CognitoFlow): Promise<void> {
  (await cookies()).set(COGNITO_FLOW_COOKIE, flowCookieValue(flow), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(),
    path: ROUTES.authCallback,
    maxAge: COGNITO_FLOW_SECONDS,
  });
}

/** The flow this browser started, once: the cookie is deleted as it is read, so a replayed callback finds none. */
export async function takeCognitoFlow(): Promise<CognitoFlow | null> {
  const jar = await cookies();
  const flow = readFlowCookie(jar.get(COGNITO_FLOW_COOKIE)?.value);
  jar.delete({name: COGNITO_FLOW_COOKIE, path: ROUTES.authCallback});
  return flow;
}

/**
 * [82][111] Someone Cognito signed in who is in no workspace yet: only the API's sealed, short-lived reference to them,
 * for the sign-in page, which asks the API for their email and every open invitation each time it renders. No email
 * and no invitation in any cookie, so nothing a stranger chooses (names, how many) can crowd an invitation out.
 */
export async function keepSignInReference(reference: string): Promise<void> {
  (await cookies()).set(COGNITO_SIGN_IN_REFERENCE_COOKIE, reference, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(),
    path: ROUTES.signIn,
    maxAge: COGNITO_SIGNED_IN_AS_MINUTES * 60,
  });
}

export async function signInReference(): Promise<string | null> {
  return (await cookies()).get(COGNITO_SIGN_IN_REFERENCE_COOKIE)?.value ?? null;
}

/** [111] The reference goes on sign-out and once a sign-in gives a session, so the next person here sees no one's. */
export async function forgetSignInReference(): Promise<void> {
  (await cookies()).delete({name: COGNITO_SIGN_IN_REFERENCE_COOKIE, path: ROUTES.signIn});
}
