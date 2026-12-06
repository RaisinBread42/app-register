'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {DateInput} from '@astryxdesign/core/DateInput';
import {Divider} from '@astryxdesign/core/Divider';
import {Drawer} from '@astryxdesign/core/Drawer';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {EVIDENCE_TAB_PARAM, FINDING_GAP, FINDING_STATUS, RETEST_RESULT, cimaEvidenceItemRoute, type FindingGap, type FindingSeverity, type RetestResult} from '@/lib/constants';
import type {Evidence, Finding, FindingInput, FindingRetest, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {FINDING_CLOSURE_LABEL, FINDING_GAP_LABEL, FINDING_SEVERITY_LABEL, FINDING_SEVERITY_OPTIONS, FINDING_SEVERITY_TONE, RETEST_RESULT_LABEL, RETEST_RESULT_OPTIONS, type FindingKeys} from '@/lib/ui/cima-evidence';
import {NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {isoDate} from '../../../../_components/iso-date';
import {useAction} from '../../../../_components/use-action';
import {closeFindingAction, openFindingAction, recordRetestAction, updateFindingAction} from './actions';
import type {ControlOption} from './EvidenceFields';

type FindingForm = {title: string; severity: FindingSeverity | null; source: string; action: string; ownerUserId: string | null; dueOn: string; controlIds: string[]; closureRationale: string};

const emptyFinding = (): FindingForm => ({title: '', severity: null, source: '', action: '', ownerUserId: null, dueOn: '', controlIds: [], closureRationale: ''});
const textOrNull = (value: string) => (value.trim() === '' ? null : value.trim());
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((value) => b.includes(value));
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function formOf(finding: Finding, controls: ControlOption[]): FindingForm {
  return {
    title: finding.title,
    severity: finding.severity,
    source: finding.source,
    action: finding.action ?? '',
    ownerUserId: finding.owner?.id ?? null,
    dueOn: finding.dueOn ?? '',
    controlIds: controls.filter((control) => finding.controlRefs.includes(control.controlRef)).map((control) => control.id),
    closureRationale: finding.closureRationale ?? '',
  };
}

/** A new finding: every field but the rationale, which is written later, when closing without a passing retest. */
function newFindingInput(values: FindingForm): FindingInput {
  return {
    title: values.title.trim(),
    ...(values.severity ? {severity: values.severity} : {}),
    source: values.source.trim(),
    action: textOrNull(values.action),
    ownerUserId: values.ownerUserId,
    dueOn: values.dueOn || null,
    controlIds: values.controlIds,
  };
}

/** Only what changed, so saving one field records no change to the others. */
function changedFinding(values: FindingForm, before: FindingForm): FindingInput {
  const all = {...newFindingInput(values), closureRationale: textOrNull(values.closureRationale)};
  const was = {...newFindingInput(before), closureRationale: textOrNull(before.closureRationale)};
  return {
    ...(all.title !== was.title ? {title: all.title} : {}),
    ...(all.severity !== was.severity ? {severity: all.severity} : {}),
    ...(all.source !== was.source ? {source: all.source} : {}),
    ...(all.action !== was.action ? {action: all.action} : {}),
    ...(all.ownerUserId !== was.ownerUserId ? {ownerUserId: all.ownerUserId} : {}),
    ...(all.dueOn !== was.dueOn ? {dueOn: all.dueOn} : {}),
    ...(!sameSet(values.controlIds, before.controlIds) ? {controlIds: values.controlIds} : {}),
    ...(all.closureRationale !== was.closureRationale ? {closureRationale: all.closureRationale} : {}),
  };
}

type FieldsProps = {
  values: FindingForm;
  onChange: (values: FindingForm) => void;
  owners: PersonRef[];
  controls: ControlOption[];
  isNew: boolean;
  /** Controls this person cannot take off an open finding: only the approve role can. */
  lockedControlIds?: string[];
};

function FindingFields({values, onChange, owners, controls, isNew, lockedControlIds = []}: FieldsProps) {
  const set =
    <K extends keyof FindingForm>(key: K) =>
    (value: FindingForm[K]) =>
      onChange({...values, [key]: value});
  return (
    <>
      <TextInput label="Finding" description="What is wrong, in a line." value={values.title} onChange={set('title')} isRequired />
      <Selector label="Severity" options={FINDING_SEVERITY_OPTIONS} value={values.severity ?? ''} onChange={(value) => set('severity')((value || null) as FindingSeverity | null)} placeholder="Choose" isRequired />
      <TextInput label="Source" description="Where it came from: an internal audit, a penetration test, a regulator's inspection." value={values.source} onChange={set('source')} isRequired />
      <TextArea label="Action" description="What will be done about it." value={values.action} onChange={set('action')} isOptional />
      <Selector label="Owner" options={owners.map((person) => ({value: person.id, label: person.name}))} value={values.ownerUserId} onChange={set('ownerUserId')} placeholder="Nobody yet" hasClear isOptional />
      <DateInput label="Due on" value={isoDate(values.dueOn)} onChange={(value) => set('dueOn')(value ?? '')} hasClear isOptional />
      <MultiSelector
        label="Controls it is about"
        description={lockedControlIds.length > 0 ? 'Each reads as failed while the finding is open. Only the compliance owner can take one off.' : 'Each reads as failed while the finding is open.'}
        options={controls.map((control) => ({value: control.id, label: control.label, disabled: lockedControlIds.includes(control.id)}))}
        value={values.controlIds}
        onChange={set('controlIds')}
        triggerDisplay="count"
        placeholder="None"
        emptyText="Publish a control pack on the Controls tab first"
        hasSearch
      />
      {!isNew && (
        <TextArea
          label="Closure rationale"
          description="Only to close it without a passing retest: why it can close. Someone other than you approves it by closing the finding."
          value={values.closureRationale}
          onChange={set('closureRationale')}
          isOptional
        />
      )}
    </>
  );
}

function SeverityCell({severity}: {severity: FindingSeverity}) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={FINDING_SEVERITY_TONE[severity]} label={FINDING_SEVERITY_LABEL[severity]} />
      <Text>{FINDING_SEVERITY_LABEL[severity]}</Text>
    </HStack>
  );
}

