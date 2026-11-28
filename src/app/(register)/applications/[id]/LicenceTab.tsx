'use client';

import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {VStack} from '@astryxdesign/core/VStack';
import {CONTRACT_DECISION, CONTRACT_DECISIONS, DEFAULT_CONTRACT_TIME_ZONE, LICENCE_DIALOG, ROUTES, type ContractDecision, type LicenceDialog} from '@/lib/constants';
import {cancellationDeadline, timeZones} from '@/lib/contract-dates';
import type {AppDetail, ContractDecisionView, ContractInput, ContractVersion} from '@/lib/ui/api-client';
import {CONTRACT_DECISION_LABEL, MANUAL_COVERAGE, NOT_SET, formatCost, orDash} from '@/lib/ui/copy';
import {deadlineBasis, formatDate, formatDateTime} from '@/lib/ui/register-view';
import {recordDecisionAction, saveContractAction} from '../../actions';
import {KeyValueRows, PanelCard} from '../../_components/Cards';
import {EditDialog} from '../../_components/EditDialog';
import {ManualDimensionPill} from '../../_components/Health';
import {isoDate} from '../../_components/iso-date';
import {useAction} from '../../_components/use-action';

type Keys = {saveContract: string; recordDecision: string};
const DECISION_OPTIONS = CONTRACT_DECISIONS.map((value) => ({value, label: CONTRACT_DECISION_LABEL[value]}));
const column = (share: number) => proportional(share, {minWidth: 110});

/**
 * The Licences tab ([34], Journey D): the contract (renewal date, auto-renew, notice
 * period, time zone), the cancellation deadline worked out from it or set by hand, the
 * decision at that deadline, and the history of both. Then supplier, billing and cost.
 */
