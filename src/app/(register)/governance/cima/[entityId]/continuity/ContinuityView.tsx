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
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, CONTINUITY_GAP, EXIT_TASK_KIND, EXIT_TASK_STATUS, type ContinuityGap, type DisposalMethod, type ExerciseResult, type ExitTaskKind} from '@/lib/constants';
import type {ContinuityPlan, ContinuityPlanInput, ContinuityRegister, EvidenceRef, ExitTask, LegalEntity, PlanProvider, RecoveryExercise} from '@/lib/ui/api-client';
import {CIMA_TAB_EMPTY} from '@/lib/ui/cima';
import {
  CONTINUITY_GAP_LABEL,
  DISPOSAL_METHOD_LABEL,
  DISPOSAL_METHOD_OPTIONS,
  EXERCISE_RESULT_LABEL,
  EXERCISE_RESULT_TONE,
  EXIT_TASK_KIND_LABEL,
  EXIT_TASK_KIND_OPTIONS,
  NEVER_TESTED,
  RECOVERED,
  RECOVERED_OPTIONS,
  continuityGapTone,
  continuityHeadline,
  hoursLabel,
  minutesLabel,
  objectiveHint,
  objectivePreview,
  type ContinuityKeys,
  type PlanKeys,
} from '@/lib/ui/cima-continuity';
import {exerciseOutcome} from '@/lib/recovery-outcome';
import {formatDate} from '@/lib/ui/register-view';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {isoDate} from '../../../../_components/iso-date';
import {useAction} from '../../../../_components/use-action';
import {addExitTaskAction, addPlanAction, completeExitTaskAction, recordResultAction, scheduleExerciseAction, updatePlanAction, updatePlanProviderAction} from './actions';

type Option = {value: string; label: string};
export type ContinuityChoices = {assets: Option[]; providers: Option[]; arrangements: Option[]; evidence: Option[]; owners: Option[]};

type PlanForm = {title: string; scope: string; ownerUserId: string | null; planEvidenceId: string | null; backups: string; backupEvidenceId: string | null; assetIds: string[]; providerIds: string[]};

const textOrNull = (value: string) => (value.trim() === '' ? null : value.trim());
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((value) => b.includes(value));
const evidenceName = (ref: EvidenceRef | null, gap: string) => (ref ? `${ref.title}${ref.isArchived ? ' (archived)' : ''}` : gap);
const emptyPlan = (): PlanForm => ({title: '', scope: '', ownerUserId: null, planEvidenceId: null, backups: '', backupEvidenceId: null, assetIds: [], providerIds: []});

function formOf(plan: ContinuityPlan): PlanForm {
  return {
    title: plan.title,
    scope: plan.scope ?? '',
    ownerUserId: plan.owner?.id ?? null,
    planEvidenceId: plan.planEvidence?.id ?? null,
    backups: plan.backups ?? '',
    backupEvidenceId: plan.backupEvidence?.id ?? null,
    assetIds: plan.assets.map((asset) => asset.assetId),
    providerIds: plan.providers.map((provider) => provider.providerId),
  };
}

function planInput(values: PlanForm): ContinuityPlanInput {
  return {
    title: values.title.trim(),
    scope: textOrNull(values.scope),
    ownerUserId: values.ownerUserId,
    planEvidenceId: values.planEvidenceId,
    backups: textOrNull(values.backups),
    backupEvidenceId: values.backupEvidenceId,
    assetIds: values.assetIds,
    providerIds: values.providerIds,
  };
}

/** Only what changed, so an owner who has left or evidence since archived never blocks saving another field. */
function changedPlan(values: PlanForm, before: PlanForm): ContinuityPlanInput {
  const now = planInput(values);
  const was = planInput(before);
  const scalars = (['title', 'scope', 'ownerUserId', 'planEvidenceId', 'backups', 'backupEvidenceId'] as const).filter((key) => now[key] !== was[key]);
  return {
    ...Object.fromEntries(scalars.map((key) => [key, now[key]])),
    ...(!sameSet(values.assetIds, before.assetIds) ? {assetIds: values.assetIds} : {}),
    ...(!sameSet(values.providerIds, before.providerIds) ? {providerIds: values.providerIds} : {}),
  };
}

