'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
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
import {VStack} from '@astryxdesign/core/VStack';
import {CADENCE_BASIS, CIMA_TAB, EVIDENCE_TAB_PARAM, ROUTES, SECURITY_CADENCE_MONTHS_MAX, SECURITY_RESULT, SECURITY_TASK_STATE, cimaEntityRoute, cimaEvidenceItemRoute, type SecurityTaskGap} from '@/lib/constants';
import type {CriticalNotice, LegalEntity, MonitoringSource, PersonRef, SecurityOverview, SecurityResultRow, SecurityTask, SecurityTaskInput} from '@/lib/ui/api-client';
import {FINDING_SEVERITY_LABEL} from '@/lib/ui/cima-evidence';
import {NOTICE_REMEDIATION_GAP_LABEL, SECURITY_AREA_LABEL, SECURITY_RESULT_LABEL, SECURITY_TASK_GAP_LABEL, SECURITY_TASK_STATE_TAG, cadenceLine, noticeMonitoring} from '@/lib/ui/cima-security';
import {MATCH_STATUS_LABEL} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {FootNote, PanelCard} from '../../../../../_components/Cards';
import {EditDialog} from '../../../../../_components/EditDialog';
import {FormError} from '../../../../../_components/FormError';
import {useAction} from '../../../../../_components/use-action';
import {approveSecurityCadenceAction, setUpSecurityTasksAction, updateSecurityTaskAction} from './actions';
import {SecurityImportDialog} from './SecurityImportDialog';

type Option = {id: string; label: string};
export type SecurityKeys = {setUp: string; import: string; edit: Record<string, string>; approve: Record<string, string>};

type Props = {
  entity: LegalEntity;
  overview: SecurityOverview;
  /** The entity's vault evidence that can be linked to a task. */
  evidence: Option[];
  owners: PersonRef[];
  userId: string | null;
  mayRecord: boolean;
  mayApprove: boolean;
  keys: SecurityKeys;
  /** The server's time, so the notices' source reads the same on the server and in the browser. */
  now: string;
};

const OWNER_GAP = SECURITY_TASK_GAP_LABEL.owner;
const NEVER = 'Never';

function StateCell({tag}: {tag: {label: string; tone: 'success' | 'warning' | 'error' | 'accent' | 'neutral'}}) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={tag.tone} label={tag.label} />
      <Text>{tag.label}</Text>
    </HStack>
  );
}

/** What a task still lacks, in words, each in the warning colour. */
function Gaps({gaps}: {gaps: SecurityTaskGap[]}) {
  if (gaps.length === 0) {
    return <Text>None</Text>;
  }
  return (
    <VStack gap={1}>
      {gaps.map((gap) => (
        <HStack key={gap} gap={2} vAlign="center">
          <StatusDot variant="warning" label={SECURITY_TASK_GAP_LABEL[gap]} />
          <Text>{SECURITY_TASK_GAP_LABEL[gap]}</Text>
        </HStack>
      ))}
    </VStack>
  );
}

const needsAttention = (task: SecurityTask) => task.state !== SECURITY_TASK_STATE.current || task.gaps.length > 0;

/**
 * [103] Technical security evidence: how many areas still need something comes first, then one row per area with its
 * cadence, owner, when it was last evidenced and its state. Setting up the tasks, then importing outside results, is the
 * one primary action. App Register runs no scan or test: results come from the file, and only reviewed vault evidence
 * counts where outside evidence alone can satisfy the control.
 */
