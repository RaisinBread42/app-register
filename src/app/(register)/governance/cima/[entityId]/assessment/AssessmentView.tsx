'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {
  ASSESSMENT_CYCLE_STATE,
  ASSESSMENT_DOCUMENT_PURPOSES,
  ASSESSMENT_GAP,
  ASSESSMENT_STATUS,
  ATTESTATION_RESULT,
  ATTESTATION_RESULTS,
  BOARD_ACTION_GAP,
  BOARD_ACTION_STATUS,
  CIMA_TAB,
  UPCOMING_DAYS,
  type AssessmentDocumentPurpose,
  type AttestationResult,
} from '@/lib/constants';
import type {AssessedControl, Assessment, AssessmentInput, AssessmentRegister, AssessmentScheduleInput, BoardAction, BoardDecision, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {CONTROL_STATUS_LABEL, CONTROL_STATUS_TONE} from '@/lib/ui/cima';
import {
  ASSESSMENT_GAP_LABEL,
  ASSESSMENT_STATUS_LABEL,
  ASSESSMENT_STATUS_TONE,
  ATTESTATION_RESULT_LABEL,
  ATTESTATION_RESULT_TONE,
  BOARD_ACTION_GAP_LABEL,
  BOARD_ACTION_STATUS_LABEL,
  DOCUMENT_PURPOSE_LABEL,
  cycleLine,
  type AssessmentKeys,
  type BoardActionKeys,
} from '@/lib/ui/cima-assessments';
import {addDaysIso} from '@/lib/notice-alerts';
import {formatDate} from '@/lib/ui/register-view';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {isoDate} from '../../../../_components/iso-date';
import {useAction} from '../../../../_components/use-action';
import {CimaEmptyTab} from '../CimaEmptyTab';
import {
  addBoardActionAction,
  approveAssessmentAction,
  attestControlAction,
  completeBoardActionAction,
  recordDecisionAction,
  returnAssessmentAction,
  setScheduleAction,
  startAssessmentAction,
  submitAssessmentAction,
  updateAssessmentAction,
  verifyBoardActionAction,
} from './actions';

type Tone = 'success' | 'warning' | 'error' | 'accent' | 'neutral';
type Keys = {
  schedule: string;
  start: string;
  decision: string;
  assessment: AssessmentKeys;
  attest: Record<string, string>;
  addAction: Record<string, string>;
  actions: Record<string, BoardActionKeys>;
};
type Props = {
  entity: LegalEntity;
  register: AssessmentRegister;
  evidence: {id: string; title: string}[];
  people: PersonRef[];
  userId: string | null;
  mayRecord: boolean;
  mayApprove: boolean;
  mayManage: boolean;
  keys: Keys;
};

const textOrNull = (value: string) => (value.trim() === '' ? null : value.trim());
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Dot({tone, label}: {tone: Tone; label: string}) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={tone} label={label} />
      <Text>{label}</Text>
    </HStack>
  );
}

function GapList({labels, tone = 'warning'}: {labels: string[]; tone?: Tone}) {
  if (labels.length === 0) {
    return <Text>None</Text>;
  }
  return (
    <VStack gap={1}>
      {labels.map((label) => (
        <Dot key={label} tone={tone} label={label} />
      ))}
    </VStack>
  );
}

/** Whether this person may approve: nobody who worked on it; where independence is required, nobody named in its personnel either. */
const mayApproveThis = (assessment: Assessment, userId: string | null) => userId !== null && !assessment.ineligibleApproverUserIds.includes(userId);
const APPROVAL_LINE = {independent: 'Independent: nobody who worked on it or is named in it approves it', standard: 'Anyone who did not work on it'};

/**
 * [101] The Assessment & board tab (spec F06, T06): where the entity stands against its schedule first, then the assessment
 * in progress with each control and its attestation, past assessments, and the board's decisions and follow-up actions.
 * One primary step per state: set the schedule, start the assessment, submit it, or approve it.
 */
