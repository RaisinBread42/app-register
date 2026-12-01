'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {Table, proportional} from '@astryxdesign/core/Table';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ACCESS_REMOVAL_REASON_LEAVING, ACCESS_SOURCE, PERSON_STATUS, personRoute, type AccessSource} from '@/lib/constants';
import type {Access} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {addAccessAction, markAccessRemovedAction} from '../../actions';
import {FootNote, PanelCard} from '../../_components/Cards';
import {EditDialog} from '../../_components/EditDialog';
import {useAction} from '../../_components/use-action';

/** The Selector's choice for someone not in People yet. */
const SOMEONE_NEW = 'new';
const SOURCE_WORDS: Record<AccessSource, string> = {
  [ACCESS_SOURCE.manual]: 'By hand',
  [ACCESS_SOURCE.csv]: 'CSV import',
  [ACCESS_SOURCE.api]: 'API',
};
const column = (share: number) => proportional(share, {minWidth: 96});

const personCell = (row: Access) => <Link href={personRoute(row.personId)}>{row.personName}</Link>;

/**
 * [79] Who has access to the application, in some role (no role levels): recorded by hand, from a CSV file or through
 * the API. App Register tracks access, it never revokes it: "Mark removed" records who, when and why after it was
 * removed in the system itself. The access removed stays in the history, behind a switch. Admins make changes.
 */
export function AccessTab({
  appId,
  access,
  people,
  keys,
  canChange,
}: {
  appId: string;
  access: Access[] | null;
  people: {id: string; name: string}[];
  keys: {add: string; remove: Record<string, string>};
  canChange: boolean;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const [personId, setPersonId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [removing, setRemoving] = useState<Access | null>(null);
  const [reason, setReason] = useState(ACCESS_REMOVAL_REASON_LEAVING);
  const [isHistoryShown, setIsHistoryShown] = useState(false);
  const save = useAction();
  const remove = useAction();
  const close = () => {
    setIsAdding(false);
    setPersonId('');
    setName('');
    setEmail('');
    setNote('');
    save.clearError();
  };

  if (!access) {
    return <EmptyState title="Access could not be loaded" description="Reload the page to try again." isCompact />;
  }
  const active = access.filter((row) => row.removedAt === null);
  const removed = access.filter((row) => row.removedAt !== null);
  const isNew = personId === SOMEONE_NEW;

  return (
    <VStack gap={4}>
      <PanelCard
        title="People with access"
        subtitle="Who can sign in to it, in any role. App Register keeps track of access; remove it in the system itself, then mark it removed here."
        action={canChange ? <Button label="Add person" variant="primary" size="sm" onClick={() => setIsAdding(true)} /> : undefined}
        isFlush
      >
        <Table
          aria-label="People with access to this application"
          data={active}
          idKey="id"
          emptyState={
            <EmptyState title="No access recorded" description="Add the people who can sign in to it, by hand, from a CSV file or through the API." isCompact />
          }
          columns={[
            {
              key: 'personName',
              header: 'Person',
              width: column(1.4),
              renderCell: (row: Access) => (
                <VStack gap={0.5}>
                  {personCell(row)}
                  {row.personStatus === PERSON_STATUS.left && <Badge label="Left" variant="error" />}
                </VStack>
              ),
            },
            {
              key: 'note',
              header: 'Note',
              width: column(1.8),
              renderCell: (row: Access) => row.note ?? '',
            },
            {
              key: 'addedAt',
              header: 'Recorded',
              width: column(1.6),
              renderCell: (row: Access) => `${SOURCE_WORDS[row.source]}, by ${row.addedBy}, ${formatDateTime(row.addedAt)}`,
            },
            {
              key: 'actions',
              header: '',
              width: column(0.9),
              renderCell: (row: Access) => (canChange ? <Button label="Mark removed" variant="ghost" size="sm" onClick={() => setRemoving(row)} /> : null),
            },
          ]}
        />
      </PanelCard>

      {removed.length > 0 && (
        <VStack gap={3}>
          <Switch label={`Show access removed (${removed.length})`} value={isHistoryShown} onChange={setIsHistoryShown} />
          {isHistoryShown && (
            <Table
              aria-label="Access removed from this application"
              data={removed}
              idKey="id"
              columns={[
                {
                  key: 'personName',
                  header: 'Person',
                  width: column(1.4),
                  renderCell: personCell,
                },
                {
                  key: 'removalReason',
                  header: 'Why',
                  width: column(1.2),
                  renderCell: (row: Access) => row.removalReason ?? '',
                },
                {
                  key: 'removedAt',
                  header: 'Marked removed',
                  width: column(1.8),
                  renderCell: (row: Access) => `By ${row.removedBy}, ${formatDateTime(row.removedAt ?? '')}`,
                },
              ]}
            />
          )}
        </VStack>
      )}

      <EditDialog
        title="Add a person with access"
        isOpen={isAdding}
        onClose={close}
        onSave={() =>
          save.run(
            () =>
              addAccessAction(keys.add, appId, {
                ...(isNew ? {email, name} : {personId}),
                note: note || undefined,
              }),
            close,
          )
        }
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Add person"
        isSaveDisabled={isNew ? !name.trim() || !email.trim() : !personId}
      >
        <Selector
          label="Person"
          options={[
            ...people.map((person) => ({
              value: person.id,
              label: person.name,
            })),
            {value: SOMEONE_NEW, label: 'Someone not in People yet'},
          ]}
          value={personId}
          onChange={(value) => setPersonId(value ?? '')}
          hasSearch
          isRequired
        />
        {isNew && <TextInput label="Name" value={name} onChange={(value) => setName(value ?? '')} isRequired />}
        {isNew && <TextInput label="Work email" type="email" value={email} onChange={(value) => setEmail(value ?? '')} isRequired />}
        <TextInput label="Note (optional)" value={note} onChange={(value) => setNote(value ?? '')} placeholder="Contributor in the Azure subscription" />
        <FootNote>Someone new is added to People. The role they have goes in the note.</FootNote>
      </EditDialog>

      <EditDialog
        title={removing ? `Mark ${removing.personName}'s access removed` : ''}
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        onSave={() =>
          removing &&
          remove.run(
            () => markAccessRemovedAction(keys.remove[removing.id], appId, removing.id, reason),
            () => setRemoving(null),
          )
        }
        isSaving={remove.isPending}
        error={remove.error}
        saveLabel="Mark removed"
        isSaveDisabled={!reason.trim()}
      >
        <TextInput label="Why" value={reason} onChange={(value) => setReason(value ?? '')} isRequired />
        <FootNote>Remove their access in the system first: App Register only records that it is gone, with you and the date.</FootNote>
      </EditDialog>
    </VStack>
  );
}
