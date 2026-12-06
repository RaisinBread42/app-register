'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {
  ACCESS_REMOVAL_REASON_LEAVING,
  HAND_OVER_ITEM,
  MEMBER_ROLE,
  PERSON_STATUS,
  ROUTES,
  SETTINGS_SECTION,
  appRoute,
  settingsRoute,
  type HandOverItem,
} from '@/lib/constants';
import type {Access, Footprint} from '@/lib/ui/api-client';
import {DEFAULT_INBOX_VIEW, inboxQuery} from '@/lib/ui/notice-inbox';
import {formatDate} from '@/lib/ui/register-view';
import {handOverAction, markAccessRemovedAction, markPersonLeftAction} from '../../../actions';
import {FootNote, PanelCard} from '../../../_components/Cards';
import {EditDialog} from '../../../_components/EditDialog';
import {FormError} from '../../../_components/FormError';
import {PageFrame} from '../../../_components/PageFrame';
import {PageHeader} from '../../../_components/PageHeader';
import {useCurrentUser} from '../../../_components/current-user';
import {isoDate} from '../../../_components/iso-date';
import {useAction} from '../../../_components/use-action';
import {handOverKey} from '@/lib/ui/hand-over-keys';
import {CIMA_TAB, cimaAgreementRoute, cimaEntityRoute, cimaProviderRoute} from '@/lib/constants';

export type PersonKeys = {
  markLeft: string;
  handOverAll: string;
  handOver: Record<string, string>;
  markRemoved: Record<string, string>;
};

/** What a hand-over dialog moves: one row, or everything still theirs (`item` null). */
type HandingOver = {
  item: {kind: HandOverItem; id: string; label: string} | null;
};

/** One row of "Owns or backs up": an app and the role the person has on it. */
type RoleRow = {id: string; name: string; kind: HandOverItem};
type NoticeRow = Footprint['notices'][number];

const ROLE_LABEL: Partial<Record<HandOverItem, string>> = {
  [HAND_OVER_ITEM.owner]: 'Owner',
  [HAND_OVER_ITEM.backupOwner]: 'Backup owner',
};
const column = (share: number) => proportional(share, {minWidth: 96});

/** Today in the user's own time zone, as YYYY-MM-DD. */
const todayIso = () => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/**
 * [79] What does this person still hold? The answer comes first: for someone who left, the leaver checklist's progress
 * ("5 of 9 done") and its one next step, handing everything to one person; then three sections, each row with its own
 * action: the apps they own or back up, the access to remove, and the notices assigned to them. Active people show what
 * they hold, and an Admin starts the checklist from here. Members view only.
 */