export function SecurityView({entity, overview, evidence, owners, userId, mayRecord, mayApprove, keys, now}: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [isImporting, setImporting] = useState(false);
  const setUp = useAction();
  const {tasks, results, notices} = overview;
  const opened = tasks.find((task) => task.id === openId);
  const primary =
    mayRecord &&
    (tasks.length === 0 ? (
      <Button label="Set up evidence tasks" variant="primary" isLoading={setUp.isPending} onClick={() => setUp.run(() => setUpSecurityTasksAction(keys.setUp, entity.id))} />
    ) : (
      <Button label="Import results" variant="primary" onClick={() => setImporting(true)} />
    ));

  return (
    <VStack gap={6}>
      <HStack>
        <Link href={cimaEntityRoute(entity.id, CIMA_TAB.evidence)}>All evidence and findings</Link>
      </HStack>
      <FormError error={setUp.error} />
      <PanelCard
        title={tasks.length === 0 ? 'Technical security evidence' : `${tasks.filter(needsAttention).length} of ${tasks.length} areas need attention`}
        subtitle="One evidence task per area, each with its cadence: a verified CIMA clause, or the entity's own policy once someone other than its setter approves it. App Register runs no scans or tests: results come from outside tools, imported here or kept as evidence."
        action={primary}
        isFlush>
        <Table
          aria-label="Evidence tasks"
          data={tasks}
          idKey="id"
          emptyState={<EmptyState title="No evidence tasks yet" description="Set up one task for each area, from access reviews and patching to penetration tests and data protection." isCompact />}
          columns={[
            {
              key: 'area',
              header: 'Area',
              width: proportional(2, {minWidth: 180}),
              renderCell: (task: SecurityTask) => (
                <VStack gap={0.5}>
                  <Link onClick={() => setOpenId(task.id)}>{SECURITY_AREA_LABEL[task.area]}</Link>
                  <Text type="supporting" color="secondary">
                    {task.controlRef}
                  </Text>
                </VStack>
              ),
            },
            {key: 'cadence', header: 'Cadence', width: proportional(2, {minWidth: 180}), renderCell: (task: SecurityTask) => cadenceLine(task)},
            {key: 'owner', header: 'Owner', renderCell: (task: SecurityTask) => task.owner?.name ?? OWNER_GAP},
            {key: 'last', header: 'Last evidenced', renderCell: (task: SecurityTask) => (task.lastEvidencedOn ? formatDate(task.lastEvidencedOn) : NEVER)},
            {key: 'state', header: 'State', width: proportional(1.5, {minWidth: 160}), renderCell: (task: SecurityTask) => <StateCell tag={SECURITY_TASK_STATE_TAG[task.state]} />},
            {key: 'gaps', header: 'Gaps', width: proportional(1.5, {minWidth: 160}), renderCell: (task: SecurityTask) => <Gaps gaps={task.gaps} />},
          ]}
        />
      </PanelCard>
      <ResultsPanel entityId={entity.id} results={results} />
      <NoticesPanel notices={notices} source={overview.noticeSource} now={now} />
      {opened && (
        <TaskDrawer
          key={opened.id}
          entityId={entity.id}
          task={opened}
          evidence={evidence}
          owners={owners}
          userId={userId}
          mayRecord={mayRecord}
          mayApprove={mayApprove}
          keys={{edit: keys.edit[opened.id], approve: keys.approve[opened.id]}}
          onClose={() => setOpenId(null)}
        />
      )}
      {mayRecord && <SecurityImportDialog entityId={entity.id} isOpen={isImporting} onClose={() => setImporting(false)} idempotencyKey={keys.import} />}
    </VStack>
  );
}

