import {HTTP_STATUS} from '@/lib/constants';
import {ApiError, apiClient} from '@/lib/ui/api-client';
import {historyApiQuery, historyViewFrom} from '@/lib/ui/governance-history';
import type {SearchParams} from '@/lib/ui/list-filters';
import {HistoryView} from './HistoryView';

/**
 * Governance › History ([50]): what changed across the portfolio over a period, a page at a time.
 * The filters are the URL. Only names reach the browser, never email addresses.
 */
export default async function GovernanceHistoryPage({searchParams}: {searchParams: Promise<SearchParams>}) {
  const view = historyViewFrom(await searchParams);
  const client = apiClient();
  const [history, active, archived, people] = await Promise.all([
    // A period or filter the API refuses (a backwards range, say) is shown as such, never as an empty history.
    client.governanceHistory(historyApiQuery(view)).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === HTTP_STATUS.badRequest) {
        return error.message;
      }
      throw error;
    }),
    client.listApps(),
    client.listArchivedApps(),
    client.listPeople(),
  ]);
  const byName = (a: {label: string}, b: {label: string}) => a.label.localeCompare(b.label);
  return (
    <HistoryView
      view={view}
      history={typeof history === 'string' ? null : history}
      error={typeof history === 'string' ? history : null}
      apps={[...active, ...archived].map(({id, name}) => ({value: id, label: name})).sort(byName)}
      owners={people.map(({id, name}) => ({value: id, label: name})).sort(byName)}
    />
  );
}
