import type {Metadata} from 'next';
import {headers} from 'next/headers';
import {publicOriginOfPage} from '@/lib/public-origin';
import {CheckView} from './CheckView';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {title: 'Free stack check · App Register'};

/** [91] The free public stack check: no sign-in (`src/proxy.ts` lets it through). */
export default async function CheckPage() {
  return <CheckView initial={null} origin={publicOriginOfPage(await headers())} now={new Date().toISOString()} />;
}
