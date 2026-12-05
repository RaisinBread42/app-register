'use client';

import {useState} from 'react';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Code} from '@astryxdesign/core/Code';
import {HStack} from '@astryxdesign/core/HStack';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {AZURE_APP_TAG, AZURE_RESOURCE_KIND_LABEL, FREE_PLAN_LIMIT} from '@/lib/constants';
import type {AzureConnection} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {connectAzureAction, disconnectAzureAction, syncAzureAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {EditDialog} from '../_components/EditDialog';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

type Unlinked = AzureConnection['unlinked'][number];
type Props = {
  azure: AzureConnection | null;
  isKeySet: boolean;
  /** [83] The free plan's connected sources are all used: Connect waits for the paid plan (the upgrade card says so). Replacing the secret still works. */
  isFull?: boolean;
  connectKey: string;
};

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** "Last read 5 Dec, 02:14 · 2 subscriptions · 14 resources · 9 linked to an app", or why there is nothing to say yet. */
function readLine(azure: AzureConnection): string {
  if (!azure.lastSuccessAt) {
    return azure.lastAttemptAt ? 'No read has worked yet.' : 'Not read yet. Azure is read every night, and when you choose Read now.';
  }
  return [`Last read ${formatDateTime(azure.lastSuccessAt)}`, plural(azure.subscriptionCount ?? 0, 'subscription'), plural(azure.resourceCount, 'resource'), `${azure.linkedCount} linked to an app`].join(' · ');
}

/**
 * [86] Settings › Monitoring sources › Azure (Admins only): exactly what is read before anything is connected, the
 * service principal by its ids and the last four characters of its secret, the last read, and the resources no app is
 * linked to yet. A failed read is a red banner with how to fix it, never an empty list.
 */
export function AzureSection({azure, isKeySet, isFull = false, connectKey}: Props) {
  const [isEditing, setIsEditing] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [tenantId, setTenantId] = useState(azure?.tenantId ?? '');
  const [clientId, setClientId] = useState(azure?.clientId ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const save = useAction();
  const read = useAction();
  const disconnect = useAction();
  const close = () => {
    setIsEditing(false);
    setClientSecret('');
    save.clearError();
  };
  const isFailing = Boolean(azure?.lastError);
  const replaceLabel = azure ? 'Replace secret' : 'Connect Azure';
  const status = !azure?.lastAttemptAt ? null : isFailing ? <Badge label="Failing" variant="error" /> : <Badge label="Up to date" variant="green" />;

  return (
    <PanelCard
      title="Azure subscriptions"
      subtitle="Read-only. Where each application runs, kept current every night: new resources wait for your OK in New this week."
      action={
        !isKeySet ? undefined : !azure ? (
          <Button
            label="Connect Azure"
            variant={isFull ? 'secondary' : 'primary'}
            size="sm"
            isDisabled={isFull}
            tooltip={isFull ? `The free plan holds ${FREE_PLAN_LIMIT.sources} connected source` : undefined}
            onClick={() => setIsEditing(true)}
          />
        ) : (
          <Button label="Read now" variant="secondary" size="sm" isLoading={read.isPending} onClick={() => read.run(() => syncAzureAction())} />
        )
      }
      isFlush>
      <VStack gap={3} paddingInline={5} paddingBlockEnd={4}>
        {azure && isFailing && (
          <Banner
            status="error"
            title={azure.lastSuccessAt ? `Azure has not answered since ${formatDateTime(azure.lastSuccessAt)}` : 'Azure could not be read'}
            description={`${azure.lastError}. What was read before is kept; nothing is shown as safe until a read works again.`}
            endContent={isKeySet ? <Button label="Replace secret" variant="primary" onClick={() => setIsEditing(true)} /> : undefined}
            collapsible={false}
          />
        )}
        <Text weight="bold" size="sm">What App Register reads, and nothing else</Text>
        <Text size="sm">
          Through Azure Resource Graph, in every subscription the service principal can see: the App Services, Function Apps, Container Apps and databases, with their runtime, resource group and region, and two tags: {AZURE_APP_TAG} and environment. No settings, secrets, data or other tags are read, and nothing in Azure is changed.
        </Text>
        <Text size="sm">
          Use an app registration with a client secret, and give it the Reader role only, on each subscription to read. A resource tagged <Code>{`${AZURE_APP_TAG}: <application name>`}</Code> is linked to that application at once; others whose repository or name points at one become a proposal.
        </Text>
        {!isKeySet && (
          <Banner
            status="warning"
            title="Azure cannot be connected yet"
            description="The server has no CREDENTIALS_KEY, which encrypts the client secret at rest. Whoever runs App Register sets it (see docs/environments.md)."
            collapsible={false}
          />
        )}
        {azure && (
          <VStack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              {status}
              <Text size="sm" color="secondary">
                {readLine(azure)}
              </Text>
            </HStack>
            <Text size="sm" color="secondary">
              {`Tenant ${azure.tenantId} · client ${azure.clientId} · secret ending …${azure.hint} · connected ${formatDateTime(azure.connectedAt)}`}
            </Text>
            <HStack gap={1} wrap="wrap">
              {!isFailing && isKeySet && <Button label="Replace secret" variant="ghost" size="sm" onClick={() => setIsEditing(true)} />}
              <Button label="Disconnect" variant="ghost" size="sm" onClick={() => setIsDisconnecting(true)} />
            </HStack>
          </VStack>
        )}
        <FormError error={read.error ?? disconnect.error} />
      </VStack>
      {azure && azure.unlinked.length > 0 && (
        <VStack gap={0}>
          <VStack paddingInline={5} paddingBlockEnd={2}>
            <Text weight="bold" size="sm">
              {`Not linked to any application (${azure.resourceCount - azure.linkedCount})`}
            </Text>
          </VStack>
          <Table
            aria-label="Azure resources not linked to any application"
            data={azure.unlinked.map((row) => ({...row, id: `${row.kind}:${row.name}:${row.subscriptionName ?? ''}`}))}
            idKey="id"
            columns={[
              {key: 'name', header: 'Resource'},
              {key: 'kind', header: 'Kind', renderCell: (row: Unlinked) => AZURE_RESOURCE_KIND_LABEL[row.kind]},
              {key: 'subscriptionName', header: 'Subscription', renderCell: (row: Unlinked) => row.subscriptionName ?? '—'},
            ]}
          />
          <VStack paddingInline={5} paddingBlock={4}>
            <FootNote>{`Tag a resource ${AZURE_APP_TAG} with the application's name in Azure to link it at the next read.`}</FootNote>
          </VStack>
        </VStack>
      )}
      <EditDialog
        title={azure ? 'Replace the Azure service principal' : 'Connect Azure'}
        isOpen={isEditing}
        onClose={close}
        onSave={() => save.run(() => connectAzureAction(connectKey, {tenantId, clientId, clientSecret}), close)}
        isSaving={save.isPending}
        error={save.error}
        isSaveDisabled={!tenantId.trim() || !clientId.trim() || !clientSecret.trim()}
        saveLabel={replaceLabel}>
        <TextInput label="Directory (tenant) ID" value={tenantId} onChange={(value) => setTenantId(value ?? '')} isRequired />
        <TextInput label="Application (client) ID" value={clientId} onChange={(value) => setClientId(value ?? '')} isRequired />
        <TextInput label="Client secret value" type="password" value={clientSecret} onChange={(value) => setClientSecret(value ?? '')} isRequired />
        <FootNote>The secret is encrypted before it is stored and never shown again; only its last four characters are. Azure is read as soon as it is saved.</FootNote>
      </EditDialog>
      <AlertDialog
        isOpen={isDisconnecting}
        onOpenChange={(open) => !open && setIsDisconnecting(false)}
        title="Disconnect Azure?"
        description="The client secret is deleted and Azure is no longer read. The resources read, their links and the changes recorded stay. Delete the secret on the app registration too."
        actionLabel="Disconnect"
        isActionLoading={disconnect.isPending}
        onAction={() => disconnect.run(() => disconnectAzureAction(), () => setIsDisconnecting(false))}
      />
    </PanelCard>
  );
}
