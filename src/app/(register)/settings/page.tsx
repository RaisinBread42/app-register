import {headers} from 'next/headers';
import {VStack} from '@astryxdesign/core/VStack';
import {MEMBER_ROLE, PLAN_ALLOWANCE, MEMBER_SETTINGS_SECTIONS, SETTINGS_SECTION, SETTINGS_SECTIONS, SOURCE_PROVIDER, UI_QUERY, type SettingsSection} from '@/lib/constants';
import {isCognitoSignIn} from '@/lib/auth-provider';
import {publicOriginOfPage} from '@/lib/public-origin';
import {areInvitationsOn} from '@/lib/invitations-mode';
import {apiClient} from '@/lib/ui/api-client';
import {settingsSection, type SearchParams} from '@/lib/ui/list-filters';
import {keysFor} from '../_components/idempotency-keys';
import {AgentConnectionsSection} from './AgentConnectionsSection';
import {ApiKeysSection} from './ApiKeysSection';
import {MonitoringSourcesSection} from './MonitoringSourcesSection';
import {PeopleSection} from './PeopleSection';
import {DataSection} from './DataSection';
import {DigestSection} from './DigestSection';
import {SourcesAndSyncing} from './SourcesAndSyncing';
import {fullAllowance} from '@/lib/ui/plan-limits';
import {NotificationsSection} from './NotificationsSection';
import {NoticeSummariesSection} from './NoticeSummariesSection';
import {ScoringSection} from './ScoringSection';
import {SharingSection} from './SharingSection';
import {SettingsView} from './SettingsView';
import {UsersSection} from './UsersSection';
import {WorkspaceSection} from './WorkspaceSection';

/** Settings loads only the open section's data. A Member sees only the sections they may use ([37]). */
export default async function SettingsPage({searchParams}: {searchParams: Promise<SearchParams>}) {
  const {user, workspace} = await apiClient().currentSession();
  const sections = user?.role === MEMBER_ROLE.admin ? SETTINGS_SECTIONS : MEMBER_SETTINGS_SECTIONS;
  const asked = settingsSection((await searchParams)[UI_QUERY.section]);
  const section = sections.includes(asked) ? asked : sections[0];
  return (
    <SettingsView section={section} sections={sections}>
      {await sectionContent(section, user?.id ?? '', user?.role === MEMBER_ROLE.admin, workspace.name)}
    </SettingsView>
  );
}

async function sectionContent(section: SettingsSection, currentUserId: string, isAdmin: boolean, workspaceName: string) {
  const client = apiClient();
  if (section === SETTINGS_SECTION.workspace) {
    const [members, invitations] = await Promise.all([client.listUsers(), client.listInvitations()]);
    return (
      <WorkspaceSection
        name={workspaceName}
        members={members}
        invitations={invitations}
        currentUserId={currentUserId}
        canInvite={areInvitationsOn()}
        keys={{rename: crypto.randomUUID(), invite: crypto.randomUUID(), revoke: keysFor(invitations)}}
      />
    );
  }
  if (section === SETTINGS_SECTION.sharing) {
    const shareLinks = await client.listShareLinks();
    return <SharingSection shareLinks={shareLinks} keys={{create: crypto.randomUUID(), revoke: keysFor(shareLinks)}} />;
  }
  if (section === SETTINGS_SECTION.users) {
    const users = await client.listUsers();
    return <UsersSection users={users} currentUserId={currentUserId} keys={{add: crypto.randomUUID(), role: keysFor(users)}} canAddWithPassword={!isCognitoSignIn()} />;
  }
  if (section === SETTINGS_SECTION.people) {
    const [people, leavers] = await Promise.all([client.listPeople(), client.listLeavers().catch(() => [])]);
    return (
      <PeopleSection
        people={people}
        leavers={leavers}
        keys={{add: crypto.randomUUID(), reactivate: crypto.randomUUID(), edit: keysFor(people), markLeft: keysFor(people)}}
      />
    );
  }
  if (section === SETTINGS_SECTION.notifications) {
    const [view, digest, people] = await Promise.all([client.getNotifications(), client.getDigest(), client.listPeople()]);
    const options = people.map(({id, name}) => ({id, name}));
    return (
      <VStack gap={6}>
        <NotificationsSection view={view} people={options} keys={{save: crypto.randomUUID(), dryRun: crypto.randomUUID(), retry: crypto.randomUUID()}} />
        <DigestSection view={digest} people={options} />
      </VStack>
    );
  }
  if (section === SETTINGS_SECTION.data) {
    return <DataSection peopleWhoLeft={await client.listPeopleWhoLeft()} />;
  }
  if (section === SETTINGS_SECTION.scoring) {
    const [scoring, isSummarised] = await Promise.all([client.getScoringSettings(), client.getNoticeSummaries()]);
    return (
      <VStack gap={4}>
        <ScoringSection settings={scoring} saveKey={crypto.randomUUID()} />
        <NoticeSummariesSection isEnabled={isSummarised} saveKey={crypto.randomUUID()} />
      </VStack>
    );
  }
  if (section === SETTINGS_SECTION.agents) {
    return <AgentConnectionsSection sessions={await client.listAgentSessions()} isAdmin={isAdmin} />;
  }
  if (section === SETTINGS_SECTION.apiKeys) {
    const [apiKeys, apps] = await Promise.all([client.listApiKeys(), client.listApps()]);
    return <ApiKeysSection apiKeys={apiKeys} apps={apps.map(({id, name}) => ({id, name}))} createKey={crypto.randomUUID()} revokeKeys={keysFor(apiKeys)} />;
  }
  if (!isAdmin) {
    return <MonitoringSourcesSection sources={await client.listMonitoringSources()} />;
  }
  return adminSources(client);
}

/** [88] Sources and syncing for an Admin ([42] tokens are an Admin's to manage). */
async function adminSources(client: ReturnType<typeof apiClient>) {
  // [83] The plan only decides whether the upgrade card shows: if it cannot be read, the tokens show without it.
  const [connected, {credentials, isKeySet}, {azure}, plan, apps, entra, publicSources] = await Promise.all([
    client.listConnectedSources(),
    client.listSourceCredentials(),
    client.getAzure(),
    client.getPlan().catch(() => null),
    client.listApps(),
    client.getEntraConnection(),
    client.listMonitoringSources(),
  ]);
  return (
    <SourcesAndSyncing
      connected={connected}
      credentials={credentials}
      isKeySet={isKeySet}
      azure={azure}
      entra={entra}
      apps={apps.map(({id, name}) => ({id, name}))}
      publicSources={publicSources}
      fullSources={fullAllowance(plan, PLAN_ALLOWANCE.sources)}
      origin={publicOriginOfPage(await headers())}
      now={new Date().toISOString()}
      keys={{
        add: {[SOURCE_PROVIDER.github]: crypto.randomUUID(), [SOURCE_PROVIDER.azureDevOps]: crypto.randomUUID()},
        rotate: keysFor(credentials),
        revoke: keysFor(credentials),
        connect: {azure: crypto.randomUUID(), entra: crypto.randomUUID()},
        disconnectEntra: crypto.randomUUID(),
      }}
    />
  );
}