export function PersonView({footprint, recipients, keys}: {footprint: Footprint; recipients: {id: string; name: string}[]; keys: PersonKeys}) {
  const {person, owns, backs, access, notices, arrangements, risks, agreements, obligations, progress} = footprint;
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const hasLeft = person.status === PERSON_STATUS.left;
  const canAct = isAdmin && hasLeft;
  const [handingOver, setHandingOver] = useState<HandingOver | null>(null);
  const [toPersonId, setToPersonId] = useState('');
  const [isLeaving, setIsLeaving] = useState(false);
  const [leftOn, setLeftOn] = useState(todayIso());
  const [removingId, setRemovingId] = useState<string | null>(null);
  const handOver = useAction();
  const remove = useAction();
  const markLeft = useAction();
  const roles: RoleRow[] = [...owns.map((app) => ({...app, kind: HAND_OVER_ITEM.owner})), ...backs.map((app) => ({...app, kind: HAND_OVER_ITEM.backupOwner}))];

  function openHandOver(item: HandingOver['item']) {
    handOver.clearError();
    setToPersonId('');
    setHandingOver({item});
  }

  function submitHandOver() {
    const item = handingOver?.item;
    const key = item ? keys.handOver[handOverKey(item.kind, item.id)] : keys.handOverAll;
    handOver.run(
      () =>
        handOverAction(key, person.id, {
          toPersonId,
          ...(item ? {items: [{kind: item.kind, id: item.id}]} : {}),
        }),
      () => setHandingOver(null),
    );
  }

  function markRemoved(row: Access) {
    setRemovingId(row.id);
    remove.run(
      () => markAccessRemovedAction(keys.markRemoved[row.id], row.appId, row.id, ACCESS_REMOVAL_REASON_LEAVING),
      () => setRemovingId(null),
    );
  }

  const handOverButton = (item: NonNullable<HandingOver['item']>) =>
    canAct ? <Button label="Hand over" variant="secondary" size="sm" onClick={() => openHandOver(item)} /> : null;

  return (
    <PageFrame crumbs={[{label: 'Settings', href: ROUTES.settings}, {label: 'People', href: settingsRoute(SETTINGS_SECTION.people)}, {label: person.name}]}>
      <PageHeader
        title={person.name}
        description={hasLeft && person.leftOn ? `Left on ${formatDate(person.leftOn)}` : 'Active'}
        actions={isAdmin && !hasLeft ? <Button label="Start leaver checklist" variant="primary" onClick={() => setIsLeaving(true)} /> : undefined}
      />

      {hasLeft && (
        <ChecklistHero
          progress={progress}
          open={{owns: owns.length, backs: backs.length, access: access.length, notices: notices.length, arrangements: arrangements.length, risks: risks.length, agreements: agreements.length, obligations: obligations.length}}
          canAct={canAct && roles.length + notices.length > 0}
          onHandOverAll={() => openHandOver(null)}
        />
      )}
      <FormError error={remove.error} />

      <PanelCard title="Owns or backs up" subtitle="Active applications. Each one keeps an owner: hand it to someone active." isFlush>
        <Table
          aria-label="Applications they own or back up"
          data={roles}
          idKey="id"
          emptyState={<EmptyState title="No applications" description="They do not own or back up an active application." isCompact />}
          columns={[
            {
              key: 'name',
              header: 'Application',
              width: column(1.6),
              renderCell: (row: RoleRow) => <Link href={appRoute(row.id)}>{row.name}</Link>,
            },
            {
              key: 'kind',
              header: 'Role',
              width: column(1),
              renderCell: (row: RoleRow) => <Badge label={ROLE_LABEL[row.kind] ?? ''} variant="neutral" />,
            },
            {
              key: 'actions',
              header: '',
              width: column(0.8),
              renderCell: (row: RoleRow) => handOverButton({kind: row.kind, id: row.id, label: row.name}),
            },
          ]}
        />
      </PanelCard>

      <PanelCard
        title="Access to remove"
        subtitle="Remove their access in each system first, then mark it removed here. App Register does not revoke access."
        isFlush
      >
        <Table
          aria-label="Access to remove"
          data={access}
          idKey="id"
          emptyState={<EmptyState title="No access recorded" description="No application lists them as having access." isCompact />}
          columns={[
            {
              key: 'appName',
              header: 'Application',
              width: column(1.4),
              renderCell: (row: Access) => <Link href={appRoute(row.appId)}>{`${row.appName}${row.isAppArchived ? ' (archived)' : ''}`}</Link>,
            },
            {
              key: 'note',
              header: 'Note',
              width: column(1.8),
              renderCell: (row: Access) => row.note ?? '',
            },
            {
              key: 'actions',
              header: '',
              width: column(0.9),
              renderCell: (row: Access) =>
                canAct ? (
                  <Button
                    label="Mark removed"
                    variant="secondary"
                    size="sm"
                    isLoading={remove.isPending && removingId === row.id}
                    onClick={() => markRemoved(row)}
                  />
                ) : null,
            },
          ]}
        />
      </PanelCard>

      <PanelCard title="Assigned notices" subtitle="Open notices on active applications that they were looking after." isFlush>
        <Table
          aria-label="Notices assigned to them"
          data={notices}
          idKey="matchId"
          emptyState={<EmptyState title="No open notices" description="No open notice is assigned to them." isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Notice',
              width: column(1.8),
              renderCell: (row: NoticeRow) => <Link href={`${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, notice: row.matchId})}`}>{row.title}</Link>,
            },
            {
              key: 'appName',
              header: 'Application',
              width: column(1.2),
              renderCell: (row: NoticeRow) => row.appName,
            },
            {
              key: 'actions',
              header: '',
              width: column(0.8),
              renderCell: (row: NoticeRow) =>
                handOverButton({
                  kind: HAND_OVER_ITEM.notice,
                  id: row.matchId,
                  label: row.title,
                }),
            },
          ]}
        />
      </PanelCard>

      {arrangements.length > 0 && (
        <PanelCard title="Outsourcing arrangements" subtitle="CIMA arrangements they are the accountable owner of. Give each a new owner on its provider's page." isFlush>
          <Table
            aria-label="Outsourcing arrangements they own"
            data={arrangements}
            idKey="id"
            columns={[
              {key: 'provider', header: 'Provider', renderCell: (row: Footprint['arrangements'][number]) => <Link href={cimaProviderRoute(row.entityId, row.providerId)}>{row.providerName}</Link>},
              {key: 'service', header: 'Service', renderCell: (row: Footprint['arrangements'][number]) => row.service},
            ]}
          />
        </PanelCard>
      )}

      {risks.length > 0 && (
        <PanelCard title="CIMA risks" subtitle="Risks they are the accountable owner of. Give each a new owner on its entity's Risks tab." isFlush>
          <Table
            aria-label="CIMA risks they own"
            data={risks}
            idKey="id"
            columns={[{key: 'title', header: 'Risk', renderCell: (row: Footprint['risks'][number]) => <Link href={cimaEntityRoute(row.entityId, CIMA_TAB.risks)}>{row.title}</Link>}]}
          />
        </PanelCard>
      )}

      {agreements.length + obligations.length > 0 && (
        <PanelCard title="Contracts" subtitle="CIMA contract agreements they are the accountable owner of, and open obligations they own. Give each a new owner on the agreement's page." isFlush>
          <Table
            aria-label="Contracts and obligations they own"
            data={[
              ...agreements.map((row) => ({id: row.id, href: cimaAgreementRoute(row.entityId, row.id), label: row.title, detail: `Agreement with ${row.providerName}`})),
              ...obligations.map((row) => ({id: row.id, href: cimaAgreementRoute(row.entityId, row.agreementId), label: row.description, detail: `Obligation due ${formatDate(row.dueOn)}`})),
            ]}
            idKey="id"
            columns={[
              {key: 'label', header: 'Contract item', renderCell: (row) => <Link href={row.href}>{row.label}</Link>},
              {key: 'detail', header: 'What', renderCell: (row) => row.detail},
            ]}
          />
        </PanelCard>
      )}

      <EditDialog
        title={handingOver?.item ? `Hand over ${handingOver.item.label}` : `Hand everything ${person.name} holds to one person`}
        isOpen={handingOver !== null}
        onClose={() => setHandingOver(null)}
        onSave={submitHandOver}
        isSaving={handOver.isPending}
        error={handOver.error}
        saveLabel="Hand over"
        isSaveDisabled={!toPersonId}
      >
        <Selector
          label="To"
          options={recipients.map((recipient) => ({
            value: recipient.id,
            label: recipient.name,
          }))}
          value={toPersonId}
          onChange={(value) => setToPersonId(value ?? '')}
          hasSearch
          isRequired
        />
        <FootNote>
          {handingOver?.item
            ? 'They take over this role or notice. The change is recorded in the audit trail.'
            : 'They take over every application this person owns or backs up, and every open notice assigned to them. Access is marked removed separately.'}
        </FootNote>
      </EditDialog>

      <EditDialog
        title={`Start the leaver checklist for ${person.name}`}
        isOpen={isLeaving}
        onClose={() => setIsLeaving(false)}
        onSave={() =>
          markLeft.run(
            () => markPersonLeftAction(keys.markLeft, person.id, leftOn),
            () => setIsLeaving(false),
          )
        }
        isSaving={markLeft.isPending}
        error={markLeft.error}
        saveLabel="Mark as left"
      >
        <Text color="secondary" display="block">
          They are marked as left and can no longer be picked as an owner. Then hand over what they hold and mark their access removed.
        </Text>
        <DateInput label="Left on" value={isoDate(leftOn)} onChange={(value) => setLeftOn(value ?? '')} isRequired />
      </EditDialog>
    </PageFrame>
  );
}

