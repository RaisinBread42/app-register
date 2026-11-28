'use server';

import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {ROUTES, SESSION_COOKIE} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {publicApiClient, type FirstAdminInput, type SessionStart} from '@/lib/ui/api-client';
import {safeNextPath} from '@/lib/ui/ui-access';

/**
 * [37] Signing in and first-run setup. The session token goes into an httpOnly cookie
 * (no script can read it), SameSite=Lax, Secure in production, ending with the session.
 */

export async function signInAction(email: string, password: string, next: string | null): Promise<ActionResult> {
  let session: SessionStart | undefined;
  const result = await runAction(async () => {
    session = await publicApiClient().signIn(email, password);
  });
  if (!result.ok || !session) {
    return result;
  }
  await keepSession(session);
  redirect(safeNextPath(next, ROUTES.home));
}

export async function setUpAction(input: FirstAdminInput): Promise<ActionResult> {
  let session: SessionStart | undefined;
  const result = await runAction(async () => {
    session = await publicApiClient().setUp(input);
  });
  if (!result.ok || !session) {
    return result;
  }
  await keepSession(session);
  redirect(ROUTES.home);
}

async function keepSession(session: SessionStart): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: ROUTES.home,
    expires: new Date(session.expiresAt),
  });
}
