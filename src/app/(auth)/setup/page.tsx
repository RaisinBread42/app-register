import {redirect} from 'next/navigation';
import {ROUTES} from '@/lib/constants';
import {publicApiClient} from '@/lib/ui/api-client';
import {AuthCard} from '../AuthCard';
import {SetupForm} from './SetupForm';

export const dynamic = 'force-dynamic';

/** [37] First-run setup: creates the first Admin. Once anyone exists, it sends you to sign in. */
export default async function SetupPage() {
  if (!(await publicApiClient().isSetupNeeded())) {
    redirect(ROUTES.signIn);
  }
  return (
    <AuthCard title="Set up App Register" subtitle="Create the first Admin. They can then add everyone else.">
      <SetupForm />
    </AuthCard>
  );
}
