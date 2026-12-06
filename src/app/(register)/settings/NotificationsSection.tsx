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
import {Divider} from '@astryxdesign/core/Divider';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {DELIVERY_HISTORY_TAB, DELIVERY_MAX_ATTEMPTS, DELIVERY_STATUS, EMAIL_PROVIDER, NOTICE_ALERT_OFFSET_DAYS, appRoute, type DeliveryHistoryTab, type DeliveryStatus} from '@/lib/constants';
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
const HISTORY_PANEL_ID = 'delivery-history-panel';
const HISTORY_TAB_LABEL: Record<DeliveryHistoryTab, string> = {[DELIVERY_HISTORY_TAB.reminders]: 'Reminder deliveries', [DELIVERY_HISTORY_TAB.digests]: 'Weekly digests'};
/** Below this width the reminders and the digest stack instead of sitting side by side. */
const SETTINGS_CARD_MIN_WIDTH = 360;

/** The heading of a part inside a card ("Recipients", "Sending"), with its state beside it when it has one. */
export function CardPartHeading({title, state}: {title: string; state?: {label: string; isOn: boolean}}) {
  return (
    <HStack gap={2} vAlign="center">
      <Heading level={3}>{title}</Heading>
      {state && <Badge label={state.label} variant={state.isOn ? 'green' : 'neutral'} />}
    </HStack>
  );
}

/** "On" or "Off" beside a part that sends email. */
export const sendingState = (isOn: boolean) => ({label: isOn ? 'On' : 'Off', isOn});

/**
 * Settings › Notifications ([35], laid out to Figma 32:4785 / 32:5348 in [121]): whether email is connected, then the
 * deadline reminders (who gets them, the dry run that has to come before sending is turned on) beside the weekly
 * digest, then the delivery history: every reminder with its state, failed and interrupted ones retryable, and the
 * weekly digests. Names only: no address is shown or sent to the browser. One primary: the next step for the reminders.
 */
export function NotificationsSection({
  view,
  people,
  keys,
  digest,
  digestHistory,
}: {
  view: NotificationsView;
  people: {id: string; name: string}[];
  keys: Keys;
  /** The weekly digest's card (DigestSection), beside the reminders. */
  digest: React.ReactNode;
  /** The weekly digests sent (DigestHistory), the history's second tab. */
  digestHistory: React.ReactNode;
}) {
  const {settings, deliveries, emailProvider} = view;
  const [toOwner, setToOwner] = useState(settings.toOwner);
  const [toBackup, setToBackup] = useState(settings.toBackup);
  const [extra, setExtra] = useState(settings.extraRecipientIds);
  const [plan, setPlan] = useState<PlannedEmail[] | null>(null);
  const [historyTab, setHistoryTab] = useState<DeliveryHistoryTab>(DELIVERY_HISTORY_TAB.reminders);
  const save = useAction();
  const dryRun = useAction();
  const toggle = useAction();
  const retry = useAction();
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const isSink = emailProvider === EMAIL_PROVIDER.sink;
  const isChanged = toOwner !== settings.toOwner || toBackup !== settings.toBackup || [...extra].sort().join() !== [...settings.extraRecipientIds].sort().join();
  // The next step is the one primary: unsaved recipients first, then a dry run, then turning sending on; nothing once it is on.
  const isDryRunNext = !isChanged && !settings.isSendingEnabled && !settings.dryRunAt;
  const isTurnOnNext = !isChanged && !settings.isSendingEnabled && !!settings.dryRunAt;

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
      <Grid columns={{minWidth: SETTINGS_CARD_MIN_WIDTH, max: 2}} gap={4} align="stretch">
        <PanelCard title="Deadline reminders" subtitle={`Sent ${NOTICE_ALERT_OFFSET_DAYS.join(', ')} days before each notice deadline, on that day in the contract's time zone.`}>
          <VStack gap={3}>
            <Divider />
            <CardPartHeading title="Recipients" />
            <FormError error={save.error} />
            <CheckboxInput label="Each application's owner" value={toOwner} onChange={setToOwner} />
            <CheckboxInput label="Each application's backup owner" value={toBackup} onChange={setToBackup} />
            <MultiSelector label="Also send every reminder to" options={people.map(({id, name}) => ({value: id, label: name}))} value={extra} onChange={setExtra} triggerDisplay="labels" placeholder="Nobody else" />
            <HStack gap={2}>
              <Button label="Save recipients" variant={isChanged ? 'primary' : 'secondary'} isDisabled={!isChanged} isLoading={save.isPending} onClick={() => save.run(() => updateNotificationsAction(keys.save, {toOwner, toBackup, extraRecipientIds: extra}), () => setPlan(null))} />
            </HStack>
            <FootNote>Changing the recipients turns sending off until a new dry run has shown who would get what. Only active people are sent to.</FootNote>
            <Divider />
            <CardPartHeading title="Sending" state={sendingState(settings.isSendingEnabled)} />
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                {settings.isSendingEnabled ? 'On: the daily job sends due reminders, and the CIMA calendar’s reminders and overdue escalations.' : 'Off: nothing is sent, CIMA calendar reminders included. Run a dry run first, then turn it on.'}
              </Text>
              <Text type="supporting" color="secondary">
                {settings.dryRunAt ? `Last dry run: ${formatDateTime(settings.dryRunAt)}.` : 'No dry run since the recipients last changed.'}
              </Text>
            </VStack>
            <FormError error={dryRun.error ?? toggle.error} />
            <HStack gap={2} wrap="wrap">
              <Button
                label="Run dry run"
                variant={isDryRunNext ? 'primary' : 'secondary'}
                isLoading={dryRun.isPending}
                onClick={() => dryRun.run(() => dryRunAlertsAction(keys.dryRun), (result) => setPlan(result.plan ?? []))}
              />
              <Button
                label={settings.isSendingEnabled ? 'Turn sending off' : 'Turn sending on'}
                variant={isTurnOnNext ? 'primary' : 'secondary'}
                isDisabled={!settings.isSendingEnabled && !settings.dryRunAt}
                isLoading={toggle.isPending}
                onClick={() => toggle.run(() => updateNotificationsAction(keys.save, {isSendingEnabled: !settings.isSendingEnabled}))}
              />
            </HStack>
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
        {digest}
      </Grid>

      <PanelCard title="Delivery history" subtitle="Each reminder and weekly digest, newest first. Failed reminders are retried with a growing wait; interrupted ones wait for you." isFlush>
        <VStack gap={0}>
          <VStack paddingInline={5}>
            <TabList value={historyTab} onChange={(value) => setHistoryTab(value as DeliveryHistoryTab)} role="tablist" hasDivider>
              {Object.values(DELIVERY_HISTORY_TAB).map((tab) => (
                <Tab key={tab} value={tab} label={HISTORY_TAB_LABEL[tab]} panelId={HISTORY_PANEL_ID} />
              ))}
            </TabList>
          </VStack>
          <VStack gap={0} role="tabpanel" id={HISTORY_PANEL_ID} aria-label={HISTORY_TAB_LABEL[historyTab]}>
            {historyTab === DELIVERY_HISTORY_TAB.digests ? (
              digestHistory
            ) : (
              <>
                {retry.error && (
                  <VStack paddingInline={5} paddingBlock={3}>
                    <Banner status="error" title="Not retried" description={retry.error} collapsible={false} />
                  </VStack>
                )}
                <Table
                  aria-label={HISTORY_TAB_LABEL[DELIVERY_HISTORY_TAB.reminders]}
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
              </>
            )}
          </VStack>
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