function PlanFields({values, onChange, choices}: {values: PlanForm; onChange: (values: PlanForm) => void; choices: ContinuityChoices}) {
  const set =
    <K extends keyof PlanForm>(key: K) =>
    (value: PlanForm[K]) =>
      onChange({...values, [key]: value});
  return (
    <>
      <TextInput label="Plan" description="Its name, such as the business continuity plan for client services." value={values.title} onChange={set('title')} isRequired />
      <TextArea label="Scope" description="What it covers and when it is invoked." value={values.scope} onChange={set('scope')} isOptional />
      <Selector label="Owner" options={choices.owners} value={values.ownerUserId} onChange={set('ownerUserId')} placeholder="Nobody yet" hasClear isOptional />
      <Selector label="Plan document" description="From the evidence vault." options={choices.evidence} value={values.planEvidenceId} onChange={set('planEvidenceId')} placeholder="None yet" hasClear hasSearch isOptional />
      <TextArea label="Backups" description="What is backed up, how often, where to and for how long." value={values.backups} onChange={set('backups')} isOptional />
      <Selector label="Backup evidence" description="A backup report or log from the evidence vault." options={choices.evidence} value={values.backupEvidenceId} onChange={set('backupEvidenceId')} placeholder="None yet" hasClear hasSearch isOptional />
      <MultiSelector label="Critical apps" description="Assets of this entity; their RTO and RPO are set on the Assets tab." options={choices.assets} value={values.assetIds} onChange={set('assetIds')} triggerDisplay="count" placeholder="None" emptyText="Link apps on the Assets tab first" hasSearch />
      <MultiSelector label="Providers" description="Taking one off drops what the plan recorded about it." options={choices.providers} value={values.providerIds} onChange={set('providerIds')} triggerDisplay="count" placeholder="None" emptyText="Add providers on the Providers tab first" hasSearch />
    </>
  );
}

function StateLine({tone, label}: {tone: 'success' | 'warning' | 'error' | 'neutral'; label: string}) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={tone} label={label} />
      <Text>{label}</Text>
    </HStack>
  );
}

function Gaps({gaps}: {gaps: ContinuityGap[]}) {
  if (gaps.length === 0) {
    return <Text>None recorded</Text>;
  }
  return (
    <VStack gap={1}>
      {gaps.map((gap) => (
        <StateLine key={gap} tone={continuityGapTone(gap)} label={CONTINUITY_GAP_LABEL[gap]} />
      ))}
    </VStack>
  );
}

function ResultLine({result}: {result: ExerciseResult | null}) {
  return result ? <StateLine tone={EXERCISE_RESULT_TONE[result]} label={EXERCISE_RESULT_LABEL[result]} /> : <StateLine tone="warning" label={NEVER_TESTED} />;
}

function exerciseState(exercise: RecoveryExercise) {
  if (exercise.result) {
    return <ResultLine result={exercise.result} />;
  }
  return exercise.isOverdue ? <StateLine tone="error" label="Overdue: no result yet" /> : <StateLine tone="neutral" label="Scheduled" />;
}

function taskState(task: ExitTask) {
  if (task.status === EXIT_TASK_STATUS.done) {
    return <StateLine tone={task.gaps.length > 0 ? 'warning' : 'success'} label={`Done ${formatDate(task.doneOn ?? '')}`} />;
  }
  return task.isOverdue ? <StateLine tone="error" label="Overdue" /> : <StateLine tone="warning" label="Open" />;
}

type Props = {entity: LegalEntity; register: ContinuityRegister; mayRecord: boolean; today: string; choices: ContinuityChoices; keys: ContinuityKeys};

