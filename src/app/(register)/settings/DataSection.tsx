'use client';

import {useState} from 'react';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {DELIVERY_RETENTION_YEARS, REMOVED_PERSON_NAME, ROUTES} from '@/lib/constants';
import type {Person} from '@/lib/ui/api-client';
import {removalDescription} from '@/lib/ui/personal-data';
import {formatDate} from '@/lib/ui/register-view';
import {removalPreviewAction, removePersonalDataAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

const REMOVE_LABEL = 'Remove personal data';

/** Who is about to be removed, and how many approved inspection report snapshots name them ([140]). */
type Removing = {person: Person; approvedReportSnapshots: number};

/**
 * [41] Settings › Data (Admin only): every record of the workspace as a ZIP of CSV files, how long records are kept,
 * and removing the name and email of someone who has left. It does not claim any compliance certification. [140] The
 * confirmation opens once it knows how many approved inspection report snapshots name the person, and says so.
 */
export function DataSection({peopleWhoLeft}: {peopleWhoLeft: Person[]}) {
  const [removing, setRemoving] = useState<Removing | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const check = useAction();
  const remove = useAction();

  function askToRemove(person: Person) {
    // One check at a time: the other rows wait until this one answers.
    if (check.isPending) {
      return;
    }
    setCheckingId(person.id);
    check.run(
      () => removalPreviewAction(person.id),
      ({approvedReportSnapshots}) => approvedReportSnapshots !== undefined && setRemoving({person, approvedReportSnapshots}),
    );
  }

  return (
    <VStack gap={4}>
      <PanelCard
        title="Export everything"
        subtitle="Every record of this workspace, one CSV file per table in a ZIP file: applications, people, contracts, notices, deliveries, the whole audit trail and more."
        // A plain page load, so the file downloads and nothing prefetches it.
        action={<Button label="Export all data" variant="primary" size="sm" onClick={() => window.location.assign(ROUTES.workspaceExport)} />}>
        <FootNote>Password, API key and session token hashes are never included. The file holds everyone&apos;s names and emails: keep it as safe as the register.</FootNote>
      </PanelCard>

      <PanelCard title="How long records are kept" subtitle="Applied by the daily job.">
        <VStack gap={1}>
          <Text size="sm">The audit trail and score history are kept for good: they are never changed or deleted.</Text>
          <Text size="sm">{`Deadline reminder and weekly digest deliveries are kept for ${DELIVERY_RETENTION_YEARS} years, then removed.`}</Text>
          <Text size="sm">Archived applications are kept, with their history; nothing else is removed on a schedule.</Text>
          <Text size="sm">Approved CIMA inspection reports are kept as they were approved, with the names they hold: they are the regulator&apos;s record.</Text>
        </VStack>
      </PanelCard>

      <PanelCard
        title="Remove someone's personal data"
        subtitle={`For people who have left (mark them as left in People first). Their name and email are replaced and they read "${REMOVED_PERSON_NAME}" everywhere; the audit trail stays complete.`}
        isFlush>
        <FormError error={check.error ?? remove.error} />
        <Table
          aria-label="People who have left"
          data={peopleWhoLeft}
          idKey="id"
          emptyState={<EmptyState title="Nobody to remove" description="People who have left and still have their name and email show here." isCompact />}
          columns={[
            {key: 'name', header: 'Name'},
            {key: 'leftOn', header: 'Left on', renderCell: (person: Person) => (person.leftOn ? formatDate(person.leftOn) : '')},
            {
              key: 'actions',
              header: '',
              renderCell: (person: Person) => (
                <Button
                  label={REMOVE_LABEL}
                  variant="ghost"
                  size="sm"
                  isLoading={check.isPending && checkingId === person.id}
                  isDisabled={check.isPending && checkingId !== person.id}
                  onClick={() => askToRemove(person)}
                />
              ),
            },
          ]}
        />
      </PanelCard>
      <AlertDialog
        isOpen={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.person.name ?? 'this person'}'s personal data?`}
        description={removalDescription(removing?.approvedReportSnapshots ?? 0)}
        actionLabel={REMOVE_LABEL}
        isActionLoading={remove.isPending}
        onAction={() => removing && remove.run(() => removePersonalDataAction(removing.person.id), () => setRemoving(null))}
      />
    </VStack>
  );
}
