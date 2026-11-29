'use client';

import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {MEMBER_ROLE} from '@/lib/constants';
import type {Repository, SourceCredential} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {linkRepositoryAction, syncRepositoryAction, unlinkRepositoryAction} from '../../actions';
import {FootNote, PanelCard} from '../../_components/Cards';
import {useCurrentUser} from '../../_components/current-user';
import {FormError} from '../../_components/FormError';
import {useAction} from '../../_components/use-action';

/**
 * [42] The GitHub repository an application's dependencies come from: what was last read (metadata and which manifest
 * file), Sync now, and for an Admin, linking or unlinking with one of the workspace's read-only tokens.
 */
export function RepositoryPanel({appId, repository, credentials, isReadOnly}: {appId: string; repository: Repository | null; credentials: SourceCredential[]; isReadOnly: boolean}) {
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const [repo, setRepo] = useState('');
  const [credentialId, setCredentialId] = useState(credentials[0]?.id ?? '');
  const link = useAction();
  const sync = useAction();
  const unlink = useAction();
  const [owner, name] = repo.split('/').map((part) => part.trim());

  if (!repository) {
    return (
      <PanelCard title="GitHub repository" subtitle="Link the repository to read its declared dependencies every day and on demand, read-only.">
        {!isAdmin ? (
          <Text size="sm" color="secondary">No repository is linked. An Admin can link one.</Text>
        ) : credentials.length === 0 ? (
          <Text size="sm" color="secondary">Add a read-only GitHub token in Settings › Monitoring sources first.</Text>
        ) : (
          <VStack gap={3}>
            <FormError error={link.error} />
            <HStack gap={3} wrap="wrap" vAlign="end">
              <TextInput label="Repository" placeholder="octo-org/portal" value={repo} onChange={(value) => setRepo(value ?? '')} width={260} isDisabled={isReadOnly} />
              <Selector label="Token" options={credentials.map((credential) => ({value: credential.id, label: `${credential.label} (…${credential.hint})`}))} value={credentialId} onChange={(value) => setCredentialId(value ?? '')} width={260} />
              <Button
                label="Link and read"
                variant="primary"
                isDisabled={isReadOnly || !owner || !name || !credentialId}
                isLoading={link.isPending}
                onClick={() => link.run(() => linkRepositoryAction(appId, {owner, name, credentialId}))}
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
      title={`GitHub repository: ${repository.owner}/${repository.name}`}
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
            repository.isArchived ? 'archived on GitHub' : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'No metadata read yet.'}
        </Text>
      </VStack>
    </PanelCard>
  );
}