/** [104] Continuity: what no plan covers and which plans have gaps come first; a missing test or exit plan is a gap, never a pass. */
export function ContinuityView({entity, register, mayRecord, today, choices, keys}: Props) {
  const [isAdding, setAdding] = useState(false);
  const [values, setValues] = useState<PlanForm>(emptyPlan);
  const [openPlanId, setOpenPlanId] = useState<string | null>(null);
  const [task, setTask] = useState<{arrangementId: string | null; kind: ExitTaskKind; title: string; dueOn: string} | null>(null);
  const [doneTask, setDoneTask] = useState<ExitTask | null>(null);
  const save = useAction();
  const {plans, exitTasks, uncoveredApps, uncoveredProviders} = register;
  const uncovered = [
    ...uncoveredApps.map((app) => ({id: app.id, name: app.name, kind: app.isUnknown ? 'App of unknown criticality' : 'Critical app'})),
    ...uncoveredProviders.map((provider) => ({id: provider.id, name: provider.name, kind: provider.isUnknown ? 'Provider of unknown materiality' : 'Material provider'})),
  ];
  const openPlan = plans.find((plan) => plan.id === openPlanId);
  const isEmpty = plans.length === 0 && exitTasks.length === 0 && uncovered.length === 0;
  const closeAdd = () => {
    setAdding(false);
    setValues(emptyPlan());
    save.clearError();
  };
  const closeTask = () => {
    setTask(null);
    save.clearError();
  };

  return (
    <VStack gap={6}>
      <PanelCard
        title={isEmpty ? 'Continuity plans' : continuityHeadline(register)}
        subtitle="Each plan links critical apps and providers, with their recovery objectives, backups, recovery tests and exit plans. Anything missing or untested is a gap."
        action={mayRecord && <Button label="Add a plan" variant="primary" onClick={() => setAdding(true)} />}
        isFlush>
        {uncovered.length > 0 && (
          <Table
            aria-label="Not covered by any plan"
            data={uncovered}
            idKey="id"
            columns={[
              {key: 'name', header: 'Not covered by any plan', width: proportional(2, {minWidth: 200}), renderCell: (row: {name: string}) => <StateLine tone="warning" label={row.name} />},
              {key: 'kind', header: 'What it is', renderCell: (row: {kind: string}) => row.kind},
            ]}
          />
        )}
        <Table
          aria-label="Continuity plans"
          data={plans}
          idKey="id"
          emptyState={<EmptyState title={CIMA_TAB_EMPTY[CIMA_TAB.continuity].title} description={CIMA_TAB_EMPTY[CIMA_TAB.continuity].description} isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Plan',
              width: proportional(2, {minWidth: 180}),
              renderCell: (plan: ContinuityPlan) => (
                <Link href="#" onClick={(event) => (event.preventDefault(), setOpenPlanId(plan.id))}>
                  {plan.title}
                </Link>
              ),
            },
            {key: 'owner', header: 'Owner', renderCell: (plan: ContinuityPlan) => plan.owner?.name ?? CONTINUITY_GAP_LABEL[CONTINUITY_GAP.owner]},
            {key: 'assets', header: 'Critical apps', width: proportional(2, {minWidth: 160}), renderCell: (plan: ContinuityPlan) => plan.assets.map((asset) => asset.name).join(', ') || CONTINUITY_GAP_LABEL[CONTINUITY_GAP.noApps]},
            {key: 'gaps', header: 'Gaps', width: proportional(2, {minWidth: 200}), renderCell: (plan: ContinuityPlan) => <Gaps gaps={plan.gaps} />},
          ]}
        />
      </PanelCard>
      <PanelCard
        title="Exit tasks"
        subtitle="What leaving each outsourcing arrangement takes: its exit steps, and returning or destroying the entity's data, with evidence. Terminating an arrangement adds them."
        action={mayRecord && choices.arrangements.length > 0 && <Button label="Add an exit task" variant="secondary" onClick={() => setTask({arrangementId: null, kind: EXIT_TASK_KIND.exitStep, title: '', dueOn: ''})} />}
        isFlush>
        <Table
          aria-label="Exit tasks"
          data={exitTasks}
          idKey="id"
          emptyState={<EmptyState title="No exit tasks" description="Exit steps and the return or destruction of data, for each arrangement the entity leaves." isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Task',
              width: proportional(2, {minWidth: 200}),
              renderCell: (row: ExitTask) => (
                <VStack gap={0.5}>
                  <Text>{row.title}</Text>
                  <Text type="supporting" color="secondary">
                    {EXIT_TASK_KIND_LABEL[row.kind]}
                  </Text>
                </VStack>
              ),
            },
            {key: 'provider', header: 'Arrangement', width: proportional(2, {minWidth: 180}), renderCell: (row: ExitTask) => `${row.provider.name} · ${row.service}`},
            {key: 'dueOn', header: 'Due', renderCell: (row: ExitTask) => (row.dueOn ? formatDate(row.dueOn) : 'No date')},
            {
              key: 'status',
              header: 'State',
              renderCell: (row: ExitTask) => (
                <VStack gap={0.5}>
                  {taskState(row)}
                  {row.status === EXIT_TASK_STATUS.done && (
                    <Text type="supporting" color="secondary">
                      {[row.disposalMethod && DISPOSAL_METHOD_LABEL[row.disposalMethod as DisposalMethod], evidenceName(row.evidence, 'No evidence')].filter(Boolean).join(' · ')}
                    </Text>
                  )}
                  {row.gaps.map((gap) => (
                    <StateLine key={gap} tone={continuityGapTone(gap)} label={CONTINUITY_GAP_LABEL[gap]} />
                  ))}
                </VStack>
              ),
            },
            {
              key: 'action',
              header: '',
              renderCell: (row: ExitTask) => mayRecord && row.status === EXIT_TASK_STATUS.open && <Button label="Mark done" variant="secondary" size="sm" onClick={() => (save.clearError(), setDoneTask(row))} />,
            },
          ]}
        />
      </PanelCard>
      {mayRecord && (
        <>
          <EditDialog
            title="Add a plan"
            subtitle={entity.legalName}
            isOpen={isAdding}
            onClose={closeAdd}
            onSave={() => save.run(() => addPlanAction(keys.add, entity.id, planInput(values)), closeAdd)}
            isSaving={save.isPending}
            error={save.error}
            saveLabel="Add plan"
            isSaveDisabled={values.title.trim() === ''}>
            <PlanFields values={values} onChange={setValues} choices={choices} />
          </EditDialog>
          <EditDialog
            title="Add an exit task"
            subtitle={entity.legalName}
            isOpen={task !== null}
            onClose={closeTask}
            onSave={() => task?.arrangementId && save.run(() => addExitTaskAction(keys.addTask, entity.id, task.arrangementId!, {kind: task.kind, title: textOrNull(task.title), dueOn: task.dueOn || null}), closeTask)}
            isSaving={save.isPending}
            error={save.error}
            saveLabel="Add task"
            isSaveDisabled={!task?.arrangementId || (task.kind === EXIT_TASK_KIND.exitStep && task.title.trim() === '')}>
            {task && (
              <>
                <Selector label="Arrangement" options={choices.arrangements} value={task.arrangementId ?? ''} onChange={(value) => setTask({...task, arrangementId: value || null})} placeholder="Choose" hasSearch isRequired />
                <Selector label="Kind" options={EXIT_TASK_KIND_OPTIONS} value={task.kind} onChange={(value) => setTask({...task, kind: (value || EXIT_TASK_KIND.exitStep) as ExitTaskKind})} isRequired />
                <TextInput label="Task" description="Left blank, returning or destroying the data is named for you." value={task.title} onChange={(title) => setTask({...task, title})} isOptional={task.kind === EXIT_TASK_KIND.dataDisposal} isRequired={task.kind === EXIT_TASK_KIND.exitStep} />
                <DateInput label="Due on" description={entity.timeZone} value={isoDate(task.dueOn)} onChange={(value) => setTask({...task, dueOn: value ?? ''})} hasClear isOptional />
              </>
            )}
          </EditDialog>
          {doneTask && <CompleteTaskDialog key={doneTask.id} entity={entity} task={doneTask} today={today} evidence={choices.evidence} idempotencyKey={keys.tasks[doneTask.id]} onClose={() => setDoneTask(null)} />}
        </>
      )}
      {openPlan && <PlanDrawer key={openPlan.id} entity={entity} plan={openPlan} today={today} mayRecord={mayRecord} choices={choices} keys={keys.plans[openPlan.id]} exerciseKeys={keys.exercises} onClose={() => setOpenPlanId(null)} />}
    </VStack>
  );
}