type OpenCounts = {owns: number; backs: number; access: number; notices: number; arrangements: number; risks: number; agreements: number; obligations: number};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What is still theirs, in words ("2 applications owned · 1 backup role"), leaving out what is zero. */
function openBreakdown({owns, backs, access, notices, arrangements, risks, agreements, obligations}: OpenCounts): string[] {
  return [
    owns > 0 && plural(owns, 'application owned', 'applications owned'),
    backs > 0 && plural(backs, 'backup role', 'backup roles'),
    access > 0 && `${access} access to remove`,
    notices > 0 && plural(notices, 'assigned notice', 'assigned notices'),
    arrangements > 0 && plural(arrangements, 'outsourcing arrangement owned', 'outsourcing arrangements owned'),
    risks > 0 && plural(risks, 'CIMA risk owned', 'CIMA risks owned'),
    agreements > 0 && plural(agreements, 'contract owned', 'contracts owned'),
    obligations > 0 && plural(obligations, 'contract obligation owned', 'contract obligations owned'),
  ].filter((part): part is string => Boolean(part));
}

/**
 * The checklist's answer first (Figma 30:5352): how many items are still theirs as the display line, in the warning
 * colour, the bar, then what they are and how much is done; when it is complete, says so.
 */
function ChecklistHero({progress, open, canAct, onHandOverAll}: {progress: Footprint['progress']; open: OpenCounts; canAct: boolean; onHandOverAll: () => void}) {
  const openCount = open.owns + open.backs + open.access + open.notices + open.arrangements + open.risks + open.agreements + open.obligations;
  if (openCount === 0) {
    return (
      <Banner
        status="success"
        title="Leaver checklist complete"
        description={progress.total > 0 ? `All ${progress.total} items are handed over or marked removed.` : 'They held nothing to hand over or remove.'}
        collapsible={false}
      />
    );
  }
  const hasHandOver = open.owns + open.backs + open.notices + open.arrangements + open.risks + open.agreements + open.obligations > 0;
  const verb = open.access === 0 ? 'to hand over' : hasHandOver ? 'to hand over or remove' : 'to remove';
  return (
    <Card padding={4}>
      <HStack gap={6} vAlign="center" hAlign="between" wrap="wrap">
        <VStack gap={2} style={{flex: '1 1 20rem'}}>
          <Text type="display-2" display="block" hasTabularNumbers style={{color: 'var(--color-text-warning)'}}>
            {`${plural(openCount, 'item', 'items')} ${verb}`}
          </Text>
          <ProgressBar label="Leaver checklist" value={progress.done} max={progress.total} isLabelHidden />
          <Text color="secondary">
            {[...openBreakdown(open), ''].join(' · ')}
            <Text color="secondary">{`${progress.done} of ${progress.total} done`}</Text>
          </Text>
        </VStack>
        {canAct && <Button label="Hand all over to one person" variant="primary" onClick={onHandOverAll} />}
      </HStack>
    </Card>
  );
}
