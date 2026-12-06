'use client';

import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {Drawer} from '@astryxdesign/core/Drawer';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {VStack} from '@astryxdesign/core/VStack';
import {
  EVIDENCE_GAP,
  EVIDENCE_KIND,
  EVIDENCE_STATE,
  RETENTION_MONTHS_MAX,
  SCAN_STATUS,
  EVIDENCE_TAB_PARAM,
  cimaEvidenceDownloadRoute,
  cimaEvidenceItemRoute,
  cimaSecurityRoute,
  type EvidenceGap,
  type RetentionMeasure,
} from '@/lib/constants';
import type {Evidence, EvidenceVault, EvidenceVersion, Finding, LegalEntity, PersonRef, RetentionPeriod} from '@/lib/ui/api-client';
import {CIMA_SOURCE_LABEL} from '@/lib/ui/cima';
import {DATA_CLASSIFICATION_LABEL} from '@/lib/ui/cima-assets';
import {EVIDENCE_GAP_LABEL, NO_SCANNER_COPY, evidenceTag, fileSizeLabel, keptUntilLine, retentionLine, versionTag, type EvidenceKeys, type FindingKeys} from '@/lib/ui/cima-evidence';
import {NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {useAction} from '../../../../_components/use-action';
import {addEvidenceAction, archiveEvidenceAction, deleteEvidenceFilesAction, replaceEvidenceAction, reviewEvidenceAction, scanEvidenceAction, setLegalHoldAction, setRetentionAction, updateEvidenceAction} from './actions';
import {
  DetailsFields,
  VersionFields,
  changedDetails,
  detailsInput,
  detailsOf,
  emptyDetails,
  emptyVersion,
  isVersionReady,
  versionInput,
  type ControlOption,
  type DetailsForm,
  type LinkOption,
  type VersionForm,
} from './EvidenceFields';
import {FindingsPanel} from './FindingsPanel';

export type EvidenceTabKeys = {add: string; open: string; retention: Record<RetentionMeasure, string>; evidence: Record<string, EvidenceKeys>; findings: Record<string, FindingKeys>};

type Props = {
  entity: LegalEntity;
  vault: EvidenceVault;
  findings: Finding[];
  controls: ControlOption[];
  assets: LinkOption[];
  owners: PersonRef[];
  /** The record or finding to open beside the list, from the page's query. */
  openEvidenceId: string | null;
  openFindingId: string | null;
  userId: string | null;
  today: string;
  mayRecord: boolean;
  mayApprove: boolean;
  mayManage: boolean;
  keys: EvidenceTabKeys;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What a record still lacks, in words: a failed scan in the error colour, every other gap in the warning colour. */
function Gaps({gaps}: {gaps: EvidenceGap[]}) {
  if (gaps.length === 0) {
    return <Text>None</Text>;
  }
  return (
    <VStack gap={1}>
      {gaps.map((gap) => (
        <HStack key={gap} gap={2} vAlign="center">
          <StatusDot variant={gap === EVIDENCE_GAP.infected ? 'error' : 'warning'} label={EVIDENCE_GAP_LABEL[gap]} />
          <Text>{EVIDENCE_GAP_LABEL[gap]}</Text>
        </HStack>
      ))}
    </VStack>
  );
}

function StateCell({tag}: {tag: {label: string; tone: 'success' | 'warning' | 'error' | 'accent' | 'neutral'}}) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={tag.tone} label={tag.label} />
      <Text>{tag.label}</Text>
    </HStack>
  );
}

/**
 * [95] Evidence & Findings: what is still missing comes first (records with gaps, then open findings), each record and
 * finding as a row that opens beside the list. Adding evidence is the one primary action. A file is never shown in the
 * page: it is only downloaded, once its malware scan is clean. Only a person's review lets evidence verify a control.
 */