function CompleteTaskDialog({entity, task, today, evidence, idempotencyKey, onClose}: {entity: LegalEntity; task: ExitTask; today: string; evidence: Option[]; idempotencyKey: string; onClose: () => void}) {
  const [doneOn, setDoneOn] = useState(today);
  const [method, setMethod] = useState<DisposalMethod | null>(null);
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const step = useAction();
  const isDisposal = task.kind === EXIT_TASK_KIND.dataDisposal;
  return (
    <EditDialog
      title="Mark done"
      subtitle={task.title}
      isOpen
      onClose={onClose}
      onSave={() => step.run(() => completeExitTaskAction(idempotencyKey, entity.id, task.id, {doneOn, disposalMethod: method, evidenceId}), onClose)}
      isSaving={step.isPending}
      error={step.error}
      saveLabel="Mark done"
      isSaveDisabled={doneOn === '' || (isDisposal && (!method || !evidenceId))}>
      <DateInput label="Done on" description={entity.timeZone} value={isoDate(doneOn)} onChange={(value) => setDoneOn(value ?? '')} isRequired />
      {isDisposal && <Selector label="What happened to the data" options={DISPOSAL_METHOD_OPTIONS} value={method ?? ''} onChange={(value) => setMethod((value || null) as DisposalMethod | null)} placeholder="Choose" isRequired />}
      <Selector
        label="Evidence"
        description={isDisposal ? 'The provider’s certificate or confirmation, from the evidence vault.' : 'From the evidence vault. The exit counts as evidenced once every exit step is done and one has evidence.'}
        options={evidence}
        value={evidenceId}
        onChange={setEvidenceId}
        placeholder="None"
        hasClear
        hasSearch
        isRequired={isDisposal}
        isOptional={!isDisposal}
      />
      <Text display="block">Your name and the date are kept with it. Once done, it cannot be changed.</Text>
    </EditDialog>
  );
}

