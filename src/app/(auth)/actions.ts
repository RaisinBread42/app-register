'use server';

import {redirect} from 'next/navigation';
import {ROUTES} from '@/lib/constants';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {publicApiClient, type FirstAdminInput, type SessionStart} from '@/lib/ui/api-client';
import {keepSession} from '@/lib/ui/session-cookie';
import {safeNextPath} from '@/lib/ui/ui-access';

/** [37] Signing in and first-run setup. The session token goes into an httpOnly cookie (`session-cookie.ts`). */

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

/** [91] `next`: where to go once set up (only a path on this site), such as keeping a stack check. */
export async function setUpAction(input: FirstAdminInput, next: string | null = null): Promise<ActionResult> {
  let session: SessionStart | undefined;
  const result = await runAction(async () => {
    session = await publicApiClient().setUp(input);
  });
  if (!result.ok || !session) {
    return result;
  }
  await keepSession(session);
  redirect(safeNextPath(next, ROUTES.home));
}
