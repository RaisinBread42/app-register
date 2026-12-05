import {cookies} from 'next/headers';
import {
  COGNITO_FLOW_COOKIE,
  COGNITO_INVITATIONS_COOKIE,
  COGNITO_INVITATIONS_COOKIE_MAX_BYTES,
  COGNITO_SIGNED_IN_AS_COOKIE,
  COGNITO_SIGNED_IN_AS_MINUTES,
  MEMBER_ROLES,
  ROUTES,
  SESSION_COOKIE,
} from '@/lib/constants';
import type {MyInvitation} from './api-client';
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
 * [82] The email of someone Cognito signed in who is in no workspace yet, and [111] their open invitations: only the
 * sign-in page reads them, for a few minutes, to name the email and offer Join for each invitation. A cookie holds a
 * few kilobytes, so it keeps the first (newest) invitations that fit and how many more there are.
 */
export async function keepSignedInAs(email: string, invitations: MyInvitation[] = []): Promise<void> {
  const jar = await cookies();
  const options = {httpOnly: true, sameSite: 'lax', secure: isSecure(), path: ROUTES.signIn, maxAge: COGNITO_SIGNED_IN_AS_MINUTES * 60} as const;
  const kept = invitationsThatFit(invitations);
  const waiting: InvitationsWaiting = {invitations: kept, more: invitations.length - kept.length};
  jar.set(COGNITO_SIGNED_IN_AS_COOKIE, email, options);
  jar.set(COGNITO_INVITATIONS_COOKIE, Buffer.from(JSON.stringify(waiting)).toString('base64url'), options);
}

/** [111] The invitations kept for the sign-in page, newest first, and how many more did not fit in the cookie. */
export type InvitationsWaiting = {invitations: MyInvitation[]; more: number};

function invitationsThatFit(invitations: MyInvitation[]): MyInvitation[] {
  let bytes = 0;
  const kept: MyInvitation[] = [];
  for (const invitation of invitations) {
    bytes += Buffer.byteLength(JSON.stringify(invitation)) + 1;
    if (bytes > COGNITO_INVITATIONS_COOKIE_MAX_BYTES) {
      break;
    }
    kept.push(invitation);
  }
  return kept;
}

export async function signedInAs(): Promise<string | null> {
  return (await cookies()).get(COGNITO_SIGNED_IN_AS_COOKIE)?.value ?? null;
}

/** [111] The open invitations kept with `keepSignedInAs`; none when the cookie is missing or not one this server wrote. */
export async function invitationsWaiting(): Promise<InvitationsWaiting> {
  const value = (await cookies()).get(COGNITO_INVITATIONS_COOKIE)?.value;
  try {
    const waiting = JSON.parse(Buffer.from(value ?? '', 'base64url').toString()) as Partial<InvitationsWaiting> | null;
    const invitations = Array.isArray(waiting?.invitations) ? waiting.invitations.filter(isInvitation) : [];
    return {invitations, more: Number.isSafeInteger(waiting?.more) ? Math.max(0, waiting?.more as number) : 0};
  } catch {
    return {invitations: [], more: 0};
  }
}

function isInvitation(value: unknown): value is MyInvitation {
  const invitation = value as Partial<MyInvitation> | null;
  return (
    typeof invitation?.id === 'string' &&
    typeof invitation.workspaceName === 'string' &&
    MEMBER_ROLES.includes(invitation.role as MyInvitation['role']) &&
    (invitation.invitedBy === null || typeof invitation.invitedBy === 'string')
  );
}