export function LicenceTab({app, keys, isReadOnly}: {app: AppDetail; keys: Keys; isReadOnly: boolean}) {
  const [dialog, setDialog] = useState<LicenceDialog | null>(null);
  const {contract} = app;
  return (
    <VStack gap={4}>
      <PanelCard
        title="Contract and deadlines"
        subtitle="When the contract renews, how much notice it needs, and the last day to give it"
        action={
          !isReadOnly && (
            <HStack gap={2}>
              <Button label="Record decision" size="sm" isDisabled={!contract?.cancellationDeadline} onClick={() => setDialog(LICENCE_DIALOG.decision)} />
              <Button label={contract ? 'Edit contract' : 'Add contract'} variant="primary" size="sm" onClick={() => setDialog(LICENCE_DIALOG.contract)} />
            </HStack>
          )
        }>
        <VStack gap={3}>
          {contract?.isOverdue && (
            <Banner
              status="error"
              title={`The cancellation deadline passed on ${formatDate(contract.cancellationDeadline!)} with no decision`}
              description="Record whether you renew, cancel or renegotiate. Until you do, it stays on the Overview and in Notices."
              collapsible={false}
            />
          )}
          {contract ? (
            <KeyValueRows
              rows={[
                {label: 'Renewal date', value: contract.renewalDate ? formatDate(contract.renewalDate) : NOT_SET},
                {label: 'Renews by itself', value: contract.isAutoRenew ? 'Yes (auto-renew)' : 'No'},
                {label: 'Notice period', value: contract.noticePeriodDays === null ? NOT_SET : `${contract.noticePeriodDays} days`},
                {label: 'Time zone', value: contract.timeZone},
                {
                  label: 'Cancellation deadline',
                  value: contract.cancellationDeadline ? `${formatDate(contract.cancellationDeadline)}, end of day ${contract.timeZone} · ${deadlineBasis(contract)}` : 'Not known: add a notice period or set the deadline',
                },
                {label: 'Decision', value: contract.decision ? decisionLine(contract.decision) : contract.cancellationDeadline ? 'None recorded yet' : NOT_SET},
              ]}
            />
          ) : (
            <EmptyState title="No contract recorded" description="Add the renewal date and notice period to work out the cancellation deadline." isCompact />
          )}
        </VStack>
      </PanelCard>

      {app.contractHistory.length > 0 && (
        <PanelCard title="Contract history" subtitle="Every saved version, newest first" isFlush>
          <Table
            aria-label="Contract history"
            data={app.contractHistory}
            idKey="id"
            columns={[
              {key: 'createdAt', header: 'Saved', width: column(1.2), renderCell: (row: ContractVersion) => formatDateTime(row.createdAt)},
              {key: 'createdBy', header: 'By', width: column(1.2), renderCell: (row: ContractVersion) => row.createdBy},
              {key: 'renewalDate', header: 'Renewal', width: column(1), renderCell: (row: ContractVersion) => (row.renewalDate ? formatDate(row.renewalDate) : NOT_SET)},
              {key: 'notice', header: 'Notice period', width: column(1), renderCell: (row: ContractVersion) => (row.noticePeriodDays === null ? NOT_SET : `${row.noticePeriodDays} days`)},
              {key: 'timeZone', header: 'Time zone', width: column(1), renderCell: (row: ContractVersion) => row.timeZone},
              {
                key: 'deadline',
                header: 'Deadline',
                width: column(1.2),
                renderCell: (row: ContractVersion) => (row.cancellationDeadline ? `${formatDate(row.cancellationDeadline)}${row.deadlineOverride ? ' (set by hand)' : ''}` : NOT_SET),
              },
            ]}
          />
        </PanelCard>
      )}

      {app.contractDecisions.length > 0 && (
        <PanelCard title="Decisions" subtitle="What was decided at each cancellation deadline, newest first" isFlush>
          <Table
            aria-label="Contract decisions"
            data={app.contractDecisions}
            idKey="id"
            columns={[
              {key: 'decidedAt', header: 'Decided', width: column(1.2), renderCell: (row: ContractDecisionView) => formatDateTime(row.decidedAt)},
              {key: 'decidedBy', header: 'By', width: column(1.2), renderCell: (row: ContractDecisionView) => row.decidedBy},
              {key: 'deadline', header: 'Deadline', width: column(1), renderCell: (row: ContractDecisionView) => formatDate(row.deadline)},
              {key: 'decision', header: 'Decision', width: column(0.9), renderCell: (row: ContractDecisionView) => CONTRACT_DECISION_LABEL[row.decision]},
              {key: 'note', header: 'Note', width: column(2), renderCell: (row: ContractDecisionView) => row.note},
            ]}
          />
        </PanelCard>
      )}

      <PanelCard title="Licence and pricing" subtitle="Supplier, billing and vendor pricing changes">
        <VStack gap={3}>
          <KeyValueRows
            rows={[
              {label: 'Supplier', value: orDash(app.vendor)},
              {label: 'Billing cycle', value: orDash(app.billingCycle)},
              {label: 'Cost', value: formatCost(app.costCents, null)},
              {label: 'Licence status', value: <ManualDimensionPill dimension={app.health.dimensions.licence} />},
              {label: 'Pricing status', value: <ManualDimensionPill dimension={app.health.dimensions.pricing} />},
            ]}
          />
          <Text type="supporting" color="secondary" display="block">
            {`${MANUAL_COVERAGE} Add a licensing or pricing notice from `}
            <Link href={ROUTES.notices}>Notices</Link>
            {'. Change the supplier and cost with Edit application.'}
          </Text>
        </VStack>
      </PanelCard>

      {dialog === LICENCE_DIALOG.contract && <ContractDialog app={app} saveKey={keys.saveContract} onClose={() => setDialog(null)} />}
      {dialog === LICENCE_DIALOG.decision && contract?.cancellationDeadline && (
        <DecisionDialog app={app} deadline={contract.cancellationDeadline} decisionKey={keys.recordDecision} onClose={() => setDialog(null)} />
      )}
    </VStack>
  );
}

function decisionLine(decision: ContractDecisionView): string {
  return `${CONTRACT_DECISION_LABEL[decision.decision]} · ${formatDateTime(decision.decidedAt)} by ${decision.decidedBy} · ${decision.note}`;
}

