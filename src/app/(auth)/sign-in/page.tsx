import {redirect} from 'next/navigation';
import {HTTP_STATUS, ROUTES, SIGN_IN_ERROR, SIGN_IN_ERRORS, UI_QUERY, type SignInError} from '@/lib/constants';
import {isCognitoSignIn} from '@/lib/auth-provider';
import {ApiError, publicApiClient, type WaitingForWorkspace} from '@/lib/ui/api-client';
import {signInReference} from '@/lib/ui/session-cookie';
import {AuthCard} from '../AuthCard';
import {CognitoSignIn, NoWorkspace} from './CognitoSignIn';
import {SignInForm} from './SignInForm';

export const dynamic = 'force-dynamic';

/** [82] Why signing in with AWS Cognito did not work, in words; never what Cognito or the token said. */
const SIGN_IN_ERROR_TEXT: Record<SignInError, string> = {
  [SIGN_IN_ERROR.notConfigured]: 'Signing in with AWS Cognito is not set up yet. Ask your administrator.',
  [SIGN_IN_ERROR.failed]: 'Something went wrong while signing you in. Please try again.',
  [SIGN_IN_ERROR.expired]: 'Your sign-in took too long or was already used. Please sign in again.',
  [SIGN_IN_ERROR.unverifiedEmail]: 'Confirm your email address first, then sign in again.',
  [SIGN_IN_ERROR.linkedElsewhere]: 'This account is linked to a different sign-in. Ask an Admin.',
  [SIGN_IN_ERROR.emailTaken]: 'Your email address belongs to another account in App Register. Ask an Admin.',
  [SIGN_IN_ERROR.noWorkspace]: "You're signed in, but you're not in any workspace yet. Start a free one: you will be its Admin.",
  [SIGN_IN_ERROR.tooManyWorkspaces]: 'Too many workspaces were started in the last hour. Please try again later.',
  [SIGN_IN_ERROR.invitationClosed]: 'That invitation is no longer open: it was used, withdrawn or has expired. Sign in again to see the invitations you have.',
};

/** [111] Someone signed in with no workspace joins one they are invited to, or starts their own: the words name their email. */
function noWorkspaceText(email: string, isInvited: boolean): string {
  const what = isInvited ? 'Join a workspace you are invited to, or start a free one of your own.' : 'Start a free one: you will be its Admin.';
  return `You're signed in as ${email}, but you're not in any workspace yet. ${what}`;
}

/**
 * [111] Who signed in with no workspace, and every open invitation of theirs, read from the API each time the page
 * renders, by the reference their sign-in left; null once it has ended (they sign in again).
 */
async function waitingForWorkspace(): Promise<WaitingForWorkspace | null> {
  const reference = await signInReference();
  if (!reference) {
    return null;
  }
  try {
    return await publicApiClient().waitingForWorkspace(reference);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.unauthorized) {
      return null;
    }
    throw error;
  }
}

/**
 * [37] Sign in with your own email and password. Before any user exists, first-run setup comes first.
 * [82] With AUTH_PROVIDER=cognito, one action leads to AWS Cognito managed login instead; no password here, no setup.
 * [111] There anyone can sign up and start a free workspace: someone signed in who is in no workspace joins one they are
 * invited to (first, when they have any) or names theirs here.
 */
export default async function SignInPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const query = await searchParams;
  const nextParam = query[UI_QUERY.next];
  const next = typeof nextParam === 'string' ? nextParam : null;
  if (isCognitoSignIn()) {
    const reason = query[UI_QUERY.signInError];
    const waiting = reason === SIGN_IN_ERROR.noWorkspace ? await waitingForWorkspace() : null;
    if (waiting) {
      const isInvited = waiting.invitations.length > 0;
      return (
        <AuthCard title={isInvited ? "You're invited" : 'Create your workspace'} subtitle={noWorkspaceText(waiting.email, isInvited)}>
          <NoWorkspace invitations={waiting.invitations} />
        </AuthCard>
      );
    }
    // Back on the page after the sign-in's reference ended: they sign in again to see their invitations.
    const shown = reason === SIGN_IN_ERROR.noWorkspace ? SIGN_IN_ERROR.expired : reason;
    const error = SIGN_IN_ERRORS.includes(shown as SignInError) ? SIGN_IN_ERROR_TEXT[shown as SignInError] : null;
    const start = next ? `${ROUTES.cognitoSignIn}?${new URLSearchParams({[UI_QUERY.next]: next})}` : ROUTES.cognitoSignIn;
    return (
      <AuthCard title="Sign in" subtitle="Anyone can sign up and start a free workspace. Sign in, or create your account, on the AWS Cognito sign-in page.">
        <CognitoSignIn href={start} error={error} />
      </AuthCard>
    );
  }
  if (await publicApiClient().isSetupNeeded()) {
    // [91] Setup is the first sign-up: where the visitor was going (keeping a stack check) survives it.
    redirect(next ? `${ROUTES.setup}?${new URLSearchParams({[UI_QUERY.next]: next})}` : ROUTES.setup);
  }
  return (
    <AuthCard title="Sign in" subtitle="Use the email and password your Admin gave you.">
      <SignInForm next={next} />
    </AuthCard>
  );
}