const PLAN_DIALOG = {edit: 'edit', schedule: 'schedule'} as const;
type PlanDialog = (typeof PLAN_DIALOG)[keyof typeof PLAN_DIALOG];

type DrawerProps = {entity: LegalEntity; plan: ContinuityPlan; today: string; mayRecord: boolean; choices: ContinuityChoices; keys: PlanKeys; exerciseKeys: Record<string, string>; onClose: () => void};

function PlanDrawer({entity, plan, today, mayRecord, choices, keys, exerciseKeys, onClose}: DrawerProps) {
  const [dialog, setDialog] = useState<PlanDialog | null>(null);
  const before = formOf(plan);
  const [values, setValues] = useState<PlanForm>(before);
  const [exercise, setExercise] = useState({title: '', assetId: null as string | null, scheduledOn: today});
  const [provider, setProvider] = useState<PlanProvider | null>(null);
  const [recording, setRecording] = useState<RecoveryExercise | null>(null);
  const step = useAction();
  const changes = changedPlan(values, before);
  const show = (next: PlanDialog) => {
    step.clearError();
    setDialog(next);
  };
  const close = () => setDialog(null);

  return (
    <Drawer isOpen onOpenChange={(next) => !next && onClose()} label={plan.title} width={720} padding={5}>
      <VStack gap={4}>
        <Heading level={2}>{plan.title}</Heading>
        {dialog === null && <FormError error={step.error} />}
        {mayRecord && (
          <HStack gap={2} wrap="wrap">
            <Button label="Schedule an exercise" variant="primary" isDisabled={plan.assets.length === 0} onClick={() => (setExercise({title: '', assetId: null, scheduledOn: today}), show(PLAN_DIALOG.schedule))} />
            <Button label="Change plan" variant="secondary" onClick={() => (setValues(before), show(PLAN_DIALOG.edit))} />
          </HStack>
        )}
        <Heading level={3}>Gaps</Heading>
        <Gaps gaps={plan.gaps} />
        <Divider />
        <MetadataList>
          <MetadataListItem label="Owner">{plan.owner?.name ?? CONTINUITY_GAP_LABEL[CONTINUITY_GAP.owner]}</MetadataListItem>
          <MetadataListItem label="Scope">{plan.scope ?? 'Not described'}</MetadataListItem>
          <MetadataListItem label="Plan document">{evidenceName(plan.planEvidence, CONTINUITY_GAP_LABEL[CONTINUITY_GAP.planDocument])}</MetadataListItem>
          <MetadataListItem label="Backups">{plan.backups ?? CONTINUITY_GAP_LABEL[CONTINUITY_GAP.backups]}</MetadataListItem>
          <MetadataListItem label="Backup evidence">{evidenceName(plan.backupEvidence, CONTINUITY_GAP_LABEL[CONTINUITY_GAP.backupEvidence])}</MetadataListItem>
        </MetadataList>
        <Heading level={3}>Critical apps</Heading>
        <Table
          aria-label={`Critical apps of ${plan.title}`}
          data={plan.assets}
          idKey="assetId"
          emptyState={<EmptyState title="No critical apps linked" description="Link the apps this plan recovers." isCompact />}
          columns={[
            {key: 'name', header: 'App', width: proportional(2, {minWidth: 160}), renderCell: (asset: ContinuityPlan['assets'][number]) => asset.name},
            {key: 'rto', header: 'RTO', renderCell: (asset: ContinuityPlan['assets'][number]) => hoursLabel(asset.rtoHours, 'RTO')},
            {key: 'rpo', header: 'RPO', renderCell: (asset: ContinuityPlan['assets'][number]) => hoursLabel(asset.rpoHours, 'RPO')},
            {
              key: 'latest',
              header: 'Latest test',
              width: proportional(1.5, {minWidth: 160}),
              renderCell: (asset: ContinuityPlan['assets'][number]) => (
                <VStack gap={0.5}>
                  <ResultLine result={asset.latestResult} />
                  {asset.latestPerformedOn && (
                    <Text type="supporting" color="secondary">
                      {formatDate(asset.latestPerformedOn)}
                    </Text>
                  )}
                </VStack>
              ),
            },
          ]}
        />
        <Heading level={3}>Providers</Heading>
        <Table
          aria-label={`Providers of ${plan.title}`}
          data={plan.providers}
          idKey="providerId"
          emptyState={<EmptyState title="No providers linked" description="Link the providers these apps depend on." isCompact />}
          columns={[
            {key: 'name', header: 'Provider', width: proportional(1.5, {minWidth: 140}), renderCell: (row: PlanProvider) => row.name},
            {key: 'alternative', header: 'Alternative', renderCell: (row: PlanProvider) => row.alternative ?? CONTINUITY_GAP_LABEL[CONTINUITY_GAP.alternative]},
            {key: 'recovery', header: 'Recovery evidence', renderCell: (row: PlanProvider) => evidenceName(row.recoveryEvidence, 'None')},
            {key: 'exit', header: 'Exit plan', renderCell: (row: PlanProvider) => evidenceName(row.exitPlanEvidence, 'None')},
            {key: 'action', header: '', renderCell: (row: PlanProvider) => mayRecord && <Button label="Change" variant="secondary" size="sm" onClick={() => (step.clearError(), setProvider(row))} />},
          ]}
        />
        <Heading level={3}>Recovery exercises</Heading>
        <Table
          aria-label={`Recovery exercises of ${plan.title}`}
          data={plan.exercises}
          idKey="id"
          emptyState={<EmptyState title="No exercises yet" description="Schedule a restoration test or a failover of each critical app." isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Exercise',
              width: proportional(2, {minWidth: 180}),
              renderCell: (row: RecoveryExercise) => (
                <VStack gap={0.5}>
                  <Text>{row.title}</Text>
                  <Text type="supporting" color="secondary">
                    {`${row.asset.name} · ${formatDate(row.performedOn ?? row.scheduledOn)}`}
                  </Text>
                </VStack>
              ),
            },
            {key: 'result', header: 'Result', renderCell: (row: RecoveryExercise) => exerciseState(row)},
            {key: 'recovery', header: 'Recovered in', renderCell: (row: RecoveryExercise) => (row.isRecorded ? (row.isRecovered ? `${minutesLabel(row.recoveryMinutes)} (RTO ${hoursLabel(row.targetRtoHours, 'RTO')})` : 'Not recovered') : '')},
            {key: 'loss', header: 'Data loss', renderCell: (row: RecoveryExercise) => (row.isRecorded ? `${minutesLabel(row.dataLossMinutes)} (RPO ${hoursLabel(row.targetRpoHours, 'RPO')})` : '')},
            {key: 'action', header: '', renderCell: (row: RecoveryExercise) => mayRecord && !row.isRecorded && <Button label="Record result" variant="secondary" size="sm" onClick={() => (step.clearError(), setRecording(row))} />},
          ]}
        />
      </VStack>
      <EditDialog
        title="Change plan"
        subtitle={plan.title}
        isOpen={dialog === PLAN_DIALOG.edit}
        onClose={close}
        onSave={() => step.run(() => updatePlanAction(keys.edit, entity.id, plan.id, changes), close)}
        isSaving={step.isPending}
        error={step.error}
        isSaveDisabled={values.title.trim() === '' || Object.keys(changes).length === 0}>
        <PlanFields values={values} onChange={setValues} choices={choices} />
      </EditDialog>
      <EditDialog
        title="Schedule an exercise"
        subtitle={plan.title}
        isOpen={dialog === PLAN_DIALOG.schedule}
        onClose={close}
        onSave={() => exercise.assetId && step.run(() => scheduleExerciseAction(keys.schedule, entity.id, plan.id, {title: exercise.title.trim(), assetId: exercise.assetId!, scheduledOn: exercise.scheduledOn}), close)}
        isSaving={step.isPending}
        error={step.error}
        saveLabel="Schedule"
        isSaveDisabled={exercise.title.trim() === '' || !exercise.assetId || exercise.scheduledOn === ''}>
        <TextInput label="Exercise" description="Such as a restore from backup or a failover to the standby site." value={exercise.title} onChange={(title) => setExercise({...exercise, title})} isRequired />
        <Selector label="App" options={plan.assets.map((asset) => ({value: asset.assetId, label: asset.name}))} value={exercise.assetId ?? ''} onChange={(assetId) => setExercise({...exercise, assetId: assetId || null})} placeholder="Choose" isRequired />
        <DateInput label="Scheduled for" description={entity.timeZone} value={isoDate(exercise.scheduledOn)} onChange={(value) => setExercise({...exercise, scheduledOn: value ?? ''})} isRequired />
      </EditDialog>
      {provider && <ProviderDialog key={provider.providerId} entity={entity} plan={plan} provider={provider} evidence={choices.evidence} idempotencyKey={keys.providers[provider.providerId]} onClose={() => setProvider(null)} />}
      {recording && <ResultDialog key={recording.id} entity={entity} exercise={recording} today={today} evidence={choices.evidence} idempotencyKey={exerciseKeys[recording.id]} onClose={() => setRecording(null)} />}
    </Drawer>
  );
}

