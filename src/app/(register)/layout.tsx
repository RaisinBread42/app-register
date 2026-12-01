import {redirect} from 'next/navigation';
import {HTTP_STATUS, ROUTES} from '@/lib/constants';
import {isCognitoSignIn} from '@/lib/auth-provider';
import {ApiError, apiClient, type SignedInUser} from '@/lib/ui/api-client';
import {openCount, todayQueue} from '@/lib/ui/notice-inbox';
import {RegisterShell, type NavCounts} from './_components/RegisterShell';

/** Every register page reads live data from the API on each request. */
export const dynamic = 'force-dynamic';

export default async function RegisterLayout({children}: {children: React.ReactNode}) {
  const user = await signedInUser();
  return (
    <RegisterShell counts={await navCounts()} user={user} hasDemoData={await hasDemoData()} hasPasswordSignIn={!isCognitoSignIn()}>
      {children}
    </RegisterShell>
  );
}

/** [37] Who is signed in; an ended or missing session goes to sign in. */
async function signedInUser(): Promise<SignedInUser> {
  let user: SignedInUser | null = null;
  try {
    user = (await apiClient().currentSession()).user;
  } catch (error) {
    if (!(error instanceof ApiError && error.status === HTTP_STATUS.unauthorized)) {
      throw error;
    }
  }
  if (!user) {
    redirect(ROUTES.signIn);
  }
  return user;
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
