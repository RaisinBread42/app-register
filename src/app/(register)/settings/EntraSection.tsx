'use client';

import {useState} from 'react';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ENTRA_SIGN_IN_WINDOW_DAYS, FREE_PLAN_LIMIT} from '@/lib/constants';
import type {EntraConnection} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {connectEntraAction, disconnectEntraAction, syncEntraAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {EditDialog, connectionKey} from '../_components/EditDialog';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

type Props = {
  connection: EntraConnection | null;
  isKeySet: boolean;
  /** [83] The free plan's connected sources are all used: Connect waits for the paid plan (the upgrade card says so). */
  isFull?: boolean;
  /** Fresh keys for each open of the connect dialog and for disconnecting. */
  keys: {connect: string; disconnect: string};
  /** [88] Check now is the page's one primary: the secret was replaced and nothing failing comes first. */
  isCheckPrimary?: boolean;
};

/**
 * [87] Settings › Sources and syncing ([88]) › Microsoft Entra ID (Admins only): exactly what is read and which permissions it
 * needs before anything is connected; once connected, the last read (a failure shows as stale, never as nothing found),
 * Check now, a new secret, or disconnecting.
 */
export function EntraSection({connection, isKeySet, isFull = false, keys, isCheckPrimary = false}: Props) {
  const isConnected = connection?.isConnected ?? false;
  const [isEditing, setIsEditing] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const check = useAction();
  const disconnect = useAction();
  const open = () => setIsEditing(true);

  return (
    <PanelCard
      title="Microsoft Entra ID"
      subtitle="Read-only. The SaaS apps your staff sign in to with the company account, and how many people use each. A new app waits for your OK in New this week."
      action={
        isKeySet && !isConnected ? (
          // [88] Secondary: Sources and syncing has one primary, a failing source's fix, Check now or Connect a source.
          <Button
            label="Connect"
            variant="secondary"
            size="sm"
            isDisabled={isFull}
            tooltip={isFull ? `The free plan holds ${FREE_PLAN_LIMIT.sources} connected source` : undefined}
            onClick={open}
          />
        ) : isConnected ? (
          <Button label="Check now" variant={isCheckPrimary ? 'primary' : 'secondary'} size="sm" isLoading={check.isPending} onClick={() => check.run(() => syncEntraAction())} />
        ) : undefined
      }>
      <VStack gap={3}>
        {connection && isConnected && <ReadStatus connection={connection} />}
        <Text weight="bold" size="sm">
          What App Register reads, and nothing else
        </Text>
        <Text size="sm">
          The enterprise applications in your tenant (each one&apos;s name and application id), less Microsoft&apos;s own apps and your own app registrations, and the sign-ins of the last {ENTRA_SIGN_IN_WINDOW_DAYS} days, counted per app. Only the
          counts are kept: never who signed in.
        </Text>
        <Text size="sm">
          Register an app in Entra ID with the Microsoft Graph application permissions Application.Read.All and AuditLog.Read.All, grant admin consent, and create a client secret. Counting sign-ins needs an Entra ID P1 or P2 licence; without
          it the apps are still listed.
        </Text>
        {!isKeySet && (
          <Banner
            status="warning"
            title="The client secret cannot be stored yet"
            description="The server has no CREDENTIALS_KEY, which encrypts secrets at rest. Whoever runs App Register sets it (see docs/environments.md)."
            collapsible={false}
          />
        )}
        {connection && isConnected && (
          <HStack gap={2} vAlign="center" wrap="wrap" hAlign="between">
            <Text type="supporting" color="secondary">
              Tenant {connection.tenantId} · client {connection.clientId} · secret ending …{connection.hint}
            </Text>
            <HStack gap={1}>
              <Button label="Replace secret" variant="ghost" size="sm" isDisabled={!isKeySet} onClick={open} />
              <Button label="Disconnect" variant="ghost" size="sm" onClick={() => setIsDisconnecting(true)} />
            </HStack>
          </HStack>
        )}
        <FormError error={check.error ?? disconnect.error} />
      </VStack>
      <EntraConnectDialog key={connectionKey(isConnected ? connection : null)} connection={isConnected ? connection : null} connectKey={keys.connect} isOpen={isEditing} onClose={() => setIsEditing(false)} />
      <AlertDialog
        isOpen={isDisconnecting}
        onOpenChange={(isOpen) => !isOpen && setIsDisconnecting(false)}
        title="Disconnect Microsoft Entra ID?"
        description="The client secret is wiped for good and the nightly read stops. Apps already in the register stay. Delete the secret in Entra ID too."
        actionLabel="Disconnect"
        isActionLoading={disconnect.isPending}
        onAction={() => disconnect.run(() => disconnectEntraAction(keys.disconnect), () => setIsDisconnecting(false))}
      />
    </PanelCard>
  );
}

/**
 * Connect Microsoft Entra ID, or replace its client secret (`connection` set). The card's buttons open it, and so does
 * [88] the failing banner on Sources and syncing ("Replace secret"). Give it `key={connectionKey(connection)}`. Every
 * close (Cancel, Escape or a save) puts the connection's ids back, so each open starts from them and an edit that was
 * cancelled is never saved later as a tenant change.
 */
export function EntraConnectDialog({connection, connectKey, isOpen, onClose}: {connection: {tenantId: string; clientId: string} | null; connectKey: string; isOpen: boolean; onClose: () => void}) {
  const [tenantId, setTenantId] = useState(connection?.tenantId ?? '');
  const [clientId, setClientId] = useState(connection?.clientId ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const save = useAction();
  const close = () => {
    setTenantId(connection?.tenantId ?? '');
    setClientId(connection?.clientId ?? '');
    setClientSecret('');
    save.clearError();
    onClose();
  };
  return (
    <EditDialog
      title={connection ? 'Replace the client secret' : 'Connect Microsoft Entra ID'}
      isOpen={isOpen}
      onClose={close}
      onSave={() => save.run(() => connectEntraAction(connectKey, {tenantId, clientId, clientSecret}), close)}
      isSaving={save.isPending}
      error={save.error}
      saveLabel={connection ? 'Replace secret' : 'Connect'}>
      <TextInput label="Directory (tenant) ID" value={tenantId} onChange={(value) => setTenantId(value ?? '')} isRequired />
      <TextInput label="Application (client) ID" value={clientId} onChange={(value) => setClientId(value ?? '')} isRequired />
      <TextInput label="Client secret value" type="password" value={clientSecret} onChange={(value) => setClientSecret(value ?? '')} isRequired />
      <FootNote>The secret is encrypted before it is stored and never shown again; only its last four characters are. The first read runs tonight, or now with Check now.</FootNote>
    </EditDialog>
  );
}

/** A secret replaced since the last good read: what is shown was read with the old one, the new one is not checked yet. */
export function isUncheckedSecret(connection: EntraConnection): boolean {
  return connection.lastError === null && connection.lastSuccessAt !== null && Boolean(connection.credentialsChangedAt);
}

/** The last read: up to date, failing (with the last good read kept), not checked since a new secret, or not read yet. */
function ReadStatus({connection}: {connection: EntraConnection}) {
  const isFailing = connection.lastError !== null;
  const isUnchecked = isUncheckedSecret(connection);
  return (
    <VStack gap={2}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        {isFailing ? (
          <Badge label="Failing" variant="error" />
        ) : isUnchecked ? (
          <Badge label="Not checked since the secret was replaced" variant="warning" />
        ) : connection.lastSuccessAt ? (
          <Badge label="Up to date" variant="green" />
        ) : (
          <Badge label="Not read yet" variant="neutral" />
        )}
        <Text type="supporting" color="secondary">
          {connection.lastSuccessAt
            ? `Last read ${formatDateTime(connection.lastSuccessAt)} · ${connection.apps} SaaS apps, ${connection.appsInRegister} in the register`
            : 'Not read yet'}
        </Text>
      </HStack>
      {isFailing && (
        <Banner
          status="error"
          title={connection.lastSuccessAt ? `Could not check Microsoft Entra ID: the apps shown are from ${formatDateTime(connection.lastSuccessAt)}` : 'Could not check Microsoft Entra ID yet'}
          description={connection.lastError ?? undefined}
          collapsible={false}
        />
      )}
      {!isFailing && connection.signInsError && (
        <Banner
          status="warning"
          title={connection.signInsCountedAt ? `Could not count sign-ins: the counts are from ${formatDateTime(connection.signInsCountedAt)}` : 'Could not count sign-ins yet'}
          description={connection.signInsError}
          collapsible={false}
        />
      )}
    </VStack>
  );
}
