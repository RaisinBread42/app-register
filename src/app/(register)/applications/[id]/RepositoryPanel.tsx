'use client';

import {useMemo, useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {createStaticSource, Typeahead, TypeaheadItem} from '@astryxdesign/core/Typeahead';
import {VStack} from '@astryxdesign/core/VStack';
import {MEMBER_ROLE, SOURCE_PROVIDER, SOURCE_PROVIDERS, type SourceProvider} from '@/lib/constants';
import type {Repository, RepositoryChoices, SourceCredential} from '@/lib/ui/api-client';
import {repositoryChoiceItems, repositoryListNote, repositoryNameHints, repositoryToLink, type RepositoryChoiceItem} from '@/lib/ui/app-detail';
import {formatDateTime} from '@/lib/ui/register-view';
import {linkRepositoryAction, listRepositoryChoicesAction, syncRepositoryAction, unlinkRepositoryAction} from '../../actions';
import {FootNote, PanelCard} from '../../_components/Cards';
import {useCurrentUser} from '../../_components/current-user';
import {FormError} from '../../_components/FormError';
import {useAction} from '../../_components/use-action';

const HOST_LABEL: Record<SourceProvider, string> = {[SOURCE_PROVIDER.github]: 'GitHub', [SOURCE_PROVIDER.azureDevOps]: 'Azure DevOps'};

/**
 * [42][43] The GitHub or Azure DevOps repository an application's dependencies come from: what was last read (metadata and which manifest
 * file), Sync now, and for an Admin, linking or unlinking with one of the workspace's read-only tokens. [113] The
 * Repository field offers the repositories the chosen token can see, read only when the Admin picks a token or asks
 * (List repositories, then Refresh), and still takes a typed name, which is what it falls back to when the list cannot
 * be read.
 */
export function RepositoryPanel({appId, repository, credentials, isReadOnly}: {appId: string; repository: Repository | null; credentials: SourceCredential[]; isReadOnly: boolean}) {
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const [provider, setProvider] = useState<SourceProvider>(credentials[0]?.provider ?? SOURCE_PROVIDER.github);
  const [repo, setRepo] = useState('');
  const tokens = credentials.filter((credential) => credential.provider === provider);
  const [credentialId, setCredentialId] = useState(tokens[0]?.id ?? '');
  // [113] The list read for the chosen token, the repository picked from it, and where to look for a token that names no organisation.
  const [choices, setChoices] = useState<RepositoryChoices | null>(null);
  const [picked, setPicked] = useState<RepositoryChoiceItem | null>(null);
  const [organization, setOrganization] = useState('');
  const [project, setProject] = useState('');
  const link = useAction();
  const list = useAction();
  const sync = useAction();
  const unlink = useAction();
  const isAzure = provider === SOURCE_PROVIDER.azureDevOps;
  const target = repositoryToLink(provider, picked?.auxiliaryData ?? null, repo);
  const token = credentials.find((credential) => credential.id === credentialId);
  const needsScope = token !== undefined && !token.organization;
  const hasScope = Boolean(organization.trim() && (!isAzure || project.trim()));
  const items = useMemo(() => repositoryChoiceItems(choices?.repositories ?? []), [choices]);
  const source = useMemo(() => createStaticSource(items), [items]);
  const capNote = choices ? repositoryListNote(choices) : null;
  const nameHints = repositoryNameHints(provider, repo, choices !== null);
  // Why the list is missing or short: said on the field and above it, never as "no repositories". A name can always be typed.
  const listWarning = list.error
    ? {title: 'Could not list the repositories: type the name instead', description: list.error}
    : capNote
      ? {title: 'Not every repository is listed', description: capNote}
      : null;

  const forgetList = () => {
    setChoices(null);
    setPicked(null);
    list.clearError();
  };
  /** Reads the list now: the token's own organisation, or the one named here for a token that names none. */
  const listRepositories = (id: string, scope: {organization?: string; project?: string}) => {
    forgetList();
    list.run(() => listRepositoryChoicesAction(id, scope), (result) => setChoices(result.choices ?? null));
  };
  /**
   * Picking a token (or a code host, which picks its first token) reads its list at once, unless it names no
   * organisation: then the Admin names one first. What was named for the token before is forgotten.
   */
  const pickToken = (id: string) => {
    setCredentialId(id);
    setOrganization('');
    setProject('');
    if (credentials.find((credential) => credential.id === id)?.organization) {
      listRepositories(id, {});
    } else {
      forgetList();
    }
  };

  if (!repository) {
    return (
      <PanelCard title="Source repository" subtitle="Link the GitHub or Azure DevOps repository to read its declared dependencies every day and on demand, read-only.">
        {!isAdmin ? (
          <Text size="sm" color="secondary">No repository is linked. An Admin can link one.</Text>
        ) : credentials.length === 0 ? (
          <Text size="sm" color="secondary">Add a read-only GitHub or Azure DevOps token in Settings › Sources and syncing first.</Text>
        ) : (
          <VStack gap={3}>
            <FormError error={link.error} />
            {listWarning && (
              <VStack role="status">
                <Banner status="warning" title={listWarning.title} description={listWarning.description} collapsible={false} />
              </VStack>
            )}
            <HStack gap={3} wrap="wrap" vAlign="end">
              <Selector
                label="Code host"
                options={SOURCE_PROVIDERS.filter((host) => credentials.some((credential) => credential.provider === host)).map((host) => ({value: host, label: HOST_LABEL[host]}))}
                value={provider}
                onChange={(value) => {
                  const next = (value as SourceProvider | null) ?? SOURCE_PROVIDER.github;
                  setProvider(next);
                  pickToken(credentials.find((credential) => credential.provider === next)?.id ?? '');
                }}
                width={180}
                isDisabled={list.isPending}
              />
              <Typeahead
                label="Repository"
                searchSource={source}
                value={picked}
                onChange={setPicked}
                onChangeQuery={setRepo}
                placeholder={choices ? `Search ${choices.repositories.length} repositories` : isAzure ? 'contoso/Portal/portal-web' : 'octo-org/portal'}
                description={nameHints.description}
                emptySearchText={nameHints.emptyText}
                renderItem={(item: RepositoryChoiceItem) => <TypeaheadItem item={item} description={item.auxiliaryData.isArchived ? 'Archived or disabled' : undefined} />}
                status={listWarning ? {type: 'warning'} : undefined}
                hasEntriesOnFocus
                width={260}
                isDisabled={isReadOnly}
              />
              <Selector label="Token" options={tokens.map((credential) => ({value: credential.id, label: `${credential.label} (…${credential.hint})`}))} value={credentialId} onChange={(value) => pickToken(value ?? '')} width={260} isDisabled={list.isPending} />
              {needsScope && (
                <TextInput
                  label={isAzure ? 'Organization' : 'Organisation'}
                  value={organization}
                  onChange={(value) => {
                    setOrganization(value ?? '');
                    forgetList();
                  }}
                  placeholder={isAzure ? 'contoso' : 'octo-org'}
                  width={180}
                  isDisabled={list.isPending}
                />
              )}
              {needsScope && isAzure && (
                <TextInput
                  label="Project"
                  value={project}
                  onChange={(value) => {
                    setProject(value ?? '');
                    forgetList();
                  }}
                  placeholder="Portal"
                  width={180}
                  isDisabled={list.isPending}
                />
              )}
              <Button
                label={choices ? 'Refresh' : 'List repositories'}
                variant="ghost"
                isDisabled={isReadOnly || !credentialId || (needsScope && !hasScope)}
                isLoading={list.isPending}
                onClick={() => listRepositories(credentialId, !needsScope ? {} : isAzure ? {organization, project} : {organization})}
              />
              <Button
                label="Link and read"
                // [77] Secondary: on the Dependencies tab the page's one primary is the hero's first next step.
                variant="secondary"
                isDisabled={isReadOnly || !target || !credentialId}
                isLoading={link.isPending}
                onClick={() => target && link.run(() => linkRepositoryAction(appId, {provider, ...target, credentialId}))}
              />
            </HStack>
            <FootNote>Listing reads only the list of repositories the token can see, and keeps none of it. Linking reads only the repository&apos;s metadata and its package-lock.json or package.json.</FootNote>
          </VStack>
        )}
      </PanelCard>
    );
  }

  return (
    <PanelCard
      title={`${HOST_LABEL[repository.provider]} repository: ${[repository.owner, repository.project, repository.name].filter(Boolean).join('/')}`}
      subtitle={repository.syncedAt ? `Last read ${formatDateTime(repository.syncedAt)}${repository.manifestFile ? `, from ${repository.manifestFile}` : ''}` : 'Not read yet'}
      action={
        <HStack gap={2}>
          <Button label="Sync now" size="sm" isDisabled={isReadOnly} isLoading={sync.isPending} onClick={() => sync.run(() => syncRepositoryAction(appId))} />
          {isAdmin && <Button label="Unlink" variant="secondary" size="sm" isLoading={unlink.isPending} onClick={() => unlink.run(() => unlinkRepositoryAction(appId))} />}
        </HStack>
      }>
      <VStack gap={2}>
        <FormError error={sync.error ?? unlink.error} />
        {repository.syncError && <Banner status="warning" title="The last read did not bring dependencies" description={repository.syncError} collapsible={false} />}
        <Text size="sm">
          {[
            repository.defaultBranch ? `Default branch ${repository.defaultBranch}` : null,
            repository.lastPushAt ? `last push ${formatDateTime(repository.lastPushAt)}` : null,
            repository.isArchived ? `archived or disabled on ${HOST_LABEL[repository.provider]}` : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'No metadata read yet.'}
        </Text>
      </VStack>
    </PanelCard>
  );
}