export function EvidenceView({entity, vault, findings, controls, assets, owners, openEvidenceId, openFindingId, userId, today, mayRecord, mayApprove, mayManage, keys}: Props) {
  const [openId, setOpenId] = useState<string | null>(openEvidenceId);
  const [isAdding, setAdding] = useState(false);
  const [details, setDetails] = useState<DetailsForm>(emptyDetails);
  const [version, setVersion] = useState<VersionForm>(() => emptyVersion(today));
  const add = useAction();
  const scan = useAction();
  const live = vault.evidence.filter((evidence) => !evidence.archivedAt);
  const waiting = live.filter((evidence) => evidence.gaps.includes(EVIDENCE_GAP.scan));
  const withGaps = live.filter((evidence) => evidence.gaps.length > 0);
  const opened = vault.evidence.find((evidence) => evidence.id === openId);
  const controlLabel = new Map(controls.map((control) => [control.controlRef, control.label]));
  const closeAdd = () => {
    setAdding(false);
    setDetails(emptyDetails());
    setVersion(emptyVersion(today));
    add.clearError();
  };
  const save = () =>
    add.run(async () => {
      const input = await versionInput(version);
      return input ? addEvidenceAction(keys.add, entity.id, {...detailsInput(details), ...input}) : {ok: false as const, error: 'Add a link or a file, and its dates.'};
    }, closeAdd);

  return (
    <VStack gap={6}>
      <HStack>
        <Link href={cimaSecurityRoute(entity.id)}>Technical security evidence: tasks, outside results and critical notices</Link>
      </HStack>
      {!vault.isScannerSetUp && <Banner status="warning" title="Uploaded files wait for their malware scan" description={NO_SCANNER_COPY} collapsible={false} />}
      {vault.isScannerSetUp && waiting.length > 0 && (
        <Banner
          status="warning"
          title={`${plural(waiting.length, 'file waits', 'files wait')} for the malware scan`}
          description="Nobody can download or review them until the scan is clean. A file uploaded while the scanner was starting is scanned when someone asks."
          endContent={mayRecord && <Button label="Scan waiting files" variant="secondary" size="sm" isLoading={scan.isPending} onClick={() => scan.run(() => scanEvidenceAction(entity.id))} />}
          collapsible={false}
        />
      )}
      <FormError error={scan.error} />
      <PanelCard
        title={live.length === 0 ? 'Evidence' : `${plural(withGaps.length, 'evidence record has', 'evidence records have')} gaps, of ${live.length}`}
        subtitle="What shows each control is in place: a file kept here or a link to where it is kept, with when it was collected and when it expires. A control counts it only once a person has reviewed it."
        action={mayRecord && <Button label="Add evidence" variant="primary" onClick={() => setAdding(true)} />}
        isFlush>
        <Table
          aria-label="Evidence"
          data={vault.evidence}
          idKey="id"
          emptyState={<EmptyState title="No evidence yet" description="Add evidence for a control: a file, or a link to evidence kept in another system." isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Evidence',
              width: proportional(3, {minWidth: 200}),
              renderCell: (evidence: Evidence) => (
                <VStack gap={0.5}>
                  <Link href={cimaEvidenceItemRoute(entity.id, EVIDENCE_TAB_PARAM.evidence, evidence.id)} onClick={(event) => (event.preventDefault(), setOpenId(evidence.id))}>
                    {evidence.title}
                  </Link>
                  <Text type="supporting" color="secondary">
                    {evidence.controlRefs.length > 0 ? evidence.controlRefs.join(', ') : 'Not linked to a control'}
                  </Text>
                </VStack>
              ),
            },
            {key: 'version', header: 'Version', renderCell: (evidence: Evidence) => String(evidence.current.version)},
            {key: 'expiresOn', header: 'Expires', renderCell: (evidence: Evidence) => formatDate(evidence.current.expiresOn)},
            {key: 'owner', header: 'Owner', renderCell: (evidence: Evidence) => evidence.owner?.name ?? EVIDENCE_GAP_LABEL[EVIDENCE_GAP.owner]},
            {key: 'state', header: 'State', renderCell: (evidence: Evidence) => <StateCell tag={evidenceTag(evidence)} />},
            {key: 'gaps', header: 'Gaps', width: proportional(1.5, {minWidth: 160}), renderCell: (evidence: Evidence) => (evidence.archivedAt ? <Text color="secondary">{NOT_SET}</Text> : <Gaps gaps={evidence.gaps} />)},
          ]}
        />
      </PanelCard>
      <FindingsPanel entity={entity} findings={findings} openFindingId={openFindingId} evidence={live} controls={controls} owners={owners} userId={userId} today={today} mayRecord={mayRecord} mayApprove={mayApprove} keys={{open: keys.open, findings: keys.findings}} />
      <RetentionPanel entityId={entity.id} retention={vault.retention} mayManage={mayManage} keys={keys.retention} />
      {mayRecord && (
        <EditDialog title="Add evidence" subtitle={entity.legalName} isOpen={isAdding} onClose={closeAdd} onSave={save} isSaving={add.isPending} error={add.error} saveLabel="Add evidence" isSaveDisabled={details.title.trim() === '' || !isVersionReady(version)}>
          <DetailsFields values={details} onChange={setDetails} owners={owners} controls={controls} assets={assets} />
          <VersionFields values={version} onChange={setVersion} timeZone={entity.timeZone} />
        </EditDialog>
      )}
      {opened && (
        <EvidenceDrawer
          key={opened.id}
          entity={entity}
          evidence={opened}
          controls={controls}
          controlLabel={controlLabel}
          assets={assets}
          owners={owners}
          userId={userId}
          today={today}
          mayRecord={mayRecord}
          mayApprove={mayApprove}
          mayManage={mayManage}
          keys={keys.evidence[opened.id]}
          onClose={() => setOpenId(null)}
        />
      )}
    </VStack>
  );
}

