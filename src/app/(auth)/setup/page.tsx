import {redirect} from 'next/navigation';
import {ROUTES, UI_QUERY} from '@/lib/constants';
import {publicApiClient} from '@/lib/ui/api-client';
import {AuthCard} from '../AuthCard';
import {SetupForm} from './SetupForm';

export const dynamic = 'force-dynamic';

/** [37] First-run setup: creates the first Admin. Once anyone exists, it sends you to sign in. [91] `?next=` is where to go afterwards. */
export default async function SetupPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const nextParam = (await searchParams)[UI_QUERY.next];
  if (!(await publicApiClient().isSetupNeeded())) {
    redirect(ROUTES.signIn);
  }
  return (
    <AuthCard title="Set up App Register" subtitle="Create the first Admin. They can then add everyone else.">
      <SetupForm next={typeof nextParam === 'string' ? nextParam : null} />
    </AuthCard>
  );
}
