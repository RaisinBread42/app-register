import {redirect} from 'next/navigation';
import {appVersion} from '@/lib/app-version';
import {HTTP_STATUS, ROUTES} from '@/lib/constants';
import {isCognitoSignIn} from '@/lib/auth-provider';
import {ApiError, apiClient, type CurrentSession, type MyInvitation, type MyWorkspace, type SignedInUser} from '@/lib/ui/api-client';
import {openCount, todayQueue} from '@/lib/ui/notice-inbox';
import {NewVersionPrompt} from './_components/NewVersionPrompt';
import {RegisterShell, type NavCounts} from './_components/RegisterShell';

/** Every register page reads live data from the API on each request. */
export const dynamic = 'force-dynamic';

export default async function RegisterLayout({children}: {children: React.ReactNode}) {
  const {user, workspace} = await signedInSession();
  const workspaces = {current: workspace, mine: await myWorkspaces(), invitations: await myInvitations()};
  return (
    <RegisterShell counts={await navCounts()} user={user} workspaces={workspaces} hasDemoData={await hasDemoData()} hasPasswordSignIn={!isCognitoSignIn()}>
      {children}
      {/* [149] Asks to reload once a newer version is deployed: the version this page was rendered with. */}
      <NewVersionPrompt version={appVersion()} />
    </RegisterShell>
  );
}

/** [37] Who is signed in, and [81] in which workspace; an ended or missing session goes to sign in. */
async function signedInSession(): Promise<{user: SignedInUser; workspace: CurrentSession['workspace']}> {
  let session: CurrentSession | null = null;
  try {
    session = await apiClient().currentSession();
  } catch (error) {
    if (!(error instanceof ApiError && error.status === HTTP_STATUS.unauthorized)) {
      throw error;
    }
  }
  if (!session?.user) {
    redirect(ROUTES.signIn);
  }
  return {user: session.user, workspace: session.workspace};
}

/** [81] The person's workspaces for the switcher; none when the API cannot answer (the switcher still offers Create). */
async function myWorkspaces(): Promise<MyWorkspace[]> {
  try {
    return await apiClient().listMyWorkspaces();
  } catch {
    return [];
  }
}

/** [111] The person's open invitations, to join from the switcher: only with Cognito sign-in; none when the API cannot answer. */
async function myInvitations(): Promise<MyInvitation[]> {
  if (!isCognitoSignIn()) {
    return [];
  }
  try {
    return await apiClient().listMyInvitations();
  } catch {
    return [];
  }
}

/**
 * [77] The side nav's counts: what needs you today (the Overview's count), the active applications, and the open
 * notices. Each is null, and the nav shows no count, when the API cannot answer.
 */
async function navCounts(): Promise<NavCounts> {
  const [notices, apps] = await Promise.allSettled([apiClient().listNotices(), apiClient().listApps()]);
  return {
    today: notices.status === 'fulfilled' ? todayQueue(notices.value).length : null,
    apps: apps.status === 'fulfilled' ? apps.value.length : null,
    notices: notices.status === 'fulfilled' ? openCount(notices.value) : null,
  };
}

/** [38] Whether the workspace holds demo data, so every page can say so; null when the API cannot answer (every page then warns). */
async function hasDemoData(): Promise<boolean | null> {
  try {
    return (await apiClient().getOnboarding()).demoLoadedAt !== null;
  } catch {
    return null;
  }
}
