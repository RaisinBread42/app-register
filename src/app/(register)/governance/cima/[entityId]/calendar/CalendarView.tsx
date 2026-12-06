'use client';

import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {CALENDAR_REMINDERS_MAX, CALENDAR_REMINDER_MAX_DAYS, FILTER_ALL, type CalendarKind, type CalendarState} from '@/lib/constants';
import {filterCalendar} from '@/lib/cima/calendar';
import type {CimaCalendar, CimaCalendarDelivery, CimaCalendarItem, LegalEntity} from '@/lib/ui/api-client';
import {
  CALENDAR_DELIVERY_STATUS,
  CALENDAR_KIND_LABEL,
  CALENDAR_KIND_OPTIONS,
  CALENDAR_STATE_LABEL,
  CALENDAR_STATE_OPTIONS,
  CALENDAR_STATE_TONE,
  RETRYABLE_DELIVERY,
  cadenceBasisText,
  calendarDeliveryDetail,
  calendarHeadline,
  calendarItemRoute,
  calendarItemTitle,
  calendarSummary,
  deliveryWhenText,
  recurrenceText,
} from '@/lib/ui/cima-calendar';
import {parseOffsets} from '@/lib/ui/cima-contracts';
import {formatDate, formatDateTime} from '@/lib/ui/register-view';
import {retryCalendarDeliveryAction, setCalendarRemindersAction} from '../../../../actions';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {useAction} from '../../../../_components/use-action';

type Props = {
  entity: LegalEntity;
  calendar: CimaCalendar;
  /** The compliance owner or a tenant admin, on an entity that is not archived: changes the offsets and retries a reminder. */
  mayManage: boolean;
  keys: {reminders: string; retry: Record<string, string>};
};

const column = (share: number) => proportional(share, {minWidth: 96});
const KIND_FILTERS = [{value: FILTER_ALL, label: 'Any kind'}, ...CALENDAR_KIND_OPTIONS];
const STATE_FILTERS = [{value: FILTER_ALL, label: 'Any state'}, ...CALENDAR_STATE_OPTIONS];
const itemKey = (item: CimaCalendarItem) => `${item.source}:${item.sourceId}:${item.dueOn ?? ''}`;

function StateLine({item}: {item: CimaCalendarItem}) {
  const label = CALENDAR_STATE_LABEL[item.state];
  return (
    <VStack gap={0.5}>
      <HStack gap={2} vAlign="center">
        <StatusDot variant={CALENDAR_STATE_TONE[item.state]} label={label} />
        <Text>{label}</Text>
      </HStack>
      {item.escalatedAt && (
        <Text type="supporting" color="secondary">
          {`Escalated ${formatDateTime(item.escalatedAt)}`}
        </Text>
      )}
    </VStack>
  );
}

/**
 * [102] Calendar: what does this entity owe, and by when? The heading answers with what is overdue or due next; every
 * dated thing follows, soonest first, each with its register's link, how it recurs and whether a verified CIMA clause or
 * policy sets that; then the reminder offsets and how each reminder went. Nothing here is a primary action: dates are
 * changed in their registers.
 */