const STEP_DIALOG = {details: 'details', version: 'version', review: 'review', archive: 'archive', hold: 'hold', deleteFiles: 'deleteFiles'} as const;
type StepDialog = (typeof STEP_DIALOG)[keyof typeof STEP_DIALOG];

type DrawerProps = {
  entity: LegalEntity;
  evidence: Evidence;
  controls: ControlOption[];
  controlLabel: Map<string, string>;
  assets: LinkOption[];
  owners: PersonRef[];
  userId: string | null;
  today: string;
  mayRecord: boolean;
  mayApprove: boolean;
  mayManage: boolean;
  keys: EvidenceKeys;
  onClose: () => void;
};

/** One record: its state and gaps, the steps open to this person, its details and retention, then every version. */
function EvidenceDrawer({entity, evidence, controls, controlLabel, assets, owners, userId, today, mayRecord, mayApprove, mayManage, keys, onClose}: DrawerProps) {
  const [dialog, setDialog] = useState<StepDialog | null>(null);
  const before = detailsOf(evidence, controls);
  const [details, setDetails] = useState<DetailsForm>(before);
  const [version, setVersion] = useState<VersionForm>(() => emptyVersion(today));
  const [holdReason, setHoldReason] = useState('');
  const step = useAction();
  const {current} = evidence;
  const isOpen = !evidence.archivedAt;
  const isUsable = current.kind === EVIDENCE_KIND.link || (current.scanStatus === SCAN_STATUS.clean && !current.filesDeletedAt);
  // Nobody reviews what they added; a file waits for a clean scan; an expired version is replaced, not reviewed.
  const mayReviewThis = isOpen && mayApprove && !current.reviewedAt && current.addedByUserId !== userId && isUsable && current.state === EVIDENCE_STATE.current;
  const hasKeptFiles = evidence.versions.some((row) => row.kind === EVIDENCE_KIND.file && !row.filesDeletedAt);
  // AC7: past the retention of every measure it was ever linked to (none unset), and off legal hold.
  const isPastRetention = evidence.retention.keptUntil !== null && evidence.retention.keptUntil < today && !evidence.isOnLegalHold;
  const changes = changedDetails(details, before);
  const show = (next: StepDialog) => {
    step.clearError();
    setDialog(next);
  };
  const close = () => setDialog(null);
  const run = (action: () => Promise<{ok: true} | {ok: false; error: string}>) => step.run(action, close);
  const saveVersion = () =>
    step.run(async () => {
      const input = await versionInput(version);
      return input ? replaceEvidenceAction(keys.replace, entity.id, evidence.id, input) : {ok: false as const, error: 'Add a link or a file, and its dates.'};
    }, close);

  return (
    <Drawer isOpen onOpenChange={(open) => !open && onClose()} label={evidence.title} width={640} padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>{evidence.title}</Heading>
          <StateCell tag={evidenceTag(evidence)} />
        </VStack>
        {evidence.isOnLegalHold && (
          <Banner status="info" title="On legal hold: its files cannot be deleted" description={`${evidence.legalHoldReason ?? ''} (${evidence.legalHoldByName ?? NOT_SET})`} collapsible={false} />
        )}
        {dialog === null && <FormError error={step.error} />}
        <HStack gap={2} wrap="wrap">
          {mayReviewThis && <Button label={`Review version ${current.version}`} variant="primary" onClick={() => show(STEP_DIALOG.review)} />}
          {isOpen && mayRecord && <Button label="Add a new version" variant={mayReviewThis ? 'secondary' : 'primary'} onClick={() => show(STEP_DIALOG.version)} />}
          {isOpen && mayRecord && <Button label="Change details" variant="secondary" onClick={() => (setDetails(before), show(STEP_DIALOG.details))} />}
          {mayManage && <Button label={evidence.isOnLegalHold ? 'Take off legal hold' : 'Put on legal hold'} variant="secondary" onClick={() => (setHoldReason(''), show(STEP_DIALOG.hold))} />}
          {mayManage && hasKeptFiles && isPastRetention && <Button label="Delete stored files" variant="secondary" onClick={() => show(STEP_DIALOG.deleteFiles)} />}
          {isOpen && mayRecord && <Button label="Archive" variant="secondary" onClick={() => show(STEP_DIALOG.archive)} />}
        </HStack>
        {isOpen && (
          <>
            <Heading level={3}>Gaps</Heading>
            <Gaps gaps={evidence.gaps} />
          </>
        )}
        <Divider />
        <MetadataList>
          <MetadataListItem label="Source">{evidence.source ?? EVIDENCE_GAP_LABEL[EVIDENCE_GAP.source]}</MetadataListItem>
          <MetadataListItem label="Scope">{evidence.scope ?? EVIDENCE_GAP_LABEL[EVIDENCE_GAP.scope]}</MetadataListItem>
          <MetadataListItem label="Owner">{evidence.owner?.name ?? EVIDENCE_GAP_LABEL[EVIDENCE_GAP.owner]}</MetadataListItem>
          <MetadataListItem label="Classification">{evidence.classification ? DATA_CLASSIFICATION_LABEL[evidence.classification] : EVIDENCE_GAP_LABEL[EVIDENCE_GAP.classification]}</MetadataListItem>
          <MetadataListItem label="Controls">{evidence.controlRefs.length > 0 ? evidence.controlRefs.map((ref) => controlLabel.get(ref) ?? ref).join('; ') : 'Not linked to a control'}</MetadataListItem>
          <MetadataListItem label="Assets">{evidence.assets.length > 0 ? evidence.assets.map((asset) => asset.name).join(', ') : 'None'}</MetadataListItem>
          <MetadataListItem label="Files kept">{keptUntilLine(evidence)}</MetadataListItem>
          {evidence.archivedAt && <MetadataListItem label="Archived">{formatDate(evidence.archivedAt)}</MetadataListItem>}
        </MetadataList>
        <Divider />
        <Heading level={3}>Versions</Heading>
        <VersionsTable entityId={entity.id} evidence={evidence} />
      </VStack>
      <EditDialog title="Change details" subtitle={evidence.title} isOpen={dialog === STEP_DIALOG.details} onClose={close} onSave={() => run(() => updateEvidenceAction(keys.edit, entity.id, evidence.id, changes))} isSaving={step.isPending} error={step.error} isSaveDisabled={details.title.trim() === '' || Object.keys(changes).length === 0}>
        <DetailsFields values={details} onChange={setDetails} owners={owners} controls={controls} assets={assets} />
      </EditDialog>
      <EditDialog title="Add a new version" subtitle={`${evidence.title}: version ${current.version + 1}`} isOpen={dialog === STEP_DIALOG.version} onClose={close} onSave={saveVersion} isSaving={step.isPending} error={step.error} saveLabel="Add version" isSaveDisabled={!isVersionReady(version)}>
        <Text color="secondary" display="block">
          Earlier versions are kept with their checksum. The new one counts for its controls once a person reviews it.
        </Text>
        <VersionFields values={version} onChange={setVersion} timeZone={entity.timeZone} />
      </EditDialog>
      <EditDialog title={`Review version ${current.version}`} subtitle={evidence.title} isOpen={dialog === STEP_DIALOG.review} onClose={close} onSave={() => run(() => reviewEvidenceAction(keys.review, entity.id, evidence.id, current.version))} isSaving={step.isPending} error={step.error} saveLabel="Mark as reviewed">
        <Text display="block">
          Check that it is what it says, that it is current and that it covers its controls. Your name and today&apos;s date are kept with this version, and its controls can then count it.
        </Text>
      </EditDialog>
      <EditDialog title="Archive evidence" subtitle={evidence.title} isOpen={dialog === STEP_DIALOG.archive} onClose={close} onSave={() => run(() => archiveEvidenceAction(keys.archive, entity.id, evidence.id))} isSaving={step.isPending} error={step.error} saveLabel="Archive">
        <Text display="block">It stops counting for its controls and cannot be changed again. It is kept, with every version and its history.</Text>
      </EditDialog>
      <EditDialog
        title={evidence.isOnLegalHold ? 'Take off legal hold' : 'Put on legal hold'}
        subtitle={evidence.title}
        isOpen={dialog === STEP_DIALOG.hold}
        onClose={close}
        onSave={() => run(() => setLegalHoldAction(keys.hold, entity.id, evidence.id, evidence.isOnLegalHold ? {isOnHold: false} : {isOnHold: true, reason: holdReason.trim()}))}
        isSaving={step.isPending}
        error={step.error}
        saveLabel={evidence.isOnLegalHold ? 'Take off hold' : 'Put on hold'}
        isSaveDisabled={!evidence.isOnLegalHold && holdReason.trim() === ''}>
        {evidence.isOnLegalHold ? (
          <Text display="block">Its files can then be deleted once its retention has passed.</Text>
        ) : (
          <TextArea label="Reason" description="Why it must be kept, such as a dispute or an investigation. While on hold, nobody can delete its files." value={holdReason} onChange={setHoldReason} isRequired />
        )}
      </EditDialog>
      <EditDialog title="Delete stored files" subtitle={evidence.title} isOpen={dialog === STEP_DIALOG.deleteFiles} onClose={close} onSave={() => run(() => deleteEvidenceFilesAction(keys.deleteFiles, entity.id, evidence.id))} isSaving={step.isPending} error={step.error} saveLabel="Delete files">
        <Text display="block">
          Deletes the stored file of every version, once its retention has passed. Their names, checksums, dates and history stay, and the evidence is archived. This cannot be undone.
        </Text>
      </EditDialog>
    </Drawer>
  );
}