/** AC2: every imported result, newest first, as the file reported it, with the retest it was and the finding it opened. */
function ResultsPanel({entityId, results}: {entityId: string; results: SecurityResultRow[]}) {
  return (
    <PanelCard title="Outside results" subtitle="What outside scanners and testers reported, imported from CSV with who imported it. A fail opens a finding; a later result with the same reference is its retest." isFlush>
      <Table
        aria-label="Outside results"
        data={results}
        idKey="id"
        emptyState={<EmptyState title="No results imported yet" description="Import the results of vulnerability scans, penetration tests and other checks run by outside tools." isCompact />}
        columns={[
          {key: 'performedOn', header: 'Performed', renderCell: (row: SecurityResultRow) => formatDate(row.performedOn)},
          {
            key: 'reference',
            header: 'Result',
            width: proportional(2, {minWidth: 200}),
            renderCell: (row: SecurityResultRow) => (
              <VStack gap={0.5}>
                <Text>{`${row.reference} · ${row.tool}`}</Text>
                <Text type="supporting" color="secondary">{`${SECURITY_AREA_LABEL[row.area]}: ${row.scope}`}</Text>
              </VStack>
            ),
          },
          {
            key: 'result',
            header: 'Outcome',
            renderCell: (row: SecurityResultRow) => (
              <StateCell tag={row.result === SECURITY_RESULT.fail ? {label: `${SECURITY_RESULT_LABEL[row.result]}${row.severity ? `, ${FINDING_SEVERITY_LABEL[row.severity]}` : ''}`, tone: 'error'} : {label: SECURITY_RESULT_LABEL[row.result], tone: 'neutral'}} />
            ),
          },
          {key: 'remediation', header: 'Remediation', width: proportional(2, {minWidth: 180}), renderCell: (row: SecurityResultRow) => row.remediation ?? 'None given'},
          {
            key: 'finding',
            header: 'Finding',
            renderCell: (row: SecurityResultRow) =>
              row.findingId ? <Link href={cimaEvidenceItemRoute(entityId, EVIDENCE_TAB_PARAM.finding, row.findingId)}>{row.isRetest ? 'Retest of its finding' : 'Opened a finding'}</Link> : <Text color="secondary">None</Text>,
          },
          {key: 'importedBy', header: 'Imported by', renderCell: (row: SecurityResultRow) => row.importedByName},
        ]}
      />
    </PanelCard>
  );
}

type NoticeRow = {id: string; notice: CriticalNotice; app: CriticalNotice['apps'][number]};

/**
 * T07: each critical dependency notice on the entity's applications, one row per affected app, with who remediates it.
 * None only reads as none while OSV.dev is current for those applications.
 */
function NoticesPanel({notices, source, now}: {notices: CriticalNotice[]; source: MonitoringSource; now: string}) {
  const rows: NoticeRow[] = notices.flatMap((notice) => notice.apps.map((app) => ({id: `${notice.id}:${app.appId}`, notice, app})));
  const monitoring = noticeMonitoring(source, new Date(now));
  return (
    <PanelCard title="Critical dependency notices" subtitle={`Critical advisories on the applications linked to this entity, still open for them, with who is assigned to remediate each. Assign people on the notice. ${monitoring.line}`} isFlush>
      <Table
        aria-label="Critical dependency notices"
        data={rows}
        idKey="id"
        emptyState={<EmptyState title={monitoring.title} description={monitoring.description} isCompact />}
        columns={[
          {
            key: 'notice',
            header: 'Notice',
            width: proportional(2, {minWidth: 200}),
            renderCell: (row: NoticeRow) => (
              <VStack gap={0.5}>
                <Link href={ROUTES.notices}>{row.notice.title}</Link>
                {row.notice.externalId && (
                  <Text type="supporting" color="secondary">
                    {row.notice.externalId}
                  </Text>
                )}
              </VStack>
            ),
          },
          {key: 'app', header: 'Application', renderCell: (row: NoticeRow) => row.app.name},
          {key: 'status', header: 'Status', renderCell: (row: NoticeRow) => MATCH_STATUS_LABEL[row.app.status]},
          {
            key: 'assignee',
            header: 'Remediation assigned to',
            width: proportional(1.5, {minWidth: 160}),
            renderCell: (row: NoticeRow) => (row.app.assignee ? <Text>{row.app.assignee.name}</Text> : <StateCell tag={{label: NOTICE_REMEDIATION_GAP_LABEL[row.app.gap!], tone: 'warning'}} />),
          },
        ]}
      />
    </PanelCard>
  );
}

const DIALOG = {edit: 'edit', approve: 'approve'} as const;
type Dialog = (typeof DIALOG)[keyof typeof DIALOG];
type TaskForm = {ownerUserId: string | null; cadenceMonths: number | undefined; evidenceIds: string[]};