function Gaps({gaps}: {gaps: FindingGap[]}) {
  if (gaps.length === 0) {
    return <Text>None</Text>;
  }
  return (
    <VStack gap={1}>
      {gaps.map((gap) => (
        <HStack key={gap} gap={2} vAlign="center">
          <StatusDot variant={gap === FINDING_GAP.overdue ? 'error' : 'warning'} label={FINDING_GAP_LABEL[gap]} />
          <Text>{FINDING_GAP_LABEL[gap]}</Text>
        </HStack>
      ))}
    </VStack>
  );
}

type Props = {
  entity: LegalEntity;
  findings: Finding[];
  openFindingId: string | null;
  evidence: Evidence[];
  controls: ControlOption[];
  owners: PersonRef[];
  userId: string | null;
  today: string;
  mayRecord: boolean;
  mayApprove: boolean;
  keys: {open: string; findings: Record<string, FindingKeys>};
};

/** [95] Findings: the open ones first, each with its severity, owner and due date; a finding closes only on a passing retest or an approved rationale. */
export function FindingsPanel({entity, findings, openFindingId, evidence, controls, owners, userId, today, mayRecord, mayApprove, keys}: Props) {
  const [openId, setOpenId] = useState<string | null>(openFindingId);
  const [isOpening, setOpening] = useState(false);
  const [values, setValues] = useState<FindingForm>(emptyFinding);
  const save = useAction();
  const open = findings.filter((finding) => finding.status === FINDING_STATUS.open);
  const overdue = open.filter((finding) => finding.gaps.includes(FINDING_GAP.overdue));
  const shown = [...open, ...findings.filter((finding) => finding.status !== FINDING_STATUS.open)];
  const opened = findings.find((finding) => finding.id === openId);
  const close = () => {
    setOpening(false);
    setValues(emptyFinding());
    save.clearError();
  };

  return (
    <PanelCard
      title={findings.length === 0 ? 'Findings' : `${plural(open.length, 'open finding', 'open findings')}${overdue.length > 0 ? `, ${overdue.length} past due` : ''}`}
      subtitle="What reviews, audits and tests found, with its owner and due date. A finding closes only on a passing retest or a rationale someone else approves."
      action={mayRecord && <Button label="Open a finding" variant="secondary" onClick={() => setOpening(true)} />}
      isFlush>
      <Table
        aria-label="Findings"
        data={shown}
        idKey="id"
        emptyState={<EmptyState title="No findings" description="Record what a review, an audit or a test found, so it has an owner and a due date until a retest shows it is fixed." isCompact />}
        columns={[
          {
            key: 'title',
            header: 'Finding',
            width: proportional(3, {minWidth: 200}),
            renderCell: (finding: Finding) => (
              <VStack gap={0.5}>
                <Link href={cimaEvidenceItemRoute(entity.id, EVIDENCE_TAB_PARAM.finding, finding.id)} onClick={(event) => (event.preventDefault(), setOpenId(finding.id))}>
                  {finding.title}
                </Link>
                <Text type="supporting" color="secondary">
                  {finding.source}
                </Text>
              </VStack>
            ),
          },
          {key: 'severity', header: 'Severity', renderCell: (finding: Finding) => <SeverityCell severity={finding.severity} />},
          {key: 'owner', header: 'Owner', renderCell: (finding: Finding) => finding.owner?.name ?? FINDING_GAP_LABEL[FINDING_GAP.owner]},
          {key: 'dueOn', header: 'Due', renderCell: (finding: Finding) => (finding.dueOn ? formatDate(finding.dueOn) : FINDING_GAP_LABEL[FINDING_GAP.dueDate])},
          {
            key: 'status',
            header: 'State',
            width: proportional(1.5, {minWidth: 160}),
            renderCell: (finding: Finding) => (finding.status === FINDING_STATUS.open ? <Gaps gaps={finding.gaps} /> : <Text color="secondary">{`Closed ${formatDate(finding.closedAt ?? '')}`}</Text>),
          },
        ]}
      />
      {mayRecord && (
        <EditDialog
          title="Open a finding"
          subtitle={entity.legalName}
          isOpen={isOpening}
          onClose={close}
          onSave={() => save.run(() => openFindingAction(keys.open, entity.id, newFindingInput(values)), close)}
          isSaving={save.isPending}
          error={save.error}
          saveLabel="Open finding"
          isSaveDisabled={values.title.trim() === '' || values.source.trim() === '' || !values.severity}>
          <FindingFields values={values} onChange={setValues} owners={owners} controls={controls} isNew />
        </EditDialog>
      )}
      {opened && (
        <FindingDrawer key={opened.id} entity={entity} finding={opened} evidence={evidence} controls={controls} owners={owners} userId={userId} today={today} mayRecord={mayRecord} mayApprove={mayApprove} keys={keys.findings[opened.id]} onClose={() => setOpenId(null)} />
      )}
    </PanelCard>
  );
}