export function AssessmentView({entity, register, evidence, people, userId, mayRecord, mayApprove, mayManage, keys}: Props) {
  const current = register.assessments.find((assessment) => assessment.status !== ASSESSMENT_STATUS.approved) ?? null;
  const past = register.assessments.filter((assessment) => assessment.status === ASSESSMENT_STATUS.approved);
  const isEmpty = register.schedule === null && register.assessments.length === 0 && register.decisions.length === 0;
  return (
    <VStack gap={6}>
      <SchedulePanel entity={entity} register={register} canStart={current === null} mayRecord={mayRecord} mayManage={mayManage} keys={keys} />
      {isEmpty && <CimaEmptyTab tab={CIMA_TAB.assessment} />}
      {current && <CurrentAssessment entity={entity} assessment={current} evidence={evidence} people={people} userId={userId} mayRecord={mayRecord} mayApprove={mayApprove} keys={keys} />}
      {past.length > 0 && <PastAssessments assessments={past} />}
      <BoardPanel entity={entity} register={register} people={people} userId={userId} mayRecord={mayRecord} mayApprove={mayApprove} keys={keys} />
      <Text type="supporting" color="secondary">
        An approved assessment records what the entity attested and who signed it off. It does not claim that the entity meets CIMA&apos;s requirements.
      </Text>
    </VStack>
  );
}

function SchedulePanel({entity, register, canStart, mayRecord, mayManage, keys}: {entity: LegalEntity; register: AssessmentRegister; canStart: boolean; mayRecord: boolean; mayManage: boolean; keys: Keys}) {
  const schedule = register.schedule;
  const [isEditing, setEditing] = useState(false);
  const before = {firstDueOn: schedule?.firstDueOn ?? '', requiresIndependence: schedule?.requiresIndependence ?? true, hasMonthlyBoardPack: schedule?.hasMonthlyBoardPack ?? true};
  const [values, setValues] = useState(before);
  const save = useAction();
  const start = useAction();
  const changes: AssessmentScheduleInput = {
    ...(values.firstDueOn !== before.firstDueOn ? {firstDueOn: values.firstDueOn} : {}),
    ...(values.requiresIndependence !== before.requiresIndependence || !schedule ? {requiresIndependence: values.requiresIndependence} : {}),
    ...(values.hasMonthlyBoardPack !== before.hasMonthlyBoardPack || !schedule ? {hasMonthlyBoardPack: values.hasMonthlyBoardPack} : {}),
  };
  const isOverdue = register.cycle.state === ASSESSMENT_CYCLE_STATE.overdue;
  const isDue = isOverdue || register.cycle.state === ASSESSMENT_CYCLE_STATE.dueSoon;
  const mayStart = mayRecord && canStart && schedule !== null && register.cycle.dueOn !== null;
  return (
    <PanelCard
      title="Annual cybersecurity assessment"
      subtitle={cycleLine(register)}
      action={
        mayManage && (
          <Button label={schedule ? 'Change schedule' : 'Set schedule'} variant={schedule ? 'secondary' : 'primary'} onClick={() => (setValues(before), save.clearError(), setEditing(true))} />
        )
      }>
      <VStack gap={3} paddingInline={5} paddingBlockEnd={5}>
        <FormError error={start.error} />
        {schedule ? (
          <MetadataList>
            <MetadataListItem label="Next due">
              {register.cycle.dueOn ? <Dot tone={isOverdue ? 'error' : register.cycle.state === ASSESSMENT_CYCLE_STATE.dueSoon ? 'warning' : 'neutral'} label={formatDate(register.cycle.dueOn)} /> : 'Not set'}
            </MetadataListItem>
            <MetadataListItem label="Approval">{schedule.requiresIndependence ? APPROVAL_LINE.independent : APPROVAL_LINE.standard}</MetadataListItem>
            <MetadataListItem label="Monthly board pack">
              {register.monthlyBoardPackDueOn ? `On (a product default, not a CIMA filing): next due ${formatDate(register.monthlyBoardPackDueOn)}` : 'Off'}
            </MetadataListItem>
            <MetadataListItem label="Schedule approved by">{`${schedule.approvedByName}, ${formatDate(schedule.approvedAt)}`}</MetadataListItem>
          </MetadataList>
        ) : (
          <Text color="secondary">{mayManage ? 'Set when the first annual assessment is due; each later one is due on its anniversary.' : 'The compliance owner sets when the first annual assessment is due.'}</Text>
        )}
        {mayStart && !isDue && <Text color="secondary">{`It can be started from ${formatDate(addDaysIso(register.cycle.dueOn ?? '', -UPCOMING_DAYS))}, ${UPCOMING_DAYS} days before it is due.`}</Text>}
        {mayStart && isDue && (
          <HStack>
            <Button label={`Start the assessment due ${formatDate(register.cycle.dueOn ?? '')}`} variant="primary" isLoading={start.isPending} onClick={() => start.run(() => startAssessmentAction(keys.start, entity.id))} />
          </HStack>
        )}
      </VStack>
      <EditDialog
        title={schedule ? 'Change schedule' : 'Set schedule'}
        subtitle={entity.legalName}
        isOpen={isEditing}
        onClose={() => setEditing(false)}
        onSave={() => save.run(() => setScheduleAction(keys.schedule, entity.id, changes), () => setEditing(false))}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Approve schedule"
        isSaveDisabled={values.firstDueOn === '' || Object.keys(changes).length === 0}>
        <Text display="block">Saving approves the schedule in your name. A change applies from the next cycle: an assessment already started, due soon or overdue keeps its due date.</Text>
        <DateInput label="First assessment due" description="Each later assessment is due on its anniversary." value={isoDate(values.firstDueOn)} onChange={(value) => setValues({...values, firstDueOn: value ?? ''})} isRequired />
        <CheckboxInput
          label="Independent approval"
          description="Nobody who worked on an assessment, or is named among its responsible personnel, approves it. Switching it off applies from the next assessment."
          value={values.requiresIndependence}
          onChange={(value) => setValues({...values, requiresIndependence: value})}
        />
        <CheckboxInput
          label="Monthly board pack"
          description="A product default, not a CIMA filing obligation. Switching it off leaves the annual assessment as it is."
          value={values.hasMonthlyBoardPack}
          onChange={(value) => setValues({...values, hasMonthlyBoardPack: value})}
        />
      </EditDialog>
    </PanelCard>
  );
}