export function CalendarView({entity, calendar, mayManage, keys}: Props) {
  const [kind, setKind] = useState<string>(FILTER_ALL);
  const [state, setState] = useState<string>(FILTER_ALL);
  const [isChangingReminders, setChangingReminders] = useState(false);
  const [offsetsText, setOffsetsText] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const reminders = useAction();
  const retry = useAction();
  const offsets = parseOffsets(offsetsText);
  const shown = filterCalendar(calendar.items, {kind: kind === FILTER_ALL ? null : (kind as CalendarKind), state: state === FILTER_ALL ? null : (state as CalendarState)});

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <VStack gap={2}>
          <Heading level={2}>{calendarHeadline(calendar.items)}</Heading>
          <Text color="secondary">{calendarSummary(calendar.items)}</Text>
        </VStack>
      </Card>

      {calendar.hasNoRecipient && (
        <Banner status="warning" title="Nobody gets the reminders" description="This entity has no compliance owner, so reminders go to nobody and only an overdue task reaches the workspace admins: a gap. Name one in Settings › Roles." collapsible={false} />
      )}

      <HStack gap={3} wrap="wrap">
        <Selector label="Kind" isLabelHidden options={KIND_FILTERS} value={kind} onChange={(value) => setKind(value ?? FILTER_ALL)} />
        <Selector label="State" isLabelHidden options={STATE_FILTERS} value={state} onChange={(value) => setState(value ?? FILTER_ALL)} />
      </HStack>

      <PanelCard title="Due dates" subtitle={`${shown.length} of ${calendar.items.length} · dates in ${calendar.timeZone}, today ${formatDate(calendar.today)}`} isFlush>
        <Table
          aria-label="Due dates"
          data={shown}
          idKey={itemKey}
          emptyState={<EmptyState title="Nothing matches these filters" description="Choose another kind or state." isCompact />}
          columns={[
            {key: 'dueOn', header: 'Due', width: column(1), renderCell: (row: CimaCalendarItem) => (row.dueOn ? formatDate(row.dueOn) : <Text color="secondary">No date</Text>)},
            {
              key: 'title',
              header: 'Task',
              width: column(2.4),
              renderCell: (row: CimaCalendarItem) => (
                <VStack gap={0.5}>
                  <Link href={calendarItemRoute(entity.id, row)}>{calendarItemTitle(row)}</Link>
                  <Text type="supporting" color="secondary">
                    {CALENDAR_KIND_LABEL[row.kind]}
                  </Text>
                </VStack>
              ),
            },
            {key: 'recurrence', header: 'Repeats', width: column(1.3), renderCell: recurrenceText},
            {key: 'basis', header: 'Set by', width: column(0.9), renderCell: cadenceBasisText},
            {key: 'state', header: 'State', width: column(1.3), renderCell: (row: CimaCalendarItem) => <StateLine item={row} />},
          ]}
        />
      </PanelCard>

      <PanelCard
        title="Reminders"
        subtitle="How many days before each due date the compliance owners are reminded; once a date passes, they and the workspace admins are told it is overdue."
        action={mayManage && <Button label="Change reminders" variant="secondary" onClick={() => (reminders.clearError(), setOffsetsText(calendar.reminders.offsetDays.join(', ')), setChangingReminders(true))} />}
        isFlush>
        <VStack gap={0}>
          <VStack paddingInline={5} paddingBlockEnd={3}>
            <Text>{`${calendar.reminders.offsetDays.join(', ')} days before the due date${calendar.reminders.isDefault ? ' (the default)' : ''}. An email names no record: it links here.`}</Text>
          </VStack>
          {retry.error && (
            <VStack paddingInline={5} paddingBlock={3}>
              <Banner status="error" title="Not retried" description={retry.error} collapsible={false} />
            </VStack>
          )}
          <Table
            aria-label="Reminder deliveries"
            data={calendar.deliveries}
            idKey="id"
            emptyState={<EmptyState title="No reminders yet" description="A reminder appears here once a due date comes within its first offset." isCompact />}
            columns={[
              {key: 'due', header: 'Task due', width: column(1.4), renderCell: (row: CimaCalendarDelivery) => `${CALENDAR_KIND_LABEL[row.taskKind]}, ${formatDate(row.dueOn)}`},
              {key: 'when', header: 'Reminder', width: column(1.1), renderCell: deliveryWhenText},
              {key: 'recipient', header: 'To', width: column(1), renderCell: (row: CimaCalendarDelivery) => row.recipient ?? <Text color="secondary">No longer a member</Text>},
              {
                key: 'status',
                header: 'Status',
                width: column(2),
                renderCell: (row: CimaCalendarDelivery) => (
                  <VStack gap={0.5}>
                    <HStack gap={2} vAlign="center">
                      <StatusDot variant={CALENDAR_DELIVERY_STATUS[row.status].variant} label={CALENDAR_DELIVERY_STATUS[row.status].label} />
                      <Text>{CALENDAR_DELIVERY_STATUS[row.status].label}</Text>
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {calendarDeliveryDetail(row)}
                    </Text>
                  </VStack>
                ),
              },
              {
                key: 'actions',
                header: '',
                width: column(0.7),
                renderCell: (row: CimaCalendarDelivery) =>
                  mayManage &&
                  RETRYABLE_DELIVERY.includes(row.status) && (
                    <Button
                      label="Retry"
                      variant="ghost"
                      size="sm"
                      isLoading={retry.isPending && retryingId === row.id}
                      onClick={() => {
                        setRetryingId(row.id);
                        retry.run(() => retryCalendarDeliveryAction(keys.retry[row.id], entity.id, row.id));
                      }}
                    />
                  ),
              },
            ]}
          />
        </VStack>
      </PanelCard>

      <EditDialog
        title="Change reminders"
        subtitle={entity.legalName}
        isOpen={isChangingReminders}
        onClose={() => setChangingReminders(false)}
        onSave={() => offsets && reminders.run(() => setCalendarRemindersAction(keys.reminders, entity.id, offsets), () => setChangingReminders(false))}
        isSaving={reminders.isPending}
        error={reminders.error}
        saveLabel="Save reminders"
        isSaveDisabled={!offsets}>
        <TextInput
          label="Days before the due date"
          description={`Up to ${CALENDAR_REMINDERS_MAX} numbers of days, each from 1 to ${CALENDAR_REMINDER_MAX_DAYS}, separated by commas, such as 90, 60, 30.`}
          value={offsetsText}
          onChange={setOffsetsText}
          isRequired
        />
      </EditDialog>
    </VStack>
  );
}