const FINDING_DIALOG = {edit: 'edit', retest: 'retest', close: 'close'} as const;
type FindingDialog = (typeof FINDING_DIALOG)[keyof typeof FINDING_DIALOG];

type DrawerProps = Omit<Props, 'findings' | 'keys' | 'openFindingId'> & {finding: Finding; keys: FindingKeys; onClose: () => void};

/** What a finding's closing rests on, for the person closing it: never their own retest or their own rationale. */
function closureBasisFor(finding: Finding, userId: string | null): string | null {
  const [latest] = finding.retests;
  if (latest?.result === RETEST_RESULT.pass && latest.recordedByUserId !== userId) {
    return `Its latest retest passed on ${formatDate(latest.testedOn)} (recorded by ${latest.recordedByName}).`;
  }
  if (finding.closureRationale && finding.rationaleByUserId !== userId) {
    return `Its rationale, written by ${finding.rationaleByName ?? NOT_SET}: ${finding.closureRationale}`;
  }
  return null;
}

function FindingDrawer({entity, finding, evidence, controls, owners, userId, today, mayRecord, mayApprove, keys, onClose}: DrawerProps) {
  const [dialog, setDialog] = useState<FindingDialog | null>(null);
  const before = formOf(finding, controls);
  const [values, setValues] = useState<FindingForm>(before);
  const [result, setResult] = useState<RetestResult | null>(null);
  const [testedOn, setTestedOn] = useState(today);
  const [note, setNote] = useState('');
  const step = useAction();
  const isOpen = finding.status === FINDING_STATUS.open;
  const basis = closureBasisFor(finding, userId);
  const mayCloseThis = isOpen && mayApprove && basis !== null;
  const changes = changedFinding(values, before);
  const controlLabel = new Map(controls.map((control) => [control.controlRef, control.label]));
  const evidenceTitle = new Map(evidence.map((row) => [row.id, row.title]));
  const show = (next: FindingDialog) => {
    step.clearError();
    setDialog(next);
  };
  const close = () => setDialog(null);

  return (
    <Drawer isOpen onOpenChange={(next) => !next && onClose()} label={finding.title} width={600} padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>{finding.title}</Heading>
          <HStack gap={3} wrap="wrap" vAlign="center">
            <SeverityCell severity={finding.severity} />
            <Text color="secondary">{isOpen ? 'Open' : `Closed ${formatDate(finding.closedAt ?? '')}`}</Text>
          </HStack>
        </VStack>
        {dialog === null && <FormError error={step.error} />}
        {isOpen && (mayRecord || mayCloseThis) && (
          <HStack gap={2} wrap="wrap">
            {mayCloseThis && <Button label="Close finding" variant="primary" onClick={() => show(FINDING_DIALOG.close)} />}
            {mayRecord && <Button label="Record a retest" variant={mayCloseThis ? 'secondary' : 'primary'} onClick={() => (setResult(null), setTestedOn(today), setNote(''), show(FINDING_DIALOG.retest))} />}
            {mayRecord && <Button label="Change details" variant="secondary" onClick={() => (setValues(before), show(FINDING_DIALOG.edit))} />}
          </HStack>
        )}
        {isOpen && (
          <>
            <Heading level={3}>Gaps</Heading>
            <Gaps gaps={finding.gaps} />
          </>
        )}
        <Divider />
        <MetadataList>
          <MetadataListItem label="Source">{finding.source}</MetadataListItem>
          <MetadataListItem label="Action">{finding.action ?? FINDING_GAP_LABEL[FINDING_GAP.action]}</MetadataListItem>
          <MetadataListItem label="Owner">{finding.owner?.name ?? FINDING_GAP_LABEL[FINDING_GAP.owner]}</MetadataListItem>
          <MetadataListItem label="Due on">{finding.dueOn ? formatDate(finding.dueOn) : FINDING_GAP_LABEL[FINDING_GAP.dueDate]}</MetadataListItem>
          <MetadataListItem label="Controls">{finding.controlRefs.length > 0 ? finding.controlRefs.map((ref) => controlLabel.get(ref) ?? ref).join('; ') : 'Not linked to a control'}</MetadataListItem>
          {finding.closureRationale && <MetadataListItem label="Closure rationale">{`${finding.closureRationale} (${finding.rationaleByName ?? NOT_SET})`}</MetadataListItem>}
          {finding.closureBasis && <MetadataListItem label="Closed on">{`${FINDING_CLOSURE_LABEL[finding.closureBasis]}. Closed by ${finding.closedByName ?? NOT_SET}.`}</MetadataListItem>}
        </MetadataList>
        <Divider />
        <Heading level={3}>Retests</Heading>
        <Table
          aria-label={`Retests of ${finding.title}`}
          data={finding.retests}
          idKey="id"
          emptyState={<EmptyState title="No retest yet" description="Record a retest once the action is done." isCompact />}
          columns={[
            {key: 'testedOn', header: 'Tested on', renderCell: (retest: FindingRetest) => formatDate(retest.testedOn)},
            {key: 'result', header: 'Result', renderCell: (retest: FindingRetest) => RETEST_RESULT_LABEL[retest.result]},
            {key: 'note', header: 'Note', width: proportional(2, {minWidth: 160}), renderCell: (retest: FindingRetest) => [retest.note, retest.evidenceId && evidenceTitle.get(retest.evidenceId)].filter(Boolean).join(' · ') || NOT_SET},
            {key: 'recordedBy', header: 'Recorded by', renderCell: (retest: FindingRetest) => retest.recordedByName},
          ]}
        />
      </VStack>
      <EditDialog title="Change details" subtitle={finding.title} isOpen={dialog === FINDING_DIALOG.edit} onClose={close} onSave={() => step.run(() => updateFindingAction(keys.edit, entity.id, finding.id, changes), close)} isSaving={step.isPending} error={step.error} isSaveDisabled={values.title.trim() === '' || values.source.trim() === '' || Object.keys(changes).length === 0}>
        <FindingFields values={values} onChange={setValues} owners={owners} controls={controls} isNew={false} lockedControlIds={mayApprove ? [] : before.controlIds} />
      </EditDialog>
      <EditDialog
        title="Record a retest"
        subtitle={finding.title}
        isOpen={dialog === FINDING_DIALOG.retest}
        onClose={close}
        onSave={() => result && step.run(() => recordRetestAction(keys.retest, entity.id, finding.id, {result, testedOn, note: textOrNull(note)}), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Record retest"
        isSaveDisabled={!result || testedOn === ''}>
        <Selector label="Result" options={RETEST_RESULT_OPTIONS} value={result ?? ''} onChange={(value) => setResult((value || null) as RetestResult | null)} placeholder="Choose" isRequired />
        <DateInput label="Tested on" description={entity.timeZone} value={isoDate(testedOn)} onChange={(value) => setTestedOn(value ?? '')} isRequired />
        <TextArea label="Note" description="What was tested and how." value={note} onChange={setNote} isOptional />
      </EditDialog>
      <EditDialog title="Close finding" subtitle={finding.title} isOpen={dialog === FINDING_DIALOG.close} onClose={close} onSave={() => step.run(() => closeFindingAction(keys.close, entity.id, finding.id), close)} isSaving={step.isPending} error={step.error} saveLabel="Close finding">
        <Text display="block">{`It closes on this: ${basis ?? NOT_SET} Your name and today's date are kept with it. Once closed, it cannot be changed.`}</Text>
      </EditDialog>
    </Drawer>
  );
}
