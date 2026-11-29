'use client';

import {useState} from 'react';
import {useImperativeAlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Table, proportional} from '@astryxdesign/core/Table';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {RELATIONSHIP_TARGET, RELATIONSHIP_TARGETS, RELATIONSHIP_VERIFICATION, appRoute, type RelationshipTarget} from '@/lib/constants';
import type {Relationship, RelationshipsOfApp} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {addRelationshipAction, removeRelationshipAction} from '../../actions';
import {FootNote, PanelCard} from '../../_components/Cards';
import {EditDialog} from '../../_components/EditDialog';
import {FormError} from '../../_components/FormError';
import {useAction} from '../../_components/use-action';

const KIND_LABEL: Record<RelationshipTarget, string> = {
  [RELATIONSHIP_TARGET.app]: 'Application',
  [RELATIONSHIP_TARGET.api]: 'API',
  [RELATIONSHIP_TARGET.dataStore]: 'Data store',
  [RELATIONSHIP_TARGET.service]: 'Service',
};
const column = (share: number) => proportional(share, {minWidth: 96});

/** How the relationship is known, in words: there is no unverified kind. */
const verifiedWords = (row: Relationship) => (row.verification === RELATIONSHIP_VERIFICATION.source ? `Imported from ${row.verifiedBy}` : `Entered by ${row.verifiedBy}`);

/**
 * [44] The app's verified relationships (spec §3 P1): what it depends on and what depends on it, as two tables a keyboard
 * can reach, never a diagram only. People record a relationship here; one imported from a source says which.
 */
export function RelationshipsTab({
  appId,
  addKey,
  relationships,
  otherApps,
  isReadOnly,
}: {
  appId: string;
  addKey: string;
  relationships: RelationshipsOfApp | null;
  otherApps: {id: string; name: string}[];
  isReadOnly: boolean;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const [kind, setKind] = useState<RelationshipTarget>(RELATIONSHIP_TARGET.app);
  const [targetAppId, setTargetAppId] = useState('');
  const [targetName, setTargetName] = useState('');
  const [description, setDescription] = useState('');
  const save = useAction();
  const remove = useAction();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const confirm = useImperativeAlertDialog();
  const close = () => {
    setIsAdding(false);
    setTargetAppId('');
    setTargetName('');
    setDescription('');
    save.clearError();
  };

  function askToRemove(row: Relationship) {
    confirm.show({
      title: `Remove the relationship to ${row.targetName}?`,
      description: 'It is taken off this application; its history stays. You can record it again later.',
      actionLabel: 'Remove',
      onAction: () => {
        confirm.hide();
        setRemovingId(row.id);
        remove.run(() => removeRelationshipAction(appId, row.id), () => setRemovingId(null));
      },
    });
  }

  if (!relationships) {
    return <EmptyState title="Relationships could not be loaded" description="Reload the page to try again." isCompact />;
  }

  const targetCell = (row: Relationship) =>
    row.targetAppId ? (
      <Link href={appRoute(row.targetAppId)}>{`${row.targetName}${row.isTargetArchived ? ' (archived)' : ''}`}</Link>
    ) : (
      row.targetName
    );

  return (
    <VStack gap={4}>
      <PanelCard
        title="Depends on"
        subtitle="Only relationships someone entered, or a named source imported, are shown: nothing is guessed."
        action={isReadOnly ? undefined : <Button label="Add relationship" variant="primary" size="sm" onClick={() => setIsAdding(true)} />}
        isFlush>
        <FormError error={remove.error} />
        <Table
          aria-label="What this application depends on"
          data={relationships.dependsOn}
          idKey="id"
          emptyState={<EmptyState title="No relationships recorded" description="Add the applications, APIs, data stores and services it relies on." isCompact />}
          columns={[
            {key: 'targetName', header: 'Depends on', width: column(1.6), renderCell: targetCell},
            {key: 'targetKind', header: 'Kind', width: column(0.9), renderCell: (row: Relationship) => <Badge label={KIND_LABEL[row.targetKind]} variant="neutral" />},
            {key: 'description', header: 'What for', width: column(1.6), renderCell: (row: Relationship) => row.description ?? ''},
            {key: 'verification', header: 'How we know', width: column(1.6), renderCell: (row: Relationship) => `${verifiedWords(row)}, ${formatDateTime(row.createdAt)}`},
            {
              key: 'actions',
              header: '',
              width: column(0.8),
              renderCell: (row: Relationship) =>
                isReadOnly ? null : <Button label="Remove" variant="ghost" size="sm" isLoading={remove.isPending && removingId === row.id} onClick={() => askToRemove(row)} />,
            },
          ]}
        />
      </PanelCard>

      <PanelCard title="Used by" subtitle="Applications that recorded a relationship to this one." isFlush>
        <Table
          aria-label="Applications that depend on this one"
          data={relationships.usedBy}
          idKey="id"
          emptyState={<EmptyState title="No application depends on this one" description="Relationships other applications record to this one show here." isCompact />}
          columns={[
            {key: 'appName', header: 'Application', width: column(1.6), renderCell: (row: Relationship) => <Link href={appRoute(row.appId)}>{`${row.appName}${row.isAppArchived ? ' (archived)' : ''}`}</Link>},
            {key: 'description', header: 'What for', width: column(1.6), renderCell: (row: Relationship) => row.description ?? ''},
            {key: 'verification', header: 'How we know', width: column(1.6), renderCell: (row: Relationship) => verifiedWords(row)},
          ]}
        />
      </PanelCard>

      <EditDialog
        title="Add a relationship"
        isOpen={isAdding}
        onClose={close}
        onSave={() =>
          save.run(
            () =>
              addRelationshipAction(addKey, appId, {
                targetKind: kind,
                ...(kind === RELATIONSHIP_TARGET.app ? {targetAppId} : {targetName}),
                description: description || undefined,
                verification: RELATIONSHIP_VERIFICATION.person,
              }),
            close,
          )
        }
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Add relationship"
        isSaveDisabled={kind === RELATIONSHIP_TARGET.app ? !targetAppId : !targetName.trim()}>
        <Selector label="It depends on" options={RELATIONSHIP_TARGETS.map((value) => ({value, label: KIND_LABEL[value]}))} value={kind} onChange={(value) => setKind((value as RelationshipTarget | null) ?? RELATIONSHIP_TARGET.app)} />
        {kind === RELATIONSHIP_TARGET.app ? (
          <Selector label="Application" options={otherApps.map((app) => ({value: app.id, label: app.name}))} value={targetAppId} onChange={(value) => setTargetAppId(value ?? '')} hasSearch isRequired />
        ) : (
          <TextInput label="Name" value={targetName} onChange={(value) => setTargetName(value ?? '')} placeholder="Customer database" isRequired />
        )}
        <TextInput label="What for (optional)" value={description} onChange={(value) => setDescription(value ?? '')} placeholder="Invoices page" />
        <FootNote>It is recorded as entered by you, with the date; that is how others know it is verified.</FootNote>
      </EditDialog>
      {confirm.element}
    </VStack>
  );
}