/** Every version, newest first: how it is kept, its checksum, its scan and who reviewed it. A clean file can be downloaded. */
function VersionsTable({entityId, evidence}: {entityId: string; evidence: Evidence}) {
  return (
    <Table
      aria-label={`Versions of ${evidence.title}`}
      data={evidence.versions}
      idKey="id"
      columns={[
        {key: 'version', header: 'Version', renderCell: (row: EvidenceVersion) => String(row.version)},
        {key: 'dates', header: 'Collected · expires', renderCell: (row: EvidenceVersion) => `${formatDate(row.collectedOn)} · ${formatDate(row.expiresOn)}`},
        {
          key: 'kept',
          header: 'Kept as',
          width: proportional(2, {minWidth: 180}),
          renderCell: (row: EvidenceVersion) =>
            row.kind === EVIDENCE_KIND.link ? (
              <Link href={row.url ?? ''} target="_blank" rel="noreferrer">
                {row.url}
              </Link>
            ) : (
              <VStack gap={0.5}>
                {/* A plain page load: nothing prefetches the single-use link, so no download is recorded that nobody made. */}
                {row.isDownloadable ? <Link onClick={() => window.location.assign(cimaEvidenceDownloadRoute(entityId, evidence.id, row.version))}>{`Download ${row.fileName}`}</Link> : <Text>{row.fileName}</Text>}
                <Text type="supporting" color="secondary">
                  {`${fileSizeLabel(row.sizeBytes ?? 0)} · SHA-256 ${row.sha256}`}
                </Text>
              </VStack>
            ),
        },
        {key: 'state', header: 'State', renderCell: (row: EvidenceVersion) => <StateCell tag={versionTag(row)} />},
        {key: 'reviewed', header: 'Reviewed by', renderCell: (row: EvidenceVersion) => (row.reviewedByName && row.reviewedAt ? `${row.reviewedByName}, ${formatDate(row.reviewedAt)}` : 'Not reviewed')},
      ]}
    />
  );
}