const DIALOG = {details: 'details', attest: 'attest', return: 'return', approve: 'approve'} as const;
type Dialog = (typeof DIALOG)[keyof typeof DIALOG];

type DetailsForm = {riskAppetite: string; documents: Record<AssessmentDocumentPurpose, string[]>; personnel: {userId: string | null; responsibility: string}[]};

function detailsOf(assessment: Assessment): DetailsForm {
  return {
    riskAppetite: assessment.riskAppetite ?? '',
    documents: Object.fromEntries(ASSESSMENT_DOCUMENT_PURPOSES.map((purpose) => [purpose, assessment.documents.filter((row) => row.purpose === purpose).map((row) => row.evidenceId)])) as DetailsForm['documents'],
    personnel: assessment.personnel.filter((row) => row.user).map((row) => ({userId: row.user?.id ?? null, responsibility: row.responsibility})),
  };
}

/** Only what changed, so saving one part records no change to the others. */
function changedDetails(values: DetailsForm, before: DetailsForm): AssessmentInput {
  const documents = (form: DetailsForm) => ASSESSMENT_DOCUMENT_PURPOSES.flatMap((purpose) => form.documents[purpose].map((evidenceId) => ({evidenceId, purpose})));
  const personnel = (form: DetailsForm) => form.personnel.filter((row) => row.userId && row.responsibility.trim() !== '').map((row) => ({userId: row.userId ?? '', responsibility: row.responsibility.trim()}));
  return {
    ...(textOrNull(values.riskAppetite) !== textOrNull(before.riskAppetite) ? {riskAppetite: textOrNull(values.riskAppetite)} : {}),
    ...(JSON.stringify(documents(values)) !== JSON.stringify(documents(before)) ? {documents: documents(values)} : {}),
    ...(JSON.stringify(personnel(values)) !== JSON.stringify(personnel(before)) ? {personnel: personnel(values)} : {}),
  };
}

type CurrentProps = {entity: LegalEntity; assessment: Assessment; evidence: {id: string; title: string}[]; people: PersonRef[]; userId: string | null; mayRecord: boolean; mayApprove: boolean; keys: Keys};

