import {HTTP_STATUS, ROUTES, STACK_CHECK_RESULT_DAYS, UI_QUERY} from '@/lib/constants';
import {ApiError, apiClient, publicApiClient, type StackCheck} from '@/lib/ui/api-client';
import {AuthCard} from '../../(auth)/AuthCard';
import {GoneLink} from '../r/[token]/GoneLink';
import {KeepForm} from './KeepForm';

export const dynamic = 'force-dynamic';

/**
 * [91] "Keep watching this, free", after signing in or up: the proxy sent a signed-out visitor to sign in with this page
 * as the way back, so the result's token survives sign-up. One action makes the checked packages an application here.
 */
export default async function KeepCheckPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const token = (await searchParams)[UI_QUERY.result];
  const check = typeof token === 'string' ? await readCheck(token) : null;
  if (typeof token !== 'string' || !check) {
    return (
      <AuthCard title="This result is no longer available" subtitle={`Shared results are kept for ${STACK_CHECK_RESULT_DAYS} days. Run the free check again, then keep watching it.`}>
        <GoneLink href={ROUTES.check} />
      </AuthCard>
    );
  }
  const {workspace} = await apiClient().currentSession();
  const name = check.projectName ?? 'this stack';
  const packages = `${check.packages.length} ${check.packages.length === 1 ? 'package becomes' : 'packages become'}`;
  return (
    <AuthCard title={`Keep watching ${name}`} subtitle={`Its ${packages} an application in ${workspace.name}, checked every day. You are its owner.`}>
      <KeepForm token={token} workspaceName={workspace.name} idempotencyKey={crypto.randomUUID()} />
    </AuthCard>
  );
}

async function readCheck(token: string): Promise<StackCheck | null> {
  try {
    return await publicApiClient().getStackCheck(token);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      return null;
    }
    throw error;
  }
}
