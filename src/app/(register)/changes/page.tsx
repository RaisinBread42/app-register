import {UI_QUERY, UI_QUERY_ON} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {keysFor} from '../_components/idempotency-keys';
import {ChangesView} from './ChangesView';

/** [85] New this week (mockup 3): what the sync engine needs a person to decide, then what it recorded and closed for them. */
export default async function ChangesPage({searchParams}: {searchParams: Promise<Record<string, string | undefined>>}) {
  const changes = await apiClient().listChanges();
  const isAll = (await searchParams)[UI_QUERY.all] === UI_QUERY_ON;
  return (
    <ChangesView
      changes={changes}
      isAll={isAll}
      now={new Date().toISOString()}
      keys={{accept: keysFor(changes.proposals), ignore: keysFor(changes.proposals)}}
    />
  );
}
