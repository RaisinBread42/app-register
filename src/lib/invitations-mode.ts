/**
 * [81] Whether workspace invitations are on: only with Cognito sign-in ([82]), which checks that a person controls their
 * email. With password sign-in an email an Admin typed proves nothing, so inviting is refused and people are added in
 * Settings › Users. [82] brings `isCognitoSignIn` in `src/lib/auth-provider.ts`; this then calls it.
 */
export function areInvitationsOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.AUTH_PROVIDER === 'cognito';
}

/** Why inviting is refused with password sign-in, in the API's answer and on Settings › Workspace. */
export const INVITATIONS_NEED_COGNITO = 'Invitations need Cognito sign-in, which checks the email. Until then, add people in Settings › Users.';
