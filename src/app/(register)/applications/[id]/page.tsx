import {APP_ACTIVITY_LIMIT, APP_TAB, SCORE_HISTORY_SHOWN, UI_QUERY} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {apiClient} from '@/lib/ui/api-client';
import {appTab, textParam, type SearchParams} from '@/lib/ui/list-filters';
import {keysFor} from '../../_components/idempotency-keys';
import {AppDetailView} from './AppDetailView';
import {loadApp} from './load-app';

type Props = {params: Promise<{id: string}>; searchParams: Promise<SearchParams>};

export default async function AppPage({params, searchParams}: Props) {
  const [{id}, query] = await Promise.all([params, searchParams]);
  const client = apiClient();
  const tab = appTab(query[UI_QUERY.tab]);
  /** [128] "Older deploys" opens the Deploys tab at the report before this one. */
  const deploysBefore = textParam(query, UI_QUERY.before);
  // All at once; notices and activity are secondary, so if either fails the page still shows the app.
  const [app, catalog, notices, activity, repository, credentials, relationships, apps, scoreHistory, access, people, deploys, lastDeployed] = await Promise.all([
    loadApp(id),
    client.getHostingCatalog(),
    client.listNotices({appId: id}).catch(() => null),
    client.listAuditEvents({appId: id, limit: APP_ACTIVITY_LIMIT}).catch(() => null),
    client.getRepository(id).catch(() => null),
    // [42] Only an Admin may list tokens; a Member simply gets none to link with.
    client
      .listSourceCredentials()
      .then(({credentials: all}) => all.filter((credential) => !credential.isRevoked))
      .catch(() => []),
    // [44] Secondary too: if they fail, the tab says so and the rest of the page still shows.
    client.listRelationships(id).catch(() => null),
    client.listApps().catch(() => []),
    // [45] Secondary too: the Activity tab says so if it fails. Only the latest changes reach the page.
    client
      .getScoreHistory(id)
      .then((snapshots) => snapshots.slice(-SCORE_HISTORY_SHOWN))
      .catch(() => null),
    // [79] Secondary too: the People with access tab says so if it fails.
    client.listAccess(id).catch(() => null),
    client.listPeople().catch(() => []),
    // [128] Secondary too: the Deploys tab says so if it fails. Its history is read only while that tab is open; the
    // header's Last deployed, one small query, on every tab (left out if it fails).
    tab === APP_TAB.deploys ? client.listDeployReports(id, deploysBefore || undefined).catch(() => null) : null,
    client.getLastDeployed(id).catch(() => null),
  ]);
  return (
    <AppDetailView
      app={app}
      notices={notices}
      activity={activity}
      catalog={catalog}
      repository={repository}
      credentials={credentials}
      relationships={relationships}
      scoreHistory={scoreHistory}
      access={access}
      people={people.map((person) => ({id: person.id, name: person.name}))}
      deploys={deploys}
      isOlderDeploysPage={deploysBefore !== ''}
      lastDeployed={lastDeployed}
      otherApps={apps.filter((other) => other.id !== id).map((other) => ({id: other.id, name: other.name}))}
      today={todayIso()}
      now={new Date().toISOString()}
      initialTab={tab}
      keys={{
        archive: crypto.randomUUID(),
        unarchive: crypto.randomUUID(),
        addDependency: crypto.randomUUID(),
        importDependencies: crypto.randomUUID(),
        addHosting: crypto.randomUUID(),
        addRelationship: crypto.randomUUID(),
        addAccess: crypto.randomUUID(),
        removeAccess: keysFor(access ?? []),
        saveContract: crypto.randomUUID(),
        recordDecision: crypto.randomUUID(),
        dependencies: keysFor(app.dependencies),
        hosting: keysFor(app.hosting),
      }}
    />
  );
}