/** AC7: how long the entity keeps evidence files after they expire, set per measure; none is assumed. */
function RetentionPanel({entityId, retention, mayManage, keys}: {entityId: string; retention: RetentionPeriod[]; mayManage: boolean; keys: Record<RetentionMeasure, string>}) {
  const [editing, setEditing] = useState<RetentionPeriod | null>(null);
  const [months, setMonths] = useState<number | undefined>(undefined);
  const save = useAction();
  const close = () => {
    setEditing(null);
    save.clearError();
  };
  return (
    <PanelCard title="How long evidence files are kept" subtitle="Set by the compliance owner for each measure, in months after the evidence expires. Until a period is set, files are kept and cannot be deleted." isFlush>
      <Table
        aria-label="Retention"
        data={retention.map((period) => ({...period, id: period.measure}))}
        idKey="id"
        columns={[
          {key: 'measure', header: 'Measure', renderCell: (period: RetentionPeriod) => CIMA_SOURCE_LABEL[period.measure]},
          {key: 'months', header: 'Kept for', width: proportional(3, {minWidth: 200}), renderCell: (period: RetentionPeriod) => retentionLine(period)},
          {key: 'setBy', header: 'Set by', renderCell: (period: RetentionPeriod) => period.setByName ?? NOT_SET},
          ...(mayManage
            ? [{key: 'action', header: 'Change', renderCell: (period: RetentionPeriod) => <Button label={`Set ${CIMA_SOURCE_LABEL[period.measure]} retention`} variant="secondary" size="sm" onClick={() => (setMonths(period.retentionMonths ?? undefined), setEditing(period))} />}]
            : []),
        ]}
      />
      {mayManage && (
        <EditDialog
          title={editing ? `${CIMA_SOURCE_LABEL[editing.measure]}: how long files are kept` : ''}
          isOpen={editing !== null}
          onClose={close}
          // The number commits when the field loses focus, so Save stays enabled; with nothing changed it just closes.
          onSave={() =>
            editing === null || months === undefined || months === editing.retentionMonths
              ? close()
              : save.run(() => setRetentionAction(keys[editing.measure], entityId, {measure: editing.measure, retentionMonths: months}), close)
          }
          isSaving={save.isPending}
          error={save.error}>
          <NumberInput label="Months after the evidence expires" description={`A whole number from 1 to ${RETENTION_MONTHS_MAX}. Take it from your own policy or legal advice.`} value={months} onChange={(value) => setMonths(value ?? undefined)} min={1} max={RETENTION_MONTHS_MAX} step={1} isRequired />
        </EditDialog>
      )}
    </PanelCard>
  );
}
