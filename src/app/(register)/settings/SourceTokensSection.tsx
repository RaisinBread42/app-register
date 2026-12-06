'use client';

import {useState} from 'react';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {FREE_PLAN_LIMIT, MANIFEST_FILES, SOURCE_PROVIDER, type SourceProvider} from '@/lib/constants';
import type {SourceCredential} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {addSourceCredentialAction, revokeSourceCredentialAction, rotateSourceCredentialAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {EditDialog} from '../_components/EditDialog';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

/** What each code host's card says before anything is connected (AC1: exactly what is read), and how to make the token. */
const HOST_COPY: Record<SourceProvider, {title: string; read: string; token: string; placeholder: string}> = {
  [SOURCE_PROVIDER.github]: {
    title: 'GitHub',
    read: `The repository's metadata (default branch, last push, whether it is archived), and ${MANIFEST_FILES.join(', ')} at its root on the default branch (with several lockfiles and no packageManager, the date of the last commit to each, to read the newest). Its newest successful production deployment, and the same files at that deployment's commit, recorded as a production deploy. No code, issues or other files are read or stored, nor who made a deployment. With an organisation, also its list of repositories and each one's latest commit author, whose email is only matched to People and never stored.`,
    token:
      'Use a fine-grained token with read-only access to Metadata, Contents and Deployments, for only the repositories you link. Deployments lets App Register read what production runs from the deploys GitHub records (Vercel, Netlify, Render and GitHub Actions environments record them), with no CI step. A classic token with scopes is refused.',
    placeholder: 'Read-only, portal repositories',
  },
  [SOURCE_PROVIDER.azureDevOps]: {
    title: 'Azure DevOps',
    read: `The repository's metadata (default branch, whether it is disabled), its last push (Azure DevOps names who pushed; only the date is kept), and ${MANIFEST_FILES.join(', ')} at its root on the default branch (with several lockfiles and no packageManager, the date of the last commit to each, to read the newest). No code, work items or other files are read or stored. With a project, also its list of repositories and who pushed last, whose email is only matched to People and never stored.`,
    token: "Use a personal access token with the Code (Read) scope only, for the organization whose repositories you link. Azure DevOps does not tell App Register a token's scopes, so this cannot be checked: give it no other scope.",
    placeholder: 'Code read, Contoso organization',
  },
};

const SEALED_NOTE = 'It is encrypted before it is stored and never shown again; only its last four characters are.';

/**
 * [42][43] Settings › Sources and syncing ([88]), one card per code host (Admins only): exactly what is read before anything is
 * connected, and the read-only tokens, shown by label and last four characters, which can be rotated or revoked.
 */
type Props = {
  provider: SourceProvider;
  credentials: SourceCredential[];
  isKeySet: boolean;
  /** [83] The free plan's connected sources are all used: Add token waits for the paid plan (the upgrade card says so). */
  isFull?: boolean;
  /** Fresh key for each open of the add dialog (like ApiKeysSection createKey). */
  addKey: string;
  rotateKeys: Record<string, string>;
  revokeKeys: Record<string, string>;
};

export function SourceTokensSection({provider, credentials, isKeySet, isFull = false, addKey, rotateKeys, revokeKeys}: Props) {
  const copy = HOST_COPY[provider];
  const [isAdding, setIsAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [token, setToken] = useState('');
  // [84] Optional: the organisation (and Azure DevOps project) whose repositories "Find my applications" reads.
  const [organization, setOrganization] = useState('');
  const [project, setProject] = useState('');
  const isAzure = provider === SOURCE_PROVIDER.azureDevOps;
  const [rotating, setRotating] = useState<SourceCredential | null>(null);
  const [revoking, setRevoking] = useState<SourceCredential | null>(null);
  const save = useAction();
  const revoke = useAction();
  const close = () => {
    setIsAdding(false);
    setLabel('');
    setToken('');
    setOrganization('');
    setProject('');
    save.clearError();
  };

  return (
    <PanelCard
      title={copy.title}
      subtitle="Read-only. An application linked to a repository has its declared dependencies read from it every day and on demand."
      action={
        isKeySet ? (
          // [88] Secondary: Sources and syncing has one primary, a failing source's fix or Connect a source.
          <Button
            label="Add token"
            variant="secondary"
            size="sm"
            isDisabled={isFull}
            tooltip={isFull ? `The free plan holds ${FREE_PLAN_LIMIT.sources} connected source` : undefined}
            onClick={() => setIsAdding(true)}
          />
        ) : undefined
      }
      isFlush>
      <VStack gap={3} paddingInline={5} paddingBlockEnd={4}>
        <Text weight="bold" size="sm">What App Register reads, and nothing else</Text>
        <Text size="sm">{copy.read}</Text>
        <Text size="sm">{copy.token}</Text>
        {!isKeySet && (
          <Banner
            status="warning"
            title="Tokens cannot be stored yet"
            description="The server has no CREDENTIALS_KEY, which encrypts tokens at rest. Whoever runs App Register sets it (see docs/environments.md)."
            collapsible={false}
          />
        )}
        <FormError error={revoke.error} />
      </VStack>
      <Table
        aria-label={`${copy.title} tokens`}
        data={credentials}
        idKey="id"
        emptyState={<EmptyState title="No token yet" description="Add a read-only token: each application whose Code link names a repository it can read is linked and read by itself." isCompact />}
        columns={[
          {key: 'label', header: 'Token'},
          {key: 'hint', header: 'Ends with', renderCell: (row: SourceCredential) => `…${row.hint}`},
          {key: 'organization', header: 'Finds applications in', renderCell: (row: SourceCredential) => (row.organization ? [row.organization, row.project].filter(Boolean).join(' / ') : 'Linked repositories only')},
          {key: 'repositories', header: 'Repositories', renderCell: (row: SourceCredential) => String(row.repositories)},
          {key: 'updatedAt', header: 'Changed', renderCell: (row: SourceCredential) => formatDateTime(row.updatedAt)},
          {
            key: 'actions',
            header: '',
            renderCell: (row: SourceCredential) =>
              row.isRevoked ? (
                <Badge label="Revoked" variant="neutral" />
              ) : (
                <HStack gap={1} justify="end">
                  <Button label="Rotate" variant="ghost" size="sm" isDisabled={!isKeySet} onClick={() => setRotating(row)} />
                  <Button label="Revoke" variant="ghost" size="sm" onClick={() => setRevoking(row)} />
                </HStack>
              ),
          },
        ]}
      />
      <EditDialog
        title={`Add ${provider === SOURCE_PROVIDER.azureDevOps ? 'an' : 'a'} ${copy.title} token`}
        isOpen={isAdding}
        onClose={close}
        onSave={() => save.run(() => addSourceCredentialAction(addKey, {provider, label, token, organization, project}), close)}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Add token">
        <TextInput label="Label" value={label} onChange={(value) => setLabel(value ?? '')} placeholder={copy.placeholder} isRequired />
        <TextInput
          label={isAzure ? 'Organization' : 'Organisation'}
          value={organization}
          onChange={(value) => setOrganization(value ?? '')}
          placeholder={isAzure ? 'contoso' : 'octo-org'}
          description="Optional: its repositories are found as applications in Get started. Leave it empty to only link repositories."
          isOptional
        />
        {isAzure && <TextInput label="Project" value={project} onChange={(value) => setProject(value ?? '')} placeholder="Portal" isOptional />}
        <TextInput label="Token" type="password" value={token} onChange={(value) => setToken(value ?? '')} isRequired />
        <FootNote>{SEALED_NOTE}</FootNote>
      </EditDialog>
      <ReplaceTokenDialog credential={rotating} rotateKey={rotating ? rotateKeys[rotating.id] : ''} onClose={() => setRotating(null)} />
      <AlertDialog
        isOpen={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={`Revoke ${revoking?.label ?? 'this token'}?`}
        description={`Its secret is wiped for good. Repositories linked with it stop syncing until they are linked with another token. Revoke it on ${copy.title} too.`}
        actionLabel="Revoke"
        isActionLoading={revoke.isPending}
        onAction={() =>
          revoking && revoke.run(() => revokeSourceCredentialAction(revokeKeys[revoking.id], revoking.id), () => setRevoking(null))
        }
      />
    </PanelCard>
  );
}

/**
 * Rotate: a new secret for a token, which its repositories keep using. Open while `credential` is set. The token card's
 * Rotate opens it, and so does [88] the failing banner on Sources and syncing ("Replace token").
 */
export function ReplaceTokenDialog({credential, rotateKey, onClose}: {credential: {id: string; label: string} | null; rotateKey: string; onClose: () => void}) {
  const [token, setToken] = useState('');
  const save = useAction();
  const close = () => {
    setToken('');
    save.clearError();
    onClose();
  };
  return (
    <EditDialog
      title={`Rotate ${credential?.label ?? 'the token'}`}
      isOpen={credential !== null}
      onClose={close}
      onSave={() => credential && save.run(() => rotateSourceCredentialAction(rotateKey, credential.id, token), close)}
      isSaving={save.isPending}
      error={save.error}
      saveLabel="Replace token">
      <TextInput label="Token" type="password" value={token} onChange={(value) => setToken(value ?? '')} isRequired />
      <FootNote>{SEALED_NOTE}</FootNote>
    </EditDialog>
  );
}
