import {redirect} from 'next/navigation';
import {ROUTES, UI_QUERY} from '@/lib/constants';
import {publicApiClient} from '@/lib/ui/api-client';
import {AuthCard} from '../AuthCard';
import {SignInForm} from './SignInForm';

export const dynamic = 'force-dynamic';

/** [37] Sign in with your own email and password. Before any user exists, first-run setup comes first. */
export default async function SignInPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  if (await publicApiClient().isSetupNeeded()) {
    redirect(ROUTES.setup);
  }
  const next = (await searchParams)[UI_QUERY.next];
  return (
    <AuthCard title="Sign in" subtitle="Use the email and password your Admin gave you.">
      <SignInForm next={typeof next === 'string' ? next : null} />
    </AuthCard>
  );
}
