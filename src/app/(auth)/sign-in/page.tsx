import {redirect} from 'next/navigation';
import {ROUTES, SIGN_IN_ERROR, SIGN_IN_ERRORS, UI_QUERY, type SignInError} from '@/lib/constants';
import {isCognitoSignIn} from '@/lib/auth-provider';
import {publicApiClient} from '@/lib/ui/api-client';
import {signedInAs} from '@/lib/ui/session-cookie';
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
  [SIGN_IN_ERROR.tooManyWorkspaces]: 'Too many workspaces were started from here in the last hour. Please try again later.',
};

/** [111] Someone signed in with no workspace starts their own: the words name the email they signed in with. */
const noWorkspaceText = (email: string) => `You're signed in as ${email}, but you're not in any workspace yet. Start a free one: you will be its Admin.`;

/**
 * [37] Sign in with your own email and password. Before any user exists, first-run setup comes first.
 * [82] With AUTH_PROVIDER=cognito, one action leads to AWS Cognito managed login instead; no password here, no setup.
 * [111] There anyone can sign up and start a free workspace: someone signed in who is in no workspace names theirs here.
 */
export default async function SignInPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const query = await searchParams;
  const nextParam = query[UI_QUERY.next];
  const next = typeof nextParam === 'string' ? nextParam : null;
  if (isCognitoSignIn()) {
    const reason = query[UI_QUERY.signInError];
    if (reason === SIGN_IN_ERROR.noWorkspace) {
      const email = await signedInAs();
      return (
        <AuthCard title="Create your workspace" subtitle={email ? noWorkspaceText(email) : SIGN_IN_ERROR_TEXT[SIGN_IN_ERROR.noWorkspace]}>
          <NoWorkspace />
        </AuthCard>
      );
    }
    const error = SIGN_IN_ERRORS.includes(reason as SignInError) ? SIGN_IN_ERROR_TEXT[reason as SignInError] : null;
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
