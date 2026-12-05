'use client';

import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {MEMBER_ROLE, SOURCE_PROVIDER, SOURCE_PROVIDERS, type SourceProvider} from '@/lib/constants';
import type {Repository, SourceCredential} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {linkRepositoryAction, syncRepositoryAction, unlinkRepositoryAction} from '../../actions';
import {FootNote, PanelCard} from '../../_components/Cards';
import {useCurrentUser} from '../../_components/current-user';
import {FormError} from '../../_components/FormError';
import {useAction} from '../../_components/use-action';

const HOST_LABEL: Record<SourceProvider, string> = {[SOURCE_PROVIDER.github]: 'GitHub', [SOURCE_PROVIDER.azureDevOps]: 'Azure DevOps'};

/**
 * [42][43] The GitHub or Azure DevOps repository an application's dependencies come from: what was last read (metadata and which manifest
 * file), Sync now, and for an Admin, linking or unlinking with one of the workspace's read-only tokens.
 */
export function RepositoryPanel({appId, repository, credentials, isReadOnly}: {appId: string; repository: Repository | null; credentials: SourceCredential[]; isReadOnly: boolean}) {
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const [provider, setProvider] = useState<SourceProvider>(credentials[0]?.provider ?? SOURCE_PROVIDER.github);
  const [repo, setRepo] = useState('');
  const tokens = credentials.filter((credential) => credential.provider === provider);
  const [credentialId, setCredentialId] = useState(tokens[0]?.id ?? '');
  const link = useAction();
  const sync = useAction();
  const unlink = useAction();
  const isAzure = provider === SOURCE_PROVIDER.azureDevOps;
  // GitHub: owner/repository. Azure DevOps: organization/project/repository.
  const parts = repo.split('/').map((part) => part.trim());
  const [owner, project, name] = isAzure ? parts : [parts[0], undefined, parts[1]];
  const isComplete = Boolean(owner && name && (!isAzure || project)) && parts.length === (isAzure ? 3 : 2);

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
            <HStack gap={3} wrap="wrap" vAlign="end">
              <Selector
                label="Code host"
                options={SOURCE_PROVIDERS.filter((host) => credentials.some((credential) => credential.provider === host)).map((host) => ({value: host, label: HOST_LABEL[host]}))}
                value={provider}
                onChange={(value) => {
                  const next = (value as SourceProvider | null) ?? SOURCE_PROVIDER.github;
                  setProvider(next);
                  setCredentialId(credentials.find((credential) => credential.provider === next)?.id ?? '');
                }}
                width={180}
              />
              <TextInput label="Repository" placeholder={isAzure ? 'contoso/Portal/portal-web' : 'octo-org/portal'} value={repo} onChange={(value) => setRepo(value ?? '')} width={260} isDisabled={isReadOnly} />
              <Selector label="Token" options={tokens.map((credential) => ({value: credential.id, label: `${credential.label} (…${credential.hint})`}))} value={credentialId} onChange={(value) => setCredentialId(value ?? '')} width={260} />
              <Button
                label="Link and read"
                // [77] Secondary: on the Dependencies tab the page's one primary is the hero's first next step.
                variant="secondary"
                isDisabled={isReadOnly || !isComplete || !credentialId}
                isLoading={link.isPending}
                onClick={() => link.run(() => linkRepositoryAction(appId, {provider, owner, project, name, credentialId}))}
              />
            </HStack>
            <FootNote>Only the repository&apos;s metadata and its package-lock.json or package.json are read.</FootNote>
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
