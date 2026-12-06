'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {DEFAULT_DIGEST_TIME_ZONE, DELIVERY_STATUS, DIGEST_DEADLINE_WINDOWS_DAYS, EMAIL_PROVIDER, type DeliveryStatus} from '@/lib/constants';
import {timeZones} from '@/lib/contract-dates';
import type {DigestDelivery, DigestDryRun, DigestView} from '@/lib/ui/api-client';
import {formatDate, formatDateTime} from '@/lib/ui/register-view';
import {dryRunDigestAction, updateDigestAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';
import {CardPartHeading, sendingState} from './NotificationsSection';

type PlanRow = DigestDryRun['plan'][number];

const STATUS_LABEL: Record<DeliveryStatus, string> = {
  [DELIVERY_STATUS.pending]: 'Queued',
  [DELIVERY_STATUS.sending]: 'Sending',
  [DELIVERY_STATUS.sent]: 'Sent',
  [DELIVERY_STATUS.failed]: 'Failed',
  [DELIVERY_STATUS.interrupted]: 'Interrupted',
  [DELIVERY_STATUS.skipped]: 'Not sent',
};
const column = (share: number) => proportional(share, {minWidth: 96});
const sameIds = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

/**
 * [40] Settings › Notifications › Weekly digest (laid out to Figma 32:4785 / 32:5348 in [121]): who gets it (people opt
 * in and out here), whether empty weeks are sent, the time zone of its Monday-to-Sunday weeks, then a dry run and
 * sending on or off. Its buttons are secondary: the reminders hold the page's one primary.
 */
export function DigestSection({view, people}: {view: DigestView; people: {id: string; name: string}[]}) {
  const {settings} = view;
  const [recipientIds, setRecipientIds] = useState(settings.recipientIds);
  const [isSentWhenEmpty, setIsSentWhenEmpty] = useState(settings.isSentWhenEmpty);
  const [timeZone, setTimeZone] = useState(settings.timeZone);
  const [dryRun, setDryRun] = useState<DigestDryRun | null>(null);
  const save = useAction();
  const check = useAction();
  const toggle = useAction();
  const isChanged = !sameIds(recipientIds, settings.recipientIds) || isSentWhenEmpty !== settings.isSentWhenEmpty || timeZone !== settings.timeZone;

  return (
    <PanelCard
      title="Weekly digest"
      subtitle={`Each Monday, one email per person about their own applications for the week before: new notices, deadlines in the next ${DIGEST_DEADLINE_WINDOWS_DAYS.join(', ')} days, sources out of date, and what was handled.`}>
      <VStack gap={3}>
        <Divider />
        <FormError error={save.error} />
        <MultiSelector
          label="Send the weekly digest to"
          options={people.map(({id, name}) => ({value: id, label: name}))}
          value={recipientIds}
          onChange={setRecipientIds}
          triggerDisplay="labels"
          placeholder="Nobody yet"
        />
        <CheckboxInput label="Send it even when someone has nothing new" value={isSentWhenEmpty} onChange={setIsSentWhenEmpty} />
        <Selector label="Weeks run Monday to Sunday in" options={timeZones()} value={timeZone} onChange={(zone) => setTimeZone(zone ?? DEFAULT_DIGEST_TIME_ZONE)} hasSearch />
        <HStack gap={2}>
          <Button
            label="Save digest settings"
            isDisabled={!isChanged}
            isLoading={save.isPending}
            onClick={() => save.run(() => updateDigestAction({recipientIds, isSentWhenEmpty, timeZone}), () => setDryRun(null))}
          />
        </HStack>
        <FootNote>The first daily run on or after Monday 00:00 in that time zone sends it, once per person and week. Only active people get it.</FootNote>
        <Divider />
        <CardPartHeading title="Digest sending" state={sendingState(settings.isSendingEnabled)} />
        <Text type="supporting" color="secondary">
          {settings.isSendingEnabled ? 'On: the daily job sends the weekly digest.' : 'Off: no digest is sent. Run a dry run to see who would get what.'}
        </Text>
        <FormError error={check.error ?? toggle.error} />
        <HStack gap={2} wrap="wrap">
          <Button label="Run digest dry run" isLoading={check.isPending} onClick={() => check.run(() => dryRunDigestAction(), (result) => setDryRun(result.dryRun ?? null))} />
          <Button
            label={settings.isSendingEnabled ? 'Turn digest off' : 'Turn digest on'}
            isLoading={toggle.isPending}
            onClick={() => toggle.run(() => updateDigestAction({isSendingEnabled: !settings.isSendingEnabled}))}
          />
        </HStack>
        {dryRun && (
          <>
            <Text type="supporting" color="secondary">{`The next run covers ${formatDate(dryRun.week.start)} to ${formatDate(dryRun.week.end)}.`}</Text>
            <Table
              aria-label="Who the next run would send the digest to"
              data={dryRun.plan.map((row) => ({...row, id: row.personId}))}
              idKey="id"
              emptyState={<EmptyState title="Nobody is on the list" description="Choose who gets the weekly digest above." isCompact />}
              columns={[
                {key: 'name', header: 'Person', width: column(1.4), renderCell: (row: PlanRow) => row.name},
                {key: 'willSend', header: 'Next run', width: column(1), renderCell: (row: PlanRow) => (row.willSend ? 'Sends the digest' : 'No email')},
                {key: 'note', header: 'Why', width: column(2), renderCell: (row: PlanRow) => row.note},
              ]}
            />
          </>
        )}
      </VStack>
    </PanelCard>
  );
}

/** [40] The latest weekly digests, newest week first: the Delivery history's second tab. */
export function DigestHistory({deliveries}: {deliveries: DigestDelivery[]}) {
  return (
    <Table
      aria-label="Weekly digests"
      data={deliveries}
      idKey="id"
      emptyState={<EmptyState title="No digest yet" description="Digests appear here once the digest is on and a week has ended." isCompact />}
      columns={[
        {key: 'recipient', header: 'Person', width: column(1.3), renderCell: (row: DigestDelivery) => row.recipient},
        {key: 'weekStart', header: 'Week of', width: column(1), renderCell: (row: DigestDelivery) => formatDate(row.weekStart)},
        {
          key: 'status',
          header: 'Status',
          width: column(1),
          renderCell: (row: DigestDelivery) => (
            <Badge label={row.status === DELIVERY_STATUS.sent && row.provider === EMAIL_PROVIDER.sink ? 'Recorded only' : STATUS_LABEL[row.status]} variant={row.status === DELIVERY_STATUS.failed ? 'red' : row.status === DELIVERY_STATUS.sent ? 'green' : 'neutral'} />
          ),
        },
        {key: 'itemCount', header: 'Items', width: column(0.6), renderCell: (row: DigestDelivery) => String(row.itemCount)},
        {key: 'detail', header: 'Detail', width: column(1.8), renderCell: (row: DigestDelivery) => row.lastError ?? (row.sentAt ? `Sent ${formatDateTime(row.sentAt)}` : '')},
      ]}
    />
  );
}