function CurrentAssessment({entity, assessment, evidence, people, userId, mayRecord, mayApprove, keys}: CurrentProps) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [control, setControl] = useState<AssessedControl | null>(null);
  const [result, setResult] = useState<AttestationResult | null>(null);
  const [note, setNote] = useState('');
  const before = detailsOf(assessment);
  const [values, setValues] = useState<DetailsForm>(before);
  const step = useAction();
  const isDraft = assessment.status === ASSESSMENT_STATUS.draft;
  const isComplete = !assessment.gaps.includes(ASSESSMENT_GAP.pendingApplicability) && !assessment.gaps.includes(ASSESSMENT_GAP.unattested);
  const mayApproveIt = mayApprove && assessment.status === ASSESSMENT_STATUS.submitted && mayApproveThis(assessment, userId);
  const changes = changedDetails(values, before);
  const attested = assessment.controls.filter((row) => row.attestation).length;
  const applicable = assessment.controls.filter((row) => row.isApplicable).length;
  const show = (next: Dialog) => {
    step.clearError();
    setDialog(next);
  };
  const close = () => setDialog(null);
  const openAttest = (row: AssessedControl) => {
    setControl(row);
    setResult(row.attestation?.result ?? null);
    setNote(row.attestation?.note ?? '');
    show(DIALOG.attest);
  };
  // Satisfied needs current evidence a person reviewed and no open finding; the server refuses it otherwise.
  const resultOptions = ATTESTATION_RESULTS.filter((value) => value !== ATTESTATION_RESULT.satisfied || (control?.isReviewed && control.openFindings === 0)).map((value) => ({value, label: ATTESTATION_RESULT_LABEL[value]}));
  const personOptions = people.map((person) => ({value: person.id, label: person.name}));

  return (
    <PanelCard
      title={`Assessment due ${formatDate(assessment.dueOn)}`}
      subtitle={`${ASSESSMENT_STATUS_LABEL[assessment.status]} · pack version ${assessment.packVersion} · started by ${assessment.startedByName} · ${plural(attested, 'control', 'controls')} of ${applicable} applicable attested`}
      action={
        <HStack gap={2} wrap="wrap">
          {mayRecord && isDraft && isComplete && <Button label="Submit for approval" variant="primary" isLoading={step.isPending && dialog === null} onClick={() => step.run(() => submitAssessmentAction(keys.assessment.submit, entity.id, assessment.id))} />}
          {mayApproveIt && <Button label="Approve" variant="primary" onClick={() => show(DIALOG.approve)} />}
          {mayApprove && assessment.status === ASSESSMENT_STATUS.submitted && <Button label="Return to draft" variant="secondary" onClick={() => (setNote(''), show(DIALOG.return))} />}
          {mayRecord && isDraft && <Button label="Change details" variant="secondary" onClick={() => (setValues(before), show(DIALOG.details))} />}
        </HStack>
      }
      isFlush>
      <VStack gap={3} paddingInline={5} paddingBlockEnd={3}>
        {dialog === null && <FormError error={step.error} />}
        {assessment.returnNote && isDraft && <Dot tone="warning" label={`Returned: ${assessment.returnNote}`} />}
        {mayApprove && assessment.status === ASSESSMENT_STATUS.submitted && !mayApproveIt && <Text color="secondary">You took part in this assessment, so someone else approves it.</Text>}
        <MetadataList>
          <MetadataListItem label="Gaps">
            <GapList labels={assessment.gaps.map((gap) => ASSESSMENT_GAP_LABEL[gap])} />
          </MetadataListItem>
          <MetadataListItem label="Risk appetite">{assessment.riskAppetite ?? ASSESSMENT_GAP_LABEL[ASSESSMENT_GAP.riskAppetite]}</MetadataListItem>
          {ASSESSMENT_DOCUMENT_PURPOSES.map((purpose) => {
            const titles = assessment.documents.filter((row) => row.purpose === purpose).map((row) => row.title);
            return (
              <MetadataListItem key={purpose} label={DOCUMENT_PURPOSE_LABEL[purpose]}>
                {titles.length > 0 ? titles.join('; ') : 'None linked'}
              </MetadataListItem>
            );
          })}
          <MetadataListItem label="Responsible personnel">
            {assessment.personnel.length > 0 ? assessment.personnel.map((row) => `${row.user?.name ?? 'No accountable owner'} (${row.responsibility})`).join('; ') : ASSESSMENT_GAP_LABEL[ASSESSMENT_GAP.personnel]}
          </MetadataListItem>
          <MetadataListItem label="Approval">{assessment.requiresIndependence ? APPROVAL_LINE.independent : APPROVAL_LINE.standard}</MetadataListItem>
        </MetadataList>
      </VStack>
      <Table
        aria-label={`Controls of the assessment due ${formatDate(assessment.dueOn)}`}
        data={assessment.controls}
        idKey="id"
        emptyState={<EmptyState title="No controls" description="The pack version this assessment covers has no applicable control." isCompact />}
        columns={[
          {
            key: 'control',
            header: 'Control',
            width: proportional(3, {minWidth: 200}),
            renderCell: (row: AssessedControl) => (
              <VStack gap={0.5}>
                <Text weight="semibold">{row.clauseHeading}</Text>
                <Text type="supporting" color="secondary">
                  {`${row.controlRef} · ${row.sourceId} ${row.clauseRef}`}
                </Text>
              </VStack>
            ),
          },
          {key: 'status', header: 'Status', renderCell: (row: AssessedControl) => <Dot tone={CONTROL_STATUS_TONE[row.status]} label={CONTROL_STATUS_LABEL[row.status]} />},
          {
            key: 'attestation',
            header: 'Attestation',
            width: proportional(2, {minWidth: 160}),
            renderCell: (row: AssessedControl) =>
              row.attestation ? (
                <VStack gap={0.5}>
                  {row.attestation.needsReattest ? (
                    <Dot tone="warning" label="Changed in the new pack version: attest it again" />
                  ) : (
                    <Dot tone={ATTESTATION_RESULT_TONE[row.attestation.result]} label={ATTESTATION_RESULT_LABEL[row.attestation.result]} />
                  )}
                  <Text type="supporting" color="secondary">
                    {`${row.attestation.attestedByName}${row.attestation.note ? ` · ${row.attestation.note}` : ''}`}
                  </Text>
                </VStack>
              ) : (
                <Dot tone="warning" label={row.isApplicable ? 'Not attested' : 'Decide whether it applies first'} />
              ),
          },
          ...(mayRecord && isDraft
            ? [
                {
                  key: 'step',
                  header: 'Step',
                  renderCell: (row: AssessedControl) =>
                    row.isApplicable ? <Button label={row.attestation ? 'Change' : 'Attest'} aria-label={`${row.attestation ? 'Change' : 'Attest'} ${row.controlRef}`} variant="secondary" size="sm" onClick={() => openAttest(row)} /> : null,
                },
              ]
            : []),
        ]}
      />
      <EditDialog
        title="Attest control"
        subtitle={control ? `${control.controlRef} · ${control.clauseHeading}` : undefined}
        isOpen={dialog === DIALOG.attest}
        onClose={close}
        onSave={() => control && result && step.run(() => attestControlAction(keys.attest[control.id] ?? crypto.randomUUID(), entity.id, assessment.id, {controlId: control.id, result, note: textOrNull(note)}), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Attest"
        isSaveDisabled={!result || (result !== ATTESTATION_RESULT.satisfied && note.trim() === '')}>
        <Text display="block">
          {control?.isReviewed && control.openFindings === 0
            ? 'Its current evidence has been reviewed by a person.'
            : 'Satisfied needs current evidence a person has reviewed, and no open finding: an uploaded file alone does not satisfy a control.'}
        </Text>
        <Selector label="Result" options={resultOptions} value={result ?? ''} onChange={(value) => setResult((value || null) as AttestationResult | null)} placeholder="Choose" isRequired />
        <TextArea label="Note" description="Required unless satisfied: what is missing or not working." value={note} onChange={setNote} isOptional={result === ATTESTATION_RESULT.satisfied} />
      </EditDialog>
      <EditDialog
        title="Change details"
        subtitle={`Assessment due ${formatDate(assessment.dueOn)}`}
        isOpen={dialog === DIALOG.details}
        onClose={close}
        onSave={() => step.run(() => updateAssessmentAction(keys.assessment.edit, entity.id, assessment.id, changes), close)}
        isSaving={step.isPending}
        error={step.error}
        isSaveDisabled={Object.keys(changes).length === 0}>
        <TextArea label="Risk appetite" description="How much cyber risk the governing body accepts, in its words." value={values.riskAppetite} onChange={(value) => setValues({...values, riskAppetite: value})} isOptional />
        {ASSESSMENT_DOCUMENT_PURPOSES.map((purpose) => (
          <MultiSelector
            key={purpose}
            label={DOCUMENT_PURPOSE_LABEL[purpose]}
            description="Evidence recorded on the Evidence & Findings tab."
            options={evidence.map((row) => ({value: row.id, label: row.title}))}
            value={values.documents[purpose]}
            onChange={(next) => setValues({...values, documents: {...values.documents, [purpose]: next}})}
            triggerDisplay="count"
            placeholder="None"
            emptyText="Add evidence on the Evidence & Findings tab first"
            hasSearch
          />
        ))}
        {values.personnel.map((row, index) => (
          <HStack key={index} gap={2} vAlign="end" wrap="wrap">
            <Selector
              label={`Person ${index + 1}`}
              options={personOptions}
              value={row.userId ?? ''}
              onChange={(value) => setValues({...values, personnel: values.personnel.map((entry, at) => (at === index ? {...entry, userId: value || null} : entry))})}
              placeholder="Choose"
            />
            <TextInput
              label={`Responsibility of person ${index + 1}`}
              value={row.responsibility}
              onChange={(value) => setValues({...values, personnel: values.personnel.map((entry, at) => (at === index ? {...entry, responsibility: value} : entry))})}
            />
            <Button label="Remove" aria-label={`Remove person ${index + 1}`} variant="ghost" size="sm" onClick={() => setValues({...values, personnel: values.personnel.filter((_, at) => at !== index)})} />
          </HStack>
        ))}
        {assessment.requiresIndependence && (
          <Text type="supporting" color="secondary">
            Independence is required: anyone named here when it is submitted cannot approve this assessment.
          </Text>
        )}
        <HStack>
          <Button label="Add a responsible person" variant="secondary" size="sm" onClick={() => setValues({...values, personnel: [...values.personnel, {userId: null, responsibility: ''}]})} />
        </HStack>
      </EditDialog>
      <EditDialog
        title="Return to draft"
        subtitle={`Assessment due ${formatDate(assessment.dueOn)}`}
        isOpen={dialog === DIALOG.return}
        onClose={close}
        onSave={() => step.run(() => returnAssessmentAction(keys.assessment.return, entity.id, assessment.id, note.trim()), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Return to draft"
        isSaveDisabled={note.trim() === ''}>
        <TextArea label="Note" description="What needs to change before it can be approved." value={note} onChange={setNote} isRequired />
      </EditDialog>
      <EditDialog
        title="Approve assessment"
        subtitle={`Assessment due ${formatDate(assessment.dueOn)}`}
        isOpen={dialog === DIALOG.approve}
        onClose={close}
        onSave={() => step.run(() => approveAssessmentAction(keys.assessment.approve, entity.id, assessment.id), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Approve">
        <Text display="block">Your name and today&apos;s date are kept with it. Once approved, it cannot be changed, and the next assessment is due on its anniversary.</Text>
      </EditDialog>
    </PanelCard>
  );
}

function PastAssessments({assessments}: {assessments: Assessment[]}) {
  const count = (assessment: Assessment, result: AttestationResult) => assessment.attestations.filter((row) => row.result === result).length;
  return (
    <PanelCard title="Approved assessments" subtitle="Each one as it was signed off, with its attestations kept." isFlush>
      <Table
        aria-label="Approved assessments"
        data={assessments}
        idKey="id"
        columns={[
          {key: 'dueOn', header: 'Due', renderCell: (row: Assessment) => formatDate(row.dueOn)},
          {key: 'status', header: 'State', renderCell: (row: Assessment) => <Dot tone={ASSESSMENT_STATUS_TONE[row.status]} label={ASSESSMENT_STATUS_LABEL[row.status]} />},
          {key: 'approvedBy', header: 'Approved by', renderCell: (row: Assessment) => `${row.approvedByName ?? ''}, ${formatDate(row.approvedAt ?? '')}`},
          {
            key: 'results',
            header: 'Attested',
            width: proportional(2, {minWidth: 200}),
            renderCell: (row: Assessment) => ATTESTATION_RESULTS.map((result) => `${count(row, result)} ${ATTESTATION_RESULT_LABEL[result].toLowerCase()}`).join(' · '),
          },
        ]}
      />
    </PanelCard>
  );
}

const ACTION_DIALOG = {decision: 'decision', add: 'add', complete: 'complete'} as const;
type ActionDialog = (typeof ACTION_DIALOG)[keyof typeof ACTION_DIALOG];
type BoardRow = BoardAction & {decisionTitle: string};

function BoardPanel({entity, register, people, userId, mayRecord, mayApprove, keys}: {entity: LegalEntity; register: AssessmentRegister; people: PersonRef[]; userId: string | null; mayRecord: boolean; mayApprove: boolean; keys: Keys}) {
  const [dialog, setDialog] = useState<ActionDialog | null>(null);
  const [decision, setDecision] = useState<BoardDecision | null>(null);
  const [action, setAction] = useState<BoardRow | null>(null);
  const [form, setForm] = useState({decidedOn: register.today, title: '', details: '', assessmentId: null as string | null, ownerUserId: null as string | null, dueOn: '', note: ''});
  const step = useAction();
  const rows: BoardRow[] = register.decisions.flatMap((row) => row.actions.map((entry) => ({...entry, decisionTitle: row.title})));
  const open = rows.filter((row) => row.isOpen);
  const overdue = open.filter((row) => row.gaps.includes(BOARD_ACTION_GAP.overdue));
  const show = (next: ActionDialog) => {
    step.clearError();
    setDialog(next);
  };
  const close = () => setDialog(null);
  const reset = () => setForm({decidedOn: register.today, title: '', details: '', assessmentId: null, ownerUserId: null, dueOn: '', note: ''});
  const assessmentLabel = (id: string | null) => register.assessments.find((row) => row.id === id);
  return (
    <PanelCard
      title={rows.length === 0 ? 'Board decisions and actions' : `${plural(open.length, 'open board action', 'open board actions')}${overdue.length > 0 ? `, ${overdue.length} past due` : ''}`}
      subtitle="What the governing body decided and the actions that follow. An action stays open until someone other than whoever completed it verifies it."
      action={mayRecord && <Button label="Record a decision" variant="secondary" onClick={() => (reset(), show(ACTION_DIALOG.decision))} />}
      isFlush>
      <VStack gap={3}>
        {dialog === null && (
          <VStack paddingInline={5}>
            <FormError error={step.error} />
          </VStack>
        )}
        <Table
          aria-label="Board actions"
          data={[...overdue, ...open.filter((row) => !overdue.includes(row)), ...rows.filter((row) => !row.isOpen)]}
          idKey="id"
          emptyState={<EmptyState title="No board actions" description="Record a decision of the governing body, then the actions that follow it, each with an owner and a due date." isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Action',
              width: proportional(3, {minWidth: 200}),
              renderCell: (row: BoardRow) => (
                <VStack gap={0.5}>
                  <Text weight="semibold">{row.title}</Text>
                  <Text type="supporting" color="secondary">
                    {`From “${row.decisionTitle}”`}
                  </Text>
                </VStack>
              ),
            },
            {key: 'owner', header: 'Owner', renderCell: (row: BoardRow) => row.owner?.name ?? BOARD_ACTION_GAP_LABEL[BOARD_ACTION_GAP.owner]},
            {key: 'dueOn', header: 'Due', renderCell: (row: BoardRow) => (row.dueOn ? formatDate(row.dueOn) : BOARD_ACTION_GAP_LABEL[BOARD_ACTION_GAP.dueDate])},
            {
              key: 'state',
              header: 'State',
              width: proportional(1.5, {minWidth: 160}),
              renderCell: (row: BoardRow) =>
                row.isOpen ? (
                  <VStack gap={1}>
                    <Text>{BOARD_ACTION_STATUS_LABEL[row.status]}</Text>
                    {row.gaps.map((gap) => (
                      <Dot key={gap} tone={gap === BOARD_ACTION_GAP.overdue ? 'error' : 'warning'} label={BOARD_ACTION_GAP_LABEL[gap]} />
                    ))}
                  </VStack>
                ) : (
                  <Text color="secondary">{`Verified by ${row.verifiedByName ?? ''}, ${formatDate(row.verifiedAt ?? '')}`}</Text>
                ),
            },
            {
              key: 'step',
              header: 'Step',
              renderCell: (row: BoardRow) => {
                if (row.status === BOARD_ACTION_STATUS.open && mayRecord) {
                  return <Button label="Complete" aria-label={`Complete ${row.title}`} variant="secondary" size="sm" onClick={() => (setAction(row), setForm({...form, note: ''}), show(ACTION_DIALOG.complete))} />;
                }
                if (row.status === BOARD_ACTION_STATUS.completed && mayApprove && row.completedByUserId !== userId && row.owner?.id !== userId) {
                  return <Button label="Verify" aria-label={`Verify ${row.title}`} variant="secondary" size="sm" isLoading={step.isPending} onClick={() => step.run(() => verifyBoardActionAction(keys.actions[row.id]?.verify ?? crypto.randomUUID(), entity.id, row.id))} />;
                }
                return null;
              },
            },
          ]}
        />
        <Table
          aria-label="Board decisions"
          data={register.decisions}
          idKey="id"
          emptyState={<EmptyState title="No board decisions" description="Decisions are kept as minutes are: with the day they were taken, and never changed." isCompact />}
          columns={[
            {key: 'decidedOn', header: 'Decided on', renderCell: (row: BoardDecision) => formatDate(row.decidedOn)},
            {
              key: 'title',
              header: 'Decision',
              width: proportional(3, {minWidth: 200}),
              renderCell: (row: BoardDecision) => (
                <VStack gap={0.5}>
                  <Text weight="semibold">{row.title}</Text>
                  {row.details && (
                    <Text type="supporting" color="secondary">
                      {row.details}
                    </Text>
                  )}
                </VStack>
              ),
            },
            {key: 'assessment', header: 'About', renderCell: (row: BoardDecision) => (assessmentLabel(row.assessmentId) ? `Assessment due ${formatDate(assessmentLabel(row.assessmentId)?.dueOn ?? '')}` : 'General')},
            {key: 'recordedBy', header: 'Recorded by', renderCell: (row: BoardDecision) => row.recordedByName},
            ...(mayRecord
              ? [
                  {
                    key: 'step',
                    header: 'Step',
                    renderCell: (row: BoardDecision) => <Button label="Add action" aria-label={`Add action to ${row.title}`} variant="secondary" size="sm" onClick={() => (setDecision(row), reset(), show(ACTION_DIALOG.add))} />,
                  },
                ]
              : []),
          ]}
        />
      </VStack>
      <EditDialog
        title="Record a decision"
        subtitle={entity.legalName}
        isOpen={dialog === ACTION_DIALOG.decision}
        onClose={close}
        onSave={() => step.run(() => recordDecisionAction(keys.decision, entity.id, {decidedOn: form.decidedOn, title: form.title.trim(), details: textOrNull(form.details), assessmentId: form.assessmentId}), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Record decision"
        isSaveDisabled={form.title.trim() === '' || form.decidedOn === ''}>
        <DateInput label="Decided on" description={entity.timeZone} value={isoDate(form.decidedOn)} onChange={(value) => setForm({...form, decidedOn: value ?? ''})} isRequired />
        <TextInput label="Decision" description="What was decided, in a line." value={form.title} onChange={(value) => setForm({...form, title: value})} isRequired />
        <TextArea label="Details" value={form.details} onChange={(value) => setForm({...form, details: value})} isOptional />
        <Selector
          label="About the assessment"
          options={register.assessments.map((row) => ({value: row.id, label: `Assessment due ${formatDate(row.dueOn)}`}))}
          value={form.assessmentId}
          onChange={(value) => setForm({...form, assessmentId: value || null})}
          placeholder="None"
          hasClear
          isOptional
        />
      </EditDialog>
      <EditDialog
        title="Add an action"
        subtitle={decision?.title}
        isOpen={dialog === ACTION_DIALOG.add}
        onClose={close}
        onSave={() => decision && step.run(() => addBoardActionAction(keys.addAction[decision.id] ?? crypto.randomUUID(), entity.id, decision.id, {title: form.title.trim(), ownerUserId: form.ownerUserId, dueOn: form.dueOn || null}), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Add action"
        isSaveDisabled={form.title.trim() === ''}>
        <TextInput label="Action" description="What will be done, in a line." value={form.title} onChange={(value) => setForm({...form, title: value})} isRequired />
        <Selector label="Owner" options={people.map((person) => ({value: person.id, label: person.name}))} value={form.ownerUserId} onChange={(value) => setForm({...form, ownerUserId: value || null})} placeholder="Nobody yet" hasClear isOptional />
        <DateInput label="Due on" value={isoDate(form.dueOn)} onChange={(value) => setForm({...form, dueOn: value ?? ''})} hasClear isOptional />
      </EditDialog>
      <EditDialog
        title="Complete action"
        subtitle={action?.title}
        isOpen={dialog === ACTION_DIALOG.complete}
        onClose={close}
        onSave={() => action && step.run(() => completeBoardActionAction(keys.actions[action.id]?.complete ?? crypto.randomUUID(), entity.id, action.id, textOrNull(form.note)), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Mark completed">
        <Text display="block">It stays open until someone else verifies it.</Text>
        <TextArea label="Note" description="What was done." value={form.note} onChange={(value) => setForm({...form, note: value})} isOptional />
      </EditDialog>
    </PanelCard>
  );
}
