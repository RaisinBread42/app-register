import {redirect} from 'next/navigation';
import {HTTP_STATUS, ROUTES} from '@/lib/constants';
import {ApiError, apiClient, type SignedInUser} from '@/lib/ui/api-client';
import {openCount} from '@/lib/ui/notice-inbox';
import {RegisterShell} from './_components/RegisterShell';

/** Every register page reads live data from the API on each request. */
export const dynamic = 'force-dynamic';

export default async function RegisterLayout({children}: {children: React.ReactNode}) {
  const user = await signedInUser();
  return (
    <RegisterShell openNotices={await openNoticeCount()} user={user} hasDemoData={await hasDemoData()}>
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

/** Notices that need attention, for the side nav; the nav simply shows no count if the API is unreachable. */
async function openNoticeCount(): Promise<number | null> {
  try {
    return openCount(await apiClient().listNotices());
  } catch {
    return null;
  }
}

/** [38] Whether the workspace holds demo data, so every page can say so; null when the API cannot answer (every page then warns). */
async function hasDemoData(): Promise<boolean | null> {
  try {
    return (await apiClient().getOnboarding()).demoLoadedAt !== null;
  } catch {
    return null;
  }
}
