'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {VStack} from '@astryxdesign/core/VStack';
import {
  CIMA_INCIDENT_CHECK_STATUS,
  CIMA_INCIDENT_CHECKS,
  CIMA_INCIDENT_DIALOG,
  NOTIFICATION_KIND,
  NOTIFICATION_METHOD,
  NOTIFICATION_STATUS,
  cimaNotificationExportRoute,
  type CimaIncidentDialog,
  type IncidentCheck,
  type IncidentCheckStatus,
  type NotificationMethod,
} from '@/lib/constants';
import {isCheckResolved} from '@/lib/cima-incidents';
import type {CimaIncident, CimaNotification, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {
  AFFECTED_KIND_LABEL,
  CHECK_LABEL,
  CHECK_STATUS_LABEL,
  CHECK_STATUS_OPTIONS,
  CONSULT_COPY,
  DEADLINE_ROWS,
  MATERIALITY_LABEL,
  NO_ONE_ALERTED_COPY,
  NOTIFICATION_KIND_LABEL,
  NOTIFICATION_METHOD_OPTIONS,
  NOTIFICATION_STATUS_LABEL,
  OUTER_LIMIT_COPY,
  SEVERITY_LABEL,
  clockSentence,
  clockTag,
  formatInZone,
  sentLine,
  sourceRef,
} from '@/lib/ui/cima-incidents';
import {NOT_SET} from '@/lib/ui/copy';
import {KeyValueRows, PanelCard} from '../../../../../_components/Cards';
import {EditDialog} from '../../../../../_components/EditDialog';
import {FormError} from '../../../../../_components/FormError';
import {useAction} from '../../../../../_components/use-action';
import {
  addChronologyAction,
  approveNotificationAction,
  closeIncidentAction,
  correctDiscoveryAction,
  draftNotificationAction,
  recordSentAction,
  updateIncidentAction,
} from '../actions';
import {DateTimeFields, IncidentFields, incidentForm, incidentFormToInput, localDateTime} from '../IncidentFields';

type Keys = {details: string; checks: string; chronology: string; correction: string; close: string; draft: string; approve: Record<string, string>; sent: Record<string, string>};
type Props = {entity: LegalEntity; incident: CimaIncident; mayRecord: boolean; mayApprove: boolean; people: PersonRef[]; now: string; keys: Keys};
type Dialog = CimaIncidentDialog | null;
type Checks = Record<IncidentCheck, {status: IncidentCheckStatus; note: string}>;

const checksForm = (incident: CimaIncident): Checks =>
  Object.fromEntries(CIMA_INCIDENT_CHECKS.map((check) => [check, {status: incident.checks[check].status, note: incident.checks[check].note ?? ''}])) as Checks;

/**
 * [100] One incident. The clock comes first with the one next step: draft the notification, approve it, or record that
 * it was sent; App Register never sends it. Then the notifications, the deadlines from the verified sources (a missing
 * one is shown as a gap), what is known, the recovery checks closing needs, the chronology and the corrections.
 */
export function IncidentDetailView({entity, incident, mayRecord, mayApprove, people, now, keys}: Props) {
  const zone = entity.timeZone;
  const isOpen = !incident.closedAt;
  const tag = clockTag(incident);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [details, setDetails] = useState(() => incidentForm(incident));
  const [checks, setChecks] = useState(() => checksForm(incident));
  const [entry, setEntry] = useState({date: '', time: '', description: ''});
  const [correction, setCorrection] = useState({date: '', time: '', reason: ''});
  const [sending, setSending] = useState<CimaNotification | null>(null);
  const [sent, setSent] = useState<{date: string; time: string; method: NotificationMethod}>({date: '', time: '', method: NOTIFICATION_METHOD.email});
  const save = useAction();
  const step = useAction();
  const detailsInput = incidentFormToInput(details, false, incidentForm(incident));
  const initial = incident.notifications.find((row) => row.kind === NOTIFICATION_KIND.initial && row.status !== NOTIFICATION_STATUS.sent);
  const hasSentInitial = incident.notifications.some((row) => row.kind === NOTIFICATION_KIND.initial && row.status === NOTIFICATION_STATUS.sent);
  const unresolved = CIMA_INCIDENT_CHECKS.filter((check) => !isCheckResolved(incident.checks[check].status, incident.checks[check].note));
  const done = () => setDialog(null);
  const open = (next: Dialog) => {
    save.clearError();
    setDialog(next);
  };

  /** The one primary action the clock asks for now. */
  const nextStep = (() => {
    if (hasSentInitial || !isOpen) return null;
    if (!initial && mayRecord) return <Button label="Draft notification" variant="primary" onClick={() => step.run(() => draftNotificationAction(keys.draft, entity.id, incident.id, NOTIFICATION_KIND.initial))} isLoading={step.isPending} />;
    if (initial?.status === NOTIFICATION_STATUS.draft && mayApprove) return <Button label="Approve notification" variant="primary" onClick={() => step.run(() => approveNotificationAction(keys.approve[initial.id], entity.id, incident.id, initial.id))} isLoading={step.isPending} />;
    if (initial?.status === NOTIFICATION_STATUS.approved && mayRecord) return <Button label="Record as sent" variant="primary" onClick={() => setSending(initial)} />;
    return null;
  })();

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <VStack gap={3}>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Badge label={tag.label} variant={tag.tone} />
            <Heading level={2}>{incident.title}</Heading>
          </HStack>
          <Text>{clockSentence(incident.clock, new Date(incident.deadline), new Date(now))}</Text>
          <Text color="secondary">
            Discovered {formatInZone(incident.clockStartAt, zone)} · outer limit {formatInZone(incident.deadline, zone)} ({zone})
          </Text>
          <Text type="supporting" color="secondary">
            {OUTER_LIMIT_COPY}
          </Text>
          {incident.needsUrgentReview && <Text weight="bold">{CONSULT_COPY}</Text>}
          {incident.hasNoOneToAlert && <Text weight="bold">{NO_ONE_ALERTED_COPY}</Text>}
          <FormError error={step.error} />
          {nextStep && <HStack>{nextStep}</HStack>}
        </VStack>
      </Card>

      <PanelCard
        title="Notifications to CIMA"
        subtitle="Drafted from this record. A person approves each one and sends it outside App Register; exporting one sends nothing."
        action={mayRecord && isOpen && hasSentInitial && <Button label="Draft follow-up update" variant="secondary" onClick={() => step.run(() => draftNotificationAction(keys.draft, entity.id, incident.id, NOTIFICATION_KIND.followUp))} />}
        isFlush>
        <Table
          aria-label="Notifications to CIMA"
          data={incident.notifications}
          idKey="id"
          emptyState={<EmptyState title="No notification drafted yet" description="Draft one from this record, then approve it and send it yourself." isCompact />}
          columns={[
            {key: 'kind', header: 'What', renderCell: (row: CimaNotification) => NOTIFICATION_KIND_LABEL[row.kind]},
            {key: 'status', header: 'Status', renderCell: (row: CimaNotification) => NOTIFICATION_STATUS_LABEL[row.status]},
            {key: 'approvedBy', header: 'Approved by', renderCell: (row: CimaNotification) => row.approvedBy ?? NOT_SET},
            {
              key: 'sentAt',
              header: `Sent (${zone})`,
              renderCell: (row: CimaNotification) => (row.sentAt && row.sentMethod ? sentLine(row, zone) : NOT_SET),
            },
            {
              key: 'actions',
              header: '',
              renderCell: (row: CimaNotification) => (
                <HStack gap={2} justify="end" wrap="wrap">
                  <Link href={cimaNotificationExportRoute(entity.id, incident.id, row.id)}>Export text</Link>
                  {isOpen && row.status === NOTIFICATION_STATUS.draft && mayApprove && row.id !== initial?.id && (
                    <Button label="Approve" variant="secondary" size="sm" onClick={() => step.run(() => approveNotificationAction(keys.approve[row.id], entity.id, incident.id, row.id))} />
                  )}
                  {isOpen && row.status === NOTIFICATION_STATUS.approved && mayRecord && row.id !== initial?.id && <Button label="Record as sent" variant="secondary" size="sm" onClick={() => setSending(row)} />}
                </HStack>
              ),
            },
          ]}
        />
      </PanelCard>

      <PanelCard title="Notification deadlines" subtitle="From the verified CIMA sources (retrieved 5 Dec 2026). Where a source sets no deadline, it is shown as a gap." isFlush>
        <Table
          aria-label="Notification deadlines"
          data={DEADLINE_ROWS}
          idKey="key"
          columns={[
            {key: 'what', header: 'What', renderCell: (row: (typeof DEADLINE_ROWS)[number]) => row.what},
            {key: 'deadline', header: 'Deadline', renderCell: (row: (typeof DEADLINE_ROWS)[number]) => row.deadline},
            {key: 'source', header: 'Source', renderCell: (row: (typeof DEADLINE_ROWS)[number]) => sourceRef(row.key)},
          ]}
        />
      </PanelCard>

      <PanelCard title="What is known" subtitle="Each change is recorded in the audit trail." action={mayRecord && isOpen && <Button label="Change details" variant="secondary" onClick={() => open(CIMA_INCIDENT_DIALOG.details)} />}>
        <KeyValueRows
          rows={[
            {label: 'Severity', value: SEVERITY_LABEL[incident.severity]},
            {label: 'Materiality', value: MATERIALITY_LABEL[incident.materiality]},
            {label: 'Owner', value: incident.owner?.name ?? NOT_SET},
            {label: 'Affected', value: incident.affected.length ? incident.affected.map((item) => `${item.name} (${AFFECTED_KIND_LABEL[item.kind]})`).join(', ') : NOT_SET},
            {label: 'Impact', value: incident.impact ?? NOT_SET},
            {label: 'Response', value: incident.response ?? NOT_SET},
            {label: 'Recovery', value: incident.recovery ?? NOT_SET},
            {label: 'Post-incident findings', value: incident.findings ?? NOT_SET},
          ]}
        />
      </PanelCard>

      <PanelCard
        title="Recovery checks"
        subtitle={incident.closedAt ? `Closed ${formatInZone(incident.closedAt, zone)}.` : 'Closing needs each check done, or not applicable with a note saying why.'}
        action={
          isOpen && (
            <HStack gap={2}>
              {mayRecord && <Button label="Change checks" variant="secondary" onClick={() => open(CIMA_INCIDENT_DIALOG.checks)} />}
              {mayApprove && <Button label="Close incident" variant="secondary" onClick={() => open(CIMA_INCIDENT_DIALOG.close)} />}
            </HStack>
          )
        }
        isFlush>
        <Table
          aria-label="Recovery checks"
          data={CIMA_INCIDENT_CHECKS.map((check) => ({id: check, ...incident.checks[check]}))}
          idKey="id"
          columns={[
            {key: 'check', header: 'Check', renderCell: (row: {id: IncidentCheck}) => CHECK_LABEL[row.id]},
            {
              key: 'status',
              header: 'Status',
              renderCell: (row: {id: IncidentCheck; status: IncidentCheckStatus; note: string | null}) =>
                isCheckResolved(row.status, row.note) ? CHECK_STATUS_LABEL[row.status] : <Badge label={CHECK_STATUS_LABEL[CIMA_INCIDENT_CHECK_STATUS.unresolved]} variant="warning" />,
            },
            {key: 'note', header: 'Note', renderCell: (row: {note: string | null}) => row.note ?? NOT_SET},
          ]}
        />
      </PanelCard>

      <PanelCard title="Chronology" subtitle="Appended, never edited." action={mayRecord && isOpen && <Button label="Add to chronology" variant="secondary" onClick={() => open(CIMA_INCIDENT_DIALOG.chronology)} />} isFlush>
        <Table
          aria-label="Chronology"
          data={incident.chronology}
          idKey="id"
          emptyState={<EmptyState title="Nothing in the chronology yet" description="Add what happened when: detection, containment, recovery." isCompact />}
          columns={[
            {key: 'occurredAt', header: `When (${zone})`, renderCell: (row: CimaIncident['chronology'][number]) => formatInZone(row.occurredAt, zone)},
            {key: 'description', header: 'What happened', renderCell: (row: CimaIncident['chronology'][number]) => row.description},
            {key: 'recordedBy', header: 'Recorded by', renderCell: (row: CimaIncident['chronology'][number]) => row.recordedBy},
          ]}
        />
      </PanelCard>

      <PanelCard
        title="Corrections"
        subtitle={`The discovery time first recorded, ${formatInZone(incident.discoveredAt, zone)}, is kept. A correction is appended with who made it and why; the clock runs from the earliest time any of them gives.`}
        action={mayRecord && isOpen && <Button label="Correct discovery time" variant="secondary" onClick={() => open(CIMA_INCIDENT_DIALOG.correction)} />}
        isFlush>
        <Table
          aria-label="Corrections"
          data={incident.corrections}
          idKey="id"
          emptyState={<EmptyState title="No corrections" description="Nothing recorded about this incident has been corrected." isCompact />}
          columns={[
            {key: 'change', header: `Discovery time (${zone})`, renderCell: (row: CimaIncident['corrections'][number]) => `${formatInZone(row.fromValue, zone)} → ${formatInZone(row.toValue, zone)}`},
            {key: 'reason', header: 'Why', renderCell: (row: CimaIncident['corrections'][number]) => row.reason},
            {key: 'recordedBy', header: 'By', renderCell: (row: CimaIncident['corrections'][number]) => row.recordedBy},
          ]}
        />
      </PanelCard>

      <EditDialog
        title="Change details"
        subtitle={incident.title}
        isOpen={dialog === CIMA_INCIDENT_DIALOG.details}
        onClose={done}
        onSave={() => detailsInput && save.run(() => updateIncidentAction(keys.details, entity.id, incident.id, detailsInput), done)}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Save details"
        isSaveDisabled={!detailsInput || Object.keys(detailsInput).length === 0}>
        <IncidentFields values={details} onChange={setDetails} people={people} timeZone={zone} />
      </EditDialog>
      <EditDialog
        title="Recovery checks"
        subtitle={incident.title}
        isOpen={dialog === CIMA_INCIDENT_DIALOG.checks}
        onClose={done}
        onSave={() => save.run(() => updateIncidentAction(keys.checks, entity.id, incident.id, {checks: Object.fromEntries(CIMA_INCIDENT_CHECKS.map((check) => [check, {status: checks[check].status, note: checks[check].note || null}]))}), done)}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Save checks">
        {CIMA_INCIDENT_CHECKS.map((check) => (
          <VStack key={check} gap={2}>
            <Selector label={CHECK_LABEL[check]} options={CHECK_STATUS_OPTIONS} value={checks[check].status} onChange={(status) => setChecks({...checks, [check]: {...checks[check], status: (status as IncidentCheckStatus | null) ?? CIMA_INCIDENT_CHECK_STATUS.unresolved}})} isRequired />
            <TextArea label={`${CHECK_LABEL[check]}: note`} description="Required when not applicable" value={checks[check].note} onChange={(note) => setChecks({...checks, [check]: {...checks[check], note}})} rows={2} isOptional />
          </VStack>
        ))}
      </EditDialog>
      <EditDialog
        title="Add to chronology"
        subtitle={incident.title}
        isOpen={dialog === CIMA_INCIDENT_DIALOG.chronology}
        onClose={done}
        onSave={() => save.run(() => addChronologyAction(keys.chronology, entity.id, incident.id, {occurredAt: localDateTime(entry.date, entry.time), description: entry.description}), done)}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Add"
        isSaveDisabled={!entry.date || !entry.time || !entry.description.trim()}>
        <DateTimeFields label="Happened on" date={entry.date} time={entry.time} timeZone={zone} onChange={(date, time) => setEntry({...entry, date, time})} />
        <TextArea label="What happened" value={entry.description} onChange={(description) => setEntry({...entry, description})} isRequired />
      </EditDialog>
      <EditDialog
        title="Correct discovery time"
        subtitle={incident.title}
        isOpen={dialog === CIMA_INCIDENT_DIALOG.correction}
        onClose={done}
        onSave={() => save.run(() => correctDiscoveryAction(keys.correction, entity.id, incident.id, {discoveredAt: localDateTime(correction.date, correction.time), reason: correction.reason}), done)}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Append correction"
        isSaveDisabled={!correction.date || !correction.time || !correction.reason.trim()}>
        <DateTimeFields label="Actually discovered on" date={correction.date} time={correction.time} timeZone={zone} onChange={(date, time) => setCorrection({...correction, date, time})} />
        <TextArea label="Why" value={correction.reason} onChange={(reason) => setCorrection({...correction, reason})} isRequired />
      </EditDialog>
      <EditDialog
        title="Close incident"
        subtitle={incident.title}
        isOpen={dialog === CIMA_INCIDENT_DIALOG.close}
        onClose={done}
        onSave={() => save.run(() => closeIncidentAction(keys.close, entity.id, incident.id), done)}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Close incident"
        isSaveDisabled={unresolved.length > 0}>
        <Text color="secondary" display="block">
          {unresolved.length > 0 ? `Still unresolved: ${unresolved.map((check) => CHECK_LABEL[check]).join(', ')}.` : 'Every recovery check is resolved. Once closed, nothing on it can be changed: no correction, notification or send can be recorded after.'}
        </Text>
      </EditDialog>
      <EditDialog
        title="Record as sent"
        subtitle={sending ? NOTIFICATION_KIND_LABEL[sending.kind] : ''}
        isOpen={sending !== null}
        onClose={() => setSending(null)}
        onSave={() => sending && save.run(() => recordSentAction(keys.sent[sending.id], entity.id, incident.id, sending.id, {sentAt: localDateTime(sent.date, sent.time), method: sent.method}), () => setSending(null))}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Record as sent"
        isSaveDisabled={!sent.date || !sent.time}>
        <Text color="secondary" display="block">
          Record when and how you sent it. App Register sent nothing.
        </Text>
        <DateTimeFields label="Sent on" date={sent.date} time={sent.time} timeZone={zone} onChange={(date, time) => setSent({...sent, date, time})} />
        <Selector label="How" options={NOTIFICATION_METHOD_OPTIONS} value={sent.method} onChange={(method) => setSent({...sent, method: (method as NotificationMethod | null) ?? NOTIFICATION_METHOD.email})} isRequired />
      </EditDialog>
    </VStack>
  );
}