const formOf = (task: SecurityTask): TaskForm => ({ownerUserId: task.owner?.id ?? null, cadenceMonths: task.cadenceMonths, evidenceIds: task.evidence.map((item) => item.id)});

/** Only the fields that changed, so an owner who has left never blocks saving the rest. */
function changedTask(form: TaskForm, before: TaskForm): SecurityTaskInput {
  const sameEvidence = form.evidenceIds.length === before.evidenceIds.length && form.evidenceIds.every((id) => before.evidenceIds.includes(id));
  return {
    ...(form.ownerUserId !== before.ownerUserId ? {ownerUserId: form.ownerUserId} : {}),
    ...(form.cadenceMonths !== undefined && form.cadenceMonths !== before.cadenceMonths ? {cadenceMonths: form.cadenceMonths} : {}),
    ...(sameEvidence ? {} : {evidenceIds: form.evidenceIds}),
  };
}

type DrawerProps = {
  entityId: string;
  task: SecurityTask;
  evidence: Option[];
  owners: PersonRef[];
  userId: string | null;
  mayRecord: boolean;
  mayApprove: boolean;
  keys: {edit: string; approve: string};
  onClose: () => void;
};

/** One task: its state, the steps open to this person, its cadence and owner, its open findings and linked evidence. */
function TaskDrawer({entityId, task, evidence, owners, userId, mayRecord, mayApprove, keys, onClose}: DrawerProps) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const before = formOf(task);
  const [form, setForm] = useState<TaskForm>(before);
  const step = useAction();
  const changes = changedTask(form, before);
  const label = SECURITY_AREA_LABEL[task.area];
  // Nobody approves a cadence they set; a clause cadence has nothing to approve.
  const mayApproveThis = mayApprove && task.cadenceBasis === CADENCE_BASIS.policy && !task.cadenceApprovedAt && task.cadenceSetByUserId !== userId;
  const show = (next: Dialog) => {
    step.clearError();
    setForm(before);
    setDialog(next);
  };
  const close = () => setDialog(null);
  const linkable = [...new Map([...evidence, ...task.evidence.map((item) => ({id: item.id, label: item.title}))].map((item) => [item.id, item])).values()];

  return (
    <Drawer isOpen onOpenChange={(open) => !open && onClose()} label={label} width={640} padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>{label}</Heading>
          <StateCell tag={SECURITY_TASK_STATE_TAG[task.state]} />
        </VStack>
        {dialog === null && <FormError error={step.error} />}
        <HStack gap={2} wrap="wrap">
          {mayApproveThis && <Button label="Approve cadence" variant="primary" onClick={() => show(DIALOG.approve)} />}
          {mayRecord && <Button label="Change task" variant={mayApproveThis ? 'secondary' : 'primary'} onClick={() => show(DIALOG.edit)} />}
        </HStack>
        <Heading level={3}>Gaps</Heading>
        <Gaps gaps={task.gaps} />
        <Divider />
        <MetadataList>
          <MetadataListItem label="Control">{task.controlRef}</MetadataListItem>
          <MetadataListItem label="Cadence">{cadenceLine(task)}</MetadataListItem>
          {task.cadenceBasis === CADENCE_BASIS.policy && <MetadataListItem label="Policy set by">{task.cadenceSetByName ?? 'An API key or script'}</MetadataListItem>}
          <MetadataListItem label="Owner">{task.owner?.name ?? OWNER_GAP}</MetadataListItem>
          <MetadataListItem label="Last evidenced">{task.lastEvidencedOn ? formatDate(task.lastEvidencedOn) : NEVER}</MetadataListItem>
          <MetadataListItem label="Next due">{task.dueOn ? formatDate(task.dueOn) : 'Now: never evidenced'}</MetadataListItem>
          <MetadataListItem label="Open findings">
            {task.openFindings.length > 0 ? (
              <VStack gap={0.5}>
                {task.openFindings.map((finding) => (
                  <Link key={finding.id} href={cimaEvidenceItemRoute(entityId, EVIDENCE_TAB_PARAM.finding, finding.id)}>{`${finding.title} (${FINDING_SEVERITY_LABEL[finding.severity]})`}</Link>
                ))}
              </VStack>
            ) : (
              'None'
            )}
          </MetadataListItem>
        </MetadataList>
        {task.isExternalOnly && <FootNote>Only outside evidence can satisfy this control: no result can be imported for it. Link evidence from the vault; it counts once a person has reviewed it, until it expires.</FootNote>}
        <Divider />
        <Heading level={3}>Linked evidence</Heading>
        <Table
          aria-label={`Evidence linked to ${label}`}
          data={task.evidence}
          idKey="id"
          emptyState={<EmptyState title="No evidence linked" description="Link evidence kept in the vault, such as a review record or a test report." isCompact />}
          columns={[
            {key: 'title', header: 'Evidence', width: proportional(2, {minWidth: 180}), renderCell: (item: SecurityTask['evidence'][number]) => <Link href={cimaEvidenceItemRoute(entityId, EVIDENCE_TAB_PARAM.evidence, item.id)}>{item.title}</Link>},
            {key: 'collectedOn', header: 'Collected', renderCell: (item: SecurityTask['evidence'][number]) => formatDate(item.collectedOn)},
            {key: 'expiresOn', header: 'Expires', renderCell: (item: SecurityTask['evidence'][number]) => formatDate(item.expiresOn)},
            {key: 'reviewed', header: 'Reviewed', renderCell: (item: SecurityTask['evidence'][number]) => (item.isReviewed ? 'Reviewed' : 'Not reviewed yet')},
          ]}
        />
      </VStack>
      {mayRecord && (
        <EditDialog
          title={`Change ${label}`}
          isOpen={dialog === DIALOG.edit}
          onClose={close}
          // The number commits when the field loses focus, so Save stays enabled; with nothing changed it just closes.
          onSave={() => (Object.keys(changes).length === 0 ? close() : step.run(() => updateSecurityTaskAction(keys.edit, entityId, task.id, changes), close))}
          isSaving={step.isPending}
          error={step.error}>
          <Selector label="Owner" options={owners.map((person) => ({value: person.id, label: person.name}))} value={form.ownerUserId} onChange={(value) => setForm({...form, ownerUserId: value})} placeholder="Nobody yet" hasClear isOptional />
          <NumberInput
            label="Cadence in months"
            description={task.cadenceClause ? `${task.cadenceClause} asks for at least every 12 months: a policy can only be more frequent, and needs approving by someone else.` : `A whole number from 1 to ${SECURITY_CADENCE_MONTHS_MAX}. A new policy cadence needs approving by someone else.`}
            value={form.cadenceMonths}
            onChange={(value) => setForm({...form, cadenceMonths: value ?? undefined})}
            min={1}
            max={SECURITY_CADENCE_MONTHS_MAX}
            step={1}
            isRequired
          />
          <MultiSelector
            label="Evidence from the vault"
            options={linkable.map((item) => ({value: item.id, label: item.label}))}
            value={form.evidenceIds}
            onChange={(value) => setForm({...form, evidenceIds: value})}
            triggerDisplay="count"
            placeholder="None yet"
            emptyText="Add evidence on the Evidence & Findings tab first"
            hasSearch
          />
        </EditDialog>
      )}
      {mayApproveThis && (
        <EditDialog title="Approve cadence" subtitle={label} isOpen={dialog === DIALOG.approve} onClose={close} onSave={() => step.run(() => approveSecurityCadenceAction(keys.approve, entityId, task.id), close)} isSaving={step.isPending} error={step.error} saveLabel="Approve cadence">
          <Text display="block">{`${cadenceLine(task)}, set by ${task.cadenceSetByName ?? 'an API key or script'}. Check it matches the entity's own policy. Your name and the time are kept with it.`}</Text>
        </EditDialog>
      )}
    </Drawer>
  );
}