function ProviderDialog({entity, plan, provider, evidence, idempotencyKey, onClose}: {entity: LegalEntity; plan: ContinuityPlan; provider: PlanProvider; evidence: Option[]; idempotencyKey: string; onClose: () => void}) {
  const before = {alternative: provider.alternative ?? '', recoveryEvidenceId: provider.recoveryEvidence?.id ?? null, exitPlanEvidenceId: provider.exitPlanEvidence?.id ?? null};
  const [values, setValues] = useState(before);
  const step = useAction();
  const changes = {
    ...(textOrNull(values.alternative) !== textOrNull(before.alternative) ? {alternative: textOrNull(values.alternative)} : {}),
    ...(values.recoveryEvidenceId !== before.recoveryEvidenceId ? {recoveryEvidenceId: values.recoveryEvidenceId} : {}),
    ...(values.exitPlanEvidenceId !== before.exitPlanEvidenceId ? {exitPlanEvidenceId: values.exitPlanEvidenceId} : {}),
  };
  return (
    <EditDialog
      title={provider.name}
      subtitle={plan.title}
      isOpen
      onClose={onClose}
      onSave={() => step.run(() => updatePlanProviderAction(idempotencyKey, entity.id, plan.id, provider.providerId, changes), onClose)}
      isSaving={step.isPending}
      error={step.error}
      isSaveDisabled={Object.keys(changes).length === 0}>
      <TextInput label="Alternative" description="Who could take over the service, or how the entity would do without it." value={values.alternative} onChange={(alternative) => setValues({...values, alternative})} isOptional />
      <Selector label="Recovery evidence" description="The provider’s recovery commitments or test report, from the evidence vault." options={evidence} value={values.recoveryEvidenceId} onChange={(value) => setValues({...values, recoveryEvidenceId: value})} placeholder="None yet" hasClear hasSearch isOptional />
      <Selector label="Exit plan" description="How the entity would leave this provider, from the evidence vault." options={evidence} value={values.exitPlanEvidenceId} onChange={(value) => setValues({...values, exitPlanEvidenceId: value})} placeholder="None yet" hasClear hasSearch isOptional />
    </EditDialog>
  );
}

