import type {Metadata} from 'next';
import {headers} from 'next/headers';
import {HTTP_STATUS, ROUTES, STACK_CHECK_RESULT_DAYS} from '@/lib/constants';
import {publicOriginOfPage} from '@/lib/public-origin';
import {ApiError, publicApiClient, type StackCheck} from '@/lib/ui/api-client';
import {AuthCard} from '../../../(auth)/AuthCard';
import {CheckView} from '../../CheckView';
import {GoneLink} from './GoneLink';

export const dynamic = 'force-dynamic';

/** A shared result is for the people it was sent to, not for search engines. */
export const metadata: Metadata = {title: 'Stack check result · App Register', robots: {index: false, follow: false}};

/** [91] A shared stack check result, for anyone with the link, for 30 days. */
export default async function SharedCheckPage({params}: {params: Promise<{token: string}>}) {
  const {token} = await params;
  const check = await readCheck(token);
  if (!check) {
    return (
      <AuthCard title="This result is no longer available" subtitle={`Shared results are kept for ${STACK_CHECK_RESULT_DAYS} days. Run the free check again to see where the stack stands today.`}>
        <GoneLink href={ROUTES.check} />
      </AuthCard>
    );
  }
  return <CheckView initial={{token, check}} origin={publicOriginOfPage(await headers())} now={new Date().toISOString()} />;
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
