'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {DELIVERY_MAX_ATTEMPTS, DELIVERY_STATUS, EMAIL_PROVIDER, NOTICE_ALERT_OFFSET_DAYS, appRoute, type DeliveryStatus} from '@/lib/constants';
import type {AlertDelivery, NotificationsView, PlannedEmail} from '@/lib/ui/api-client';
import {formatDate, formatDateTime} from '@/lib/ui/register-view';
import {dryRunAlertsAction, retryDeliveryAction, updateNotificationsAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

type Keys = {save: string; dryRun: string; retry: string};

const STATUS_BADGE: Record<DeliveryStatus, {label: string; variant: 'green' | 'yellow' | 'red' | 'neutral'}> = {
  [DELIVERY_STATUS.pending]: {label: 'Queued', variant: 'neutral'},
  [DELIVERY_STATUS.sending]: {label: 'Sending', variant: 'neutral'},
  [DELIVERY_STATUS.sent]: {label: 'Sent', variant: 'green'},
  [DELIVERY_STATUS.failed]: {label: 'Failed', variant: 'red'},
  [DELIVERY_STATUS.interrupted]: {label: 'Interrupted', variant: 'yellow'},
  [DELIVERY_STATUS.skipped]: {label: 'Not sent', variant: 'neutral'},
};
/** A delivery the test sink took: recorded, never delivered. */
const RECORDED_ONLY = {label: 'Recorded only', variant: 'neutral'} as const;
const RETRYABLE: DeliveryStatus[] = [DELIVERY_STATUS.failed, DELIVERY_STATUS.interrupted];
const column = (share: number) => proportional(share, {minWidth: 96});

/**
 * Settings › Notifications ([35]): who gets the deadline reminders, the dry run that has
 * to come before sending is turned on, and every delivery with its state, failed and
 * interrupted ones retryable. Names only: no address is shown or sent to the browser.
 */
export function NotificationsSection({view, people, keys}: {view: NotificationsView; people: {id: string; name: string}[]; keys: Keys}) {
  const {settings, deliveries, emailProvider} = view;
  const [toOwner, setToOwner] = useState(settings.toOwner);
  const [toBackup, setToBackup] = useState(settings.toBackup);
  const [extra, setExtra] = useState(settings.extraRecipientIds);
  const [plan, setPlan] = useState<PlannedEmail[] | null>(null);
  const save = useAction();
  const dryRun = useAction();
  const toggle = useAction();
  const retry = useAction();
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const isSink = emailProvider === EMAIL_PROVIDER.sink;
  const isChanged = toOwner !== settings.toOwner || toBackup !== settings.toBackup || [...extra].sort().join() !== [...settings.extraRecipientIds].sort().join();

  return (
    <VStack gap={4}>
      {isSink && (
        <Banner
          status="warning"
          title="Email is not connected yet"
          description="No email provider is set up, so reminders go to a test sink: they are recorded here, and nobody receives them. Those deliveries read “Recorded only”."
          collapsible={false}
        />
      )}
      <PanelCard title="Recipients" subtitle={`Reminders go out ${NOTICE_ALERT_OFFSET_DAYS.join(', ')} days before each cancellation deadline, on that day in the contract's time zone.`}>
        <VStack gap={3}>
          <FormError error={save.error} />
          <CheckboxInput label="Each application's owner" value={toOwner} onChange={setToOwner} />
          <CheckboxInput label="Each application's backup owner" value={toBackup} onChange={setToBackup} />
          <MultiSelector label="Also send every reminder to" options={people.map(({id, name}) => ({value: id, label: name}))} value={extra} onChange={setExtra} triggerDisplay="labels" placeholder="Nobody else" />
          <HStack gap={2}>
            <Button label="Save recipients" variant="primary" isDisabled={!isChanged} isLoading={save.isPending} onClick={() => save.run(() => updateNotificationsAction(keys.save, {toOwner, toBackup, extraRecipientIds: extra}), () => setPlan(null))} />
          </HStack>
          <FootNote>Changing the recipients turns sending off until a new dry run has shown who would get what. Only active people are sent to.</FootNote>
        </VStack>
      </PanelCard>

      <PanelCard
        title="Sending"
        subtitle={settings.isSendingEnabled ? 'On: the daily job sends due reminders.' : 'Off: nothing is sent. Run a dry run first, then turn it on.'}
        action={
          <HStack gap={2}>
            <Button
              label="Run dry run"
              size="sm"
              isLoading={dryRun.isPending}
              onClick={() => dryRun.run(() => dryRunAlertsAction(keys.dryRun), (result) => setPlan(result.plan ?? []))}
            />
            <Button
              label={settings.isSendingEnabled ? 'Turn sending off' : 'Turn sending on'}
              variant={settings.isSendingEnabled ? 'secondary' : 'primary'}
              size="sm"
              isDisabled={!settings.isSendingEnabled && !settings.dryRunAt}
              isLoading={toggle.isPending}
              onClick={() => toggle.run(() => updateNotificationsAction(keys.save, {isSendingEnabled: !settings.isSendingEnabled}))}
            />
          </HStack>
        }>
        <VStack gap={3}>
          <FormError error={dryRun.error ?? toggle.error} />
          <Text type="supporting" color="secondary">
            {settings.dryRunAt ? `Last dry run: ${formatDateTime(settings.dryRunAt)}.` : 'No dry run since the recipients last changed.'}
          </Text>
          {plan && (
            <Table
              aria-label="What the next send would email"
              data={plan.map((row, index) => ({...row, id: `${row.appId}-${row.offsetDays}-${index}`}))}
              idKey="id"
              emptyState={<EmptyState title="Nothing would be sent now" description="No reminder is due, and nothing is waiting to be retried." isCompact />}
              columns={[
                {key: 'appName', header: 'Application', width: column(1.5), renderCell: (row: PlannedEmail) => <Link href={appRoute(row.appId)}>{row.appName}</Link>},
                {key: 'deadline', header: 'Deadline', width: column(1), renderCell: (row: PlannedEmail) => formatDate(row.deadline)},
                {key: 'offsetDays', header: 'Reminder', width: column(0.9), renderCell: (row: PlannedEmail) => `${row.offsetDays} days before`},
                {key: 'recipients', header: 'To', width: column(1.8), renderCell: (row: PlannedEmail) => (row.recipients.length ? row.recipients.join(', ') : 'Nobody: no active recipient')},
              ]}
            />
          )}
        </VStack>
      </PanelCard>

      <PanelCard title="Deliveries" subtitle="Each reminder to each person, newest first. Failed ones are retried with a growing wait; interrupted ones wait for you." isFlush>
        <VStack gap={0}>
          {retry.error && (
            <VStack paddingInline={5} paddingBlockEnd={3}>
              <Banner status="error" title="Not retried" description={retry.error} collapsible={false} />
            </VStack>
          )}
          <Table
            aria-label="Reminder deliveries"
            data={deliveries}
            idKey="id"
            emptyState={<EmptyState title="Nothing sent yet" description="Deliveries appear here once sending is on and a reminder falls due." isCompact />}
            columns={[
              {key: 'appName', header: 'Application', width: column(1.4), renderCell: (row: AlertDelivery) => <Link href={appRoute(row.appId)}>{row.appName}</Link>},
              {
                key: 'status',
                header: 'Status',
                width: column(1.6),
                renderCell: (row: AlertDelivery) => {
                  const badge = row.status === DELIVERY_STATUS.sent && row.provider === EMAIL_PROVIDER.sink ? RECORDED_ONLY : STATUS_BADGE[row.status];
                  return (
                    <VStack gap={0.5} hAlign="start">
                      <Badge label={badge.label} variant={badge.variant} />
                      <Text type="supporting" color="secondary">
                        {deliveryDetail(row)}
                      </Text>
                    </VStack>
                  );
                },
              },
              {key: 'recipient', header: 'To', width: column(1.1), renderCell: (row: AlertDelivery) => row.recipient},
              {key: 'reminder', header: 'Reminder', width: column(1.2), renderCell: (row: AlertDelivery) => `${row.offsetDays} days before ${formatDate(row.deadline)}`},
              {
                key: 'actions',
                header: '',
                width: column(0.8),
                renderCell: (row: AlertDelivery) =>
                  RETRYABLE.includes(row.status) && (
                    <Button
                      label="Retry"
                      variant="ghost"
                      size="sm"
                      isLoading={retry.isPending && retryingId === row.id}
                      onClick={() => {
                        setRetryingId(row.id);
                        retry.run(() => retryDeliveryAction(keys.retry, row.id));
                      }}
                    />
                  ),
              },
            ]}
          />
        </VStack>
      </PanelCard>
    </VStack>
  );
}

function deliveryDetail(row: AlertDelivery): string {
  if (row.status === DELIVERY_STATUS.sent && row.sentAt) {
    return row.provider === EMAIL_PROVIDER.sink ? `Taken by the test sink ${formatDateTime(row.sentAt)}: not delivered` : `Sent ${formatDateTime(row.sentAt)}`;
  }
  if (row.status === DELIVERY_STATUS.skipped) {
    return row.lastError ?? '';
  }
  const tries = `${row.attempts} ${row.attempts === 1 ? 'try' : 'tries'}`;
  const isGivenUp = row.status === DELIVERY_STATUS.failed && row.attempts >= DELIVERY_MAX_ATTEMPTS;
  const next = isGivenUp ? '; no more tries: retry by hand' : row.status === DELIVERY_STATUS.failed && row.nextAttemptAt ? `; next try ${formatDateTime(row.nextAttemptAt)}` : '';
  return row.lastError ? `${row.lastError} · ${tries}${next}` : tries;
}