/** What the result will be, worked out as the server will: shown before saving, because a recorded result never changes. */
function ResultPreview({exercise, isRecovered, recoveryMinutes, dataLossMinutes}: {exercise: RecoveryExercise; isRecovered: boolean; recoveryMinutes: number | null; dataLossMinutes: number | null}) {
  const {result} = exerciseOutcome({isRecovered, recoveryMinutes, dataLossMinutes, targetRtoHours: exercise.targetRtoHours, targetRpoHours: exercise.targetRpoHours});
  return (
    <VStack gap={1}>
      <Heading level={3}>It will be recorded as</Heading>
      <StateLine tone={EXERCISE_RESULT_TONE[result]} label={EXERCISE_RESULT_LABEL[result]} />
      <Text>{isRecovered ? objectivePreview(recoveryMinutes, exercise.targetRtoHours, 'RTO') : 'Not recovered: it fails the RTO'}</Text>
      <Text>{objectivePreview(dataLossMinutes, exercise.targetRpoHours, 'RPO')}</Text>
    </VStack>
  );
}

function ResultDialog({entity, exercise, today, evidence, idempotencyKey, onClose}: {entity: LegalEntity; exercise: RecoveryExercise; today: string; evidence: Option[]; idempotencyKey: string; onClose: () => void}) {
  const [values, setValues] = useState({performedOn: today, recovered: null as string | null, recoveryMinutes: null as number | null, dataLossMinutes: null as number | null, exceptions: '', followUp: '', evidenceId: null as string | null});
  const step = useAction();
  const minutes = (value: number | null) => (value !== null && Number.isFinite(value) ? value : null);
  return (
    <EditDialog
      title="Record result"
      subtitle={`${exercise.title} · ${exercise.asset.name}`}
      isOpen
      onClose={onClose}
      onSave={() =>
        step.run(
          () =>
            recordResultAction(idempotencyKey, entity.id, exercise.id, {
              performedOn: values.performedOn,
              isRecovered: values.recovered === RECOVERED.yes,
              recoveryMinutes: values.recoveryMinutes,
              dataLossMinutes: values.dataLossMinutes,
              exceptions: textOrNull(values.exceptions),
              followUp: textOrNull(values.followUp),
              evidenceId: values.evidenceId,
            }),
          onClose,
        )
      }
      isSaving={step.isPending}
      error={step.error}
      saveLabel="Record result"
      isSaveDisabled={values.performedOn === '' || values.recovered === null}>
      <DateInput label="Ran on" description={entity.timeZone} value={isoDate(values.performedOn)} onChange={(value) => setValues({...values, performedOn: value ?? ''})} isRequired />
      <Selector label="Was the app recovered?" options={RECOVERED_OPTIONS} value={values.recovered ?? ''} onChange={(recovered) => setValues({...values, recovered: recovered || null})} placeholder="Choose" isRequired />
      <NumberInput
        label="Time to recover, in minutes"
        description={`${objectiveHint(exercise.targetRtoHours, 'RTO')} Left blank, the RTO result is unknown.`}
        value={values.recoveryMinutes ?? undefined}
        onChange={(value) => setValues({...values, recoveryMinutes: minutes(value)})}
        min={0}
        step={1}
        hasClear
      />
      <NumberInput
        label="Data lost, in minutes"
        description={`How far back the restored data reached. ${objectiveHint(exercise.targetRpoHours, 'RPO')} Left blank, the RPO result is unknown.`}
        value={values.dataLossMinutes ?? undefined}
        onChange={(value) => setValues({...values, dataLossMinutes: minutes(value)})}
        min={0}
        step={1}
        hasClear
      />
      {values.recovered !== null && <ResultPreview exercise={exercise} isRecovered={values.recovered === RECOVERED.yes} recoveryMinutes={values.recoveryMinutes} dataLossMinutes={values.dataLossMinutes} />}
      <TextArea label="Exceptions" description="What did not go to plan." value={values.exceptions} onChange={(exceptions) => setValues({...values, exceptions})} isOptional />
      <TextArea label="Follow-up" description="Needed unless it passed: what will be done, by whom." value={values.followUp} onChange={(followUp) => setValues({...values, followUp})} isOptional />
      <Selector label="Evidence" description="The test report or log, from the evidence vault." options={evidence} value={values.evidenceId} onChange={(evidenceId) => setValues({...values, evidenceId})} placeholder="None" hasClear hasSearch isOptional />
      <Text display="block">It is judged against the app’s RTO and RPO as they stand today. Your name is kept with it, and once recorded it cannot be changed.</Text>
    </EditDialog>
  );
}