/** The contract form: the worked-out deadline is shown as it is typed, with its time zone, so it is confirmed before saving. */
function ContractDialog({app, saveKey, onClose}: {app: AppDetail; saveKey: string; onClose: () => void}) {
  const current = app.contractHistory[0];
  const [values, setValues] = useState<ContractInput>({
    renewalDate: current?.renewalDate ?? app.renewalDate,
    isAutoRenew: current?.isAutoRenew ?? false,
    noticePeriodDays: current?.noticePeriodDays ?? null,
    timeZone: current?.timeZone ?? DEFAULT_CONTRACT_TIME_ZONE,
    deadlineOverride: current?.deadlineOverride ?? null,
  });
  const save = useAction();
  const set = <K extends keyof ContractInput>(key: K) => (value: ContractInput[K]) => setValues((before) => ({...before, [key]: value}));
  const deadline = cancellationDeadline(values);
  const preview = deadline
    ? `Cancellation deadline: ${formatDate(deadline)}, end of day ${values.timeZone} (${deadlineBasis({isDeadlineManual: values.deadlineOverride !== null, noticePeriodDays: values.noticePeriodDays})}).`
    : 'No cancellation deadline yet: add a renewal date and notice period, or set the deadline by hand.';
  return (
    <EditDialog
      title={app.contract ? 'Edit contract' : 'Add contract'}
      subtitle={app.name}
      isOpen
      saveLabel="Save contract"
      isSaving={save.isPending}
      error={save.error}
      onClose={onClose}
      onSave={() => save.run(() => saveContractAction(saveKey, app.id, values), onClose)}>
      <DateInput label="Renewal date" value={isoDate(values.renewalDate ?? '')} onChange={(value) => set('renewalDate')(value || null)} hasClear width="100%" />
      <Switch label="Renews by itself (auto-renew)" value={values.isAutoRenew} onChange={set('isAutoRenew')} />
      <NumberInput
        label="Notice period (days)"
        value={values.noticePeriodDays ?? undefined}
        onChange={(days) => set('noticePeriodDays')(Number.isFinite(days) ? days : null)}
        min={0}
        step={1}
        hasClear
      />
      <Selector label="Contract time zone" options={timeZones()} value={values.timeZone} onChange={(zone) => set('timeZone')(zone ?? DEFAULT_CONTRACT_TIME_ZONE)} hasSearch />
      <DateInput
        label="Cancellation deadline set by hand (optional)"
        value={isoDate(values.deadlineOverride ?? '')}
        onChange={(value) => set('deadlineOverride')(value || null)}
        hasClear
        width="100%"
      />
      <Text weight="bold" role="status">
        {preview}
      </Text>
      <Text type="supporting" color="secondary">
        Saving keeps the old version in the history. The deadline passes at the end of its day in the contract time zone.
      </Text>
    </EditDialog>
  );
}

function DecisionDialog({app, deadline, decisionKey, onClose}: {app: AppDetail; deadline: string; decisionKey: string; onClose: () => void}) {
  const [decision, setDecision] = useState<ContractDecision>(CONTRACT_DECISION.renew);
  const [note, setNote] = useState('');
  const save = useAction();
  return (
    <EditDialog
      title="Record decision"
      subtitle={`${app.name} · deadline ${formatDate(deadline)}`}
      isOpen
      saveLabel="Record decision"
      isSaving={save.isPending}
      error={save.error}
      onClose={onClose}
      onSave={() => save.run(() => recordDecisionAction(decisionKey, app.id, {decision, note}), onClose)}>
      <Selector label="Decision" options={DECISION_OPTIONS} value={decision} onChange={(value) => setDecision((value as ContractDecision | null) ?? CONTRACT_DECISION.renew)} />
      <TextArea label="Note" value={note} onChange={setNote} isRequired description="Why, and anything the next person needs: a quote, a ticket, who agreed." />
    </EditDialog>
  );
}
