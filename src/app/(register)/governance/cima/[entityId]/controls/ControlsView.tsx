'use client';

import {useMemo, useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Divider} from '@astryxdesign/core/Divider';
import {Drawer} from '@astryxdesign/core/Drawer';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {APPLICABILITY, CIMA_SOURCE, CONTROL_STATUSES, EVIDENCE_TAB_PARAM, PACK_STATUS, cimaEvidenceItemRoute, type Applicability, type ControlStatus} from '@/lib/constants';
import type {ControlPack, EntityControl, EntityControls, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {
  APPLICABILITY_LABEL,
  APPLICABILITY_OPTIONS,
  CIMA_SOURCE_LABEL,
  CONTROL_STATUS_LABEL,
  CONTROL_STATUS_TONE,
  COVERAGE_LABEL,
  DRAFT_WATERMARK,
  PACK_CHANGE_LABEL,
  PACK_STATUS_LABEL,
  cadenceLine,
  clauseLabel,
  migrationLine,
  readinessFigure,
  readinessLine,
} from '@/lib/ui/cima';
import {linkedEvidenceTag} from '@/lib/ui/cima-evidence';
import {NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {approveEntityControlAction, loadControlPackAction, publishControlPackAction, reviewControlPackAction, updateEntityControlAction} from '../../../../actions';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {useAction} from '../../../../_components/use-action';

type Props = {
  entity: LegalEntity;
  view: EntityControls;
  /** Record applicability and owners: the compliance owner, a contributor or an Admin. */
  mayRecord: boolean;
  /** Approve a not-applicable rationale: the compliance owner, an independent reviewer or an Admin. */
  mayApprove: boolean;
  /** Load, review and publish packs: the compliance owner or an Admin. */
  mayManage: boolean;
  /** The people with a role on the entity, who can own a control. */
  owners: PersonRef[];
  /** The signed-in person: they never see the approve action on a rationale they decided. */
  userId: string | null;
  /** `proposals`: [105] a load and a review key for each preview pack. */
  keys: {load: string; review: string; publish: string; change: Record<string, string>; approve: Record<string, string>; proposals: Record<string, {load: string; review: string}>};
};

type Available = EntityControls['available'][number];
type ChangeRow = ControlPack['changes'][number];

const ANY = 'any';
const SOURCE_FILTERS = [{value: ANY, label: 'Any source'}, ...Object.values(CIMA_SOURCE).map((value) => ({value, label: CIMA_SOURCE_LABEL[value]}))];
const STATUS_FILTERS = [{value: ANY, label: 'Any status'}, ...CONTROL_STATUSES.map((status) => ({value: status, label: CONTROL_STATUS_LABEL[status]}))];
const day = (timestamp: string | null) => (timestamp ? formatDate(timestamp.slice(0, 10)) : NOT_SET);

function StatusCell({status}: {status: ControlStatus}) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={CONTROL_STATUS_TONE[status]} label={CONTROL_STATUS_LABEL[status]} />
      <Text>{CONTROL_STATUS_LABEL[status]}</Text>
    </HStack>
  );
}

/** Whether a control matches the search words: its reference, heading or clause text. */
function matches(control: EntityControl, query: string): boolean {
  const words = query.toLowerCase().trim();
  return !words || [control.controlRef, control.clauseHeading, control.clauseText].some((text) => text.toLowerCase().includes(words));
}

/**
 * [94] Controls (Figma 35:5330 / 35:5090, "Control gaps"): the pack and the one thing it needs next come first, then
 * every control with its source and status, filtered and searched, each opening its source clause and its evidence.
 * Colour means state; [105] each preview pack (the October 2026 proposals, F13) has its own panel under a draft
 * watermark, is never counted and never published.
 */
export function ControlsView({entity, view, mayRecord, mayApprove, mayManage, owners, userId, keys}: Props) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string>(ANY);
  const [source, setSource] = useState<string>(ANY);
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = useMemo(
    () => view.controls.filter((control) => matches(control, query) && (status === ANY || control.status === status) && (source === ANY || control.sourceId.startsWith(source))),
    [view.controls, query, status, source],
  );
  const open = view.controls.find((control) => control.id === openId) ?? null;
  const isFiltered = query !== '' || status !== ANY || source !== ANY;
  const inForce = view.controls.filter((control) => !control.isPreview);
  const proposals = view.available.filter((available) => available.isPreview && !available.isExcluded);
  const active = view.packs.find((pack) => pack.status === PACK_STATUS.active);
  const table = (label: string, all: EntityControl[]) => (
    <ControlsTable label={label} controls={shown.filter((control) => all.includes(control))} isFiltered={isFiltered} onOpen={setOpenId} />
  );

  return (
    <VStack gap={6}>
      <PackPanel entity={entity} view={view} mayManage={mayManage} keys={keys} />
      {active && active.changes.length > 0 && <ChangeReport pack={active} />}
      {view.controls.length > 0 && (
        <HStack gap={3} wrap="wrap">
          <TextInput label="Search controls" isLabelHidden type="search" placeholder="Search by clause, heading or words" value={query} onChange={setQuery} />
          <Selector label="Status" isLabelHidden options={STATUS_FILTERS} value={status} onChange={(value) => setStatus(value ?? ANY)} />
          <Selector label="Source" isLabelHidden options={SOURCE_FILTERS} value={source} onChange={(value) => setSource(value ?? ANY)} />
        </HStack>
      )}
      {inForce.length > 0 && (
        <PanelCard title="Controls" subtitle={`${shown.filter((control) => !control.isPreview).length} of ${inForce.length} · readiness ${readinessFigure(view.readiness)}: ${readinessLine(view.readiness)}`} isFlush>
          {table('Controls', inForce)}
        </PanelCard>
      )}
      {proposals.map((proposal) => {
        const pack = view.packs.find((row) => row.packKey === proposal.key && row.isPreview);
        const controls = view.controls.filter((control) => control.packId === pack?.id);
        return (
          <ProposalPanel key={proposal.key} entityId={entity.id} proposal={proposal} pack={pack} count={controls.length} mayManage={mayManage} keys={keys.proposals[proposal.key]}>
            {controls.length > 0 && table(`${proposal.title}: controls`, controls)}
          </ProposalPanel>
        );
      })}
      {open && (
        <ControlDrawer
          key={open.id}
          entityId={entity.id}
          control={open}
          mayRecord={mayRecord}
          mayApprove={mayApprove}
          userId={userId}
          owners={owners}
          changeKey={keys.change[open.id]}
          approveKey={keys.approve[open.id]}
          onClose={() => setOpenId(null)}
        />
      )}
    </VStack>
  );
}

/** Controls in rows, each opening its drawer: the in-force version and a draft preview each get one. */
function ControlsTable({label, controls, isFiltered, onOpen}: {label: string; controls: EntityControl[]; isFiltered: boolean; onOpen: (id: string) => void}) {
  return (
    <Table
      aria-label={label}
      data={controls}
      idKey="id"
      emptyState={<EmptyState title={isFiltered ? 'No control matches these filters' : 'No controls'} isCompact />}
      columns={[
        {
          key: 'control',
          header: 'Control',
          width: proportional(3, {minWidth: 200}),
          renderCell: (control: EntityControl) => (
            <VStack gap={0.5}>
              <Link href={`?control=${encodeURIComponent(control.id)}`} onClick={(event) => (event.preventDefault(), onOpen(control.id))}>
                {`${clauseLabel(control)} · ${control.clauseHeading}`}
              </Link>
              <Text type="supporting" color="secondary">
                {control.controlRef}
              </Text>
            </VStack>
          ),
        },
        {key: 'source', header: 'Source', renderCell: (control: EntityControl) => `${control.docTitle}, ${control.docVersion}`},
        {key: 'owner', header: 'Owner', renderCell: (control: EntityControl) => control.owner?.name ?? NOT_SET},
        {key: 'status', header: 'Status', renderCell: (control: EntityControl) => <StatusCell status={control.status} />},
      ]}
    />
  );
}

/** The pack: what it is, who reviewed and published it, its change report, and the one step it needs next. */
function PackPanel({entity, view, mayManage, keys}: Pick<Props, 'entity' | 'view' | 'mayManage' | 'keys'>) {
  const [isReviewing, setReviewing] = useState(false);
  const [isPublishing, setPublishing] = useState(false);
  const [markApplicable, setMarkApplicable] = useState(true);
  const load = useAction();
  const publish = useAction();
  const available = view.available.find((pack) => !pack.isPreview);
  const latest: ControlPack | undefined = view.packs.find((pack) => pack.packKey === available?.key && !pack.isPreview);
  const active = view.packs.find((pack) => pack.status === PACK_STATUS.active);
  const canLoad = mayManage && available && !available.isExcluded && (available.loadedVersion ?? 0) < available.version;

  if (available?.isExcluded) {
    return (
      <PanelCard title={available.title} subtitle="Does not apply to this entity's licence">
        <Text color="secondary">{available.exclusionNote}</Text>
      </PanelCard>
    );
  }
  if (!latest) {
    return (
      <PanelCard title="No control pack yet" subtitle="Nothing is applied because an entity is in Cayman: someone who manages the entity loads a pack, reviews its source mapping, then publishes it.">
        <FormError error={load.error} />
        {canLoad ? (
          <HStack>
            <Button label={`Load ${available.title}`} variant="primary" isLoading={load.isPending} onClick={() => load.run(() => loadControlPackAction(keys.load, entity.id, available.key))} />
          </HStack>
        ) : (
          <Text color="secondary">Only the compliance owner or an Admin can load a pack.</Text>
        )}
      </PanelCard>
    );
  }
  const action =
    mayManage && latest.status === PACK_STATUS.unreviewed ? (
      <Button label="Review source mapping" variant="primary" onClick={() => setReviewing(true)} />
    ) : mayManage && latest.status === PACK_STATUS.reviewed ? (
      <Button label={`Publish version ${latest.version}`} variant="primary" onClick={() => (publish.clearError(), setPublishing(true))} />
    ) : (
      canLoad && <Button label={`Load version ${available.version}`} variant="secondary" isLoading={load.isPending} onClick={() => load.run(() => loadControlPackAction(keys.load, entity.id, available.key))} />
    );
  return (
    <PanelCard title={latest.title} subtitle={`Version ${latest.version} · ${PACK_STATUS_LABEL[latest.status]}`} action={action}>
      <VStack gap={3}>
        {latest.status === PACK_STATUS.unreviewed && (
          <Banner status="warning" title="Not active until reviewed" description="The source mapping was drafted by the AI build. A compliance owner or an Admin checks each clause's mapping, then publishes the version." collapsible={false} />
        )}
        <FormError error={load.error} />
        <MetadataList>
          <MetadataListItem label="Source mapping">{latest.reviewedByName ? `Reviewed by ${latest.reviewedByName} on ${day(latest.reviewedAt)}` : 'Not reviewed'}</MetadataListItem>
          {latest.reviewNote && <MetadataListItem label="Review note">{latest.reviewNote}</MetadataListItem>}
          <MetadataListItem label="Published">{latest.publishedByName ? `By ${latest.publishedByName} on ${day(latest.publishedAt)}` : 'Not published'}</MetadataListItem>
          {active?.changeSummary && <MetadataListItem label="Changes in this version">{active.changeSummary}</MetadataListItem>}
          {active && active.id !== latest.id && !latest.isPreview && <MetadataListItem label="Active version">{`Version ${active.version}, until version ${latest.version} is published`}</MetadataListItem>}
        </MetadataList>
      </VStack>
      <ReviewDialog entityId={entity.id} pack={latest} reviewKey={keys.review} isOpen={isReviewing} onClose={() => setReviewing(false)} />
      <EditDialog
        title={`Publish version ${latest.version}`}
        subtitle={latest.title}
        isOpen={isPublishing}
        onClose={() => setPublishing(false)}
        onSave={() => publish.run(() => publishControlPackAction(keys.publish, entity.id, latest.id, markApplicable), () => setPublishing(false))}
        isSaving={publish.isPending}
        error={publish.error}
        saveLabel="Publish">
        <Text color="secondary" display="block">
          It becomes the active version and counts in readiness. A version it replaces is kept, with a report of what changed.
        </Text>
        <CheckboxInput
          label="Mark every control that asks for something as applicable"
          description="Only controls nobody has decided on yet. You can still mark any of them as not applicable, with a rationale."
          value={markApplicable}
          onChange={setMarkApplicable}
        />
      </EditDialog>
    </PanelCard>
  );
}

/** Reviews a loaded version's source mapping with a note of what was checked; the reviewer's name and the date are kept. */
function ReviewDialog({entityId, pack, reviewKey, isOpen, onClose}: {entityId: string; pack: ControlPack; reviewKey: string; isOpen: boolean; onClose: () => void}) {
  const [note, setNote] = useState('');
  const review = useAction();
  return (
    <EditDialog
      title="Review source mapping"
      subtitle={`${pack.title}, version ${pack.version}`}
      isOpen={isOpen}
      onClose={() => (review.clearError(), onClose())}
      onSave={() => review.run(() => reviewControlPackAction(reviewKey, entityId, pack.id, note.trim()), onClose)}
      isSaving={review.isPending}
      error={review.error}
      saveLabel="Mark as reviewed"
      isSaveDisabled={note.trim() === ''}>
      <Text color="secondary" display="block">
        Check each control&apos;s clause, classification, feature, cadence and evidence against the source documents. Your name and today&apos;s date are kept with the version.
      </Text>
      <TextArea label="What you checked" value={note} onChange={setNote} isRequired />
    </EditDialog>
  );
}

/** [105] T13: the active version's change report, with what publishing did to the entity's decision on each control. */
function ChangeReport({pack}: {pack: ControlPack}) {
  return (
    <PanelCard title={`Change report: version ${pack.version}`} subtitle={`${pack.changeSummary ?? ''}, published ${day(pack.publishedAt)}`} isFlush>
      <Table
        aria-label={`Change report: version ${pack.version}`}
        data={pack.changes}
        idKey="controlRef"
        columns={[
          {key: 'controlRef', header: 'Control', width: proportional(2, {minWidth: 160}), renderCell: (row: ChangeRow) => row.controlRef},
          {key: 'kind', header: 'Change', renderCell: (row: ChangeRow) => PACK_CHANGE_LABEL[row.change]},
          {key: 'decision', header: 'Your decision', width: proportional(3, {minWidth: 200}), renderCell: (row: ChangeRow) => migrationLine(row)},
        ]}
      />
    </PanelCard>
  );
}

type ProposalProps = {
  entityId: string;
  proposal: Available;
  pack: ControlPack | undefined;
  count: number;
  mayManage: boolean;
  keys: {load: string; review: string};
  children: React.ReactNode;
};

/**
 * [105] A preview pack (F13): the draft watermark first, then the one step it needs next (load, then review), then its
 * proposed controls. It is never published: a reviewed, in-force version of the final text is a new version of its own.
 */
function ProposalPanel({entityId, proposal, pack, count, mayManage, keys, children}: ProposalProps) {
  const [isReviewing, setReviewing] = useState(false);
  const load = useAction();
  const action = !mayManage ? null : !pack ? (
    <Button label={`Load ${proposal.title}`} variant="secondary" isLoading={load.isPending} onClick={() => load.run(() => loadControlPackAction(keys.load, entityId, proposal.key))} />
  ) : (
    pack.status === PACK_STATUS.unreviewed && <Button label="Review source mapping" variant="secondary" onClick={() => setReviewing(true)} />
  );
  return (
    <PanelCard title={proposal.title} subtitle={pack ? `Version ${pack.version} · ${PACK_STATUS_LABEL[pack.status]} · ${count} proposed controls` : 'Not loaded'} action={action} isFlush>
      <VStack gap={3}>
        <VStack paddingInline={5} gap={3}>
          <Banner status="warning" title={DRAFT_WATERMARK.title} description={DRAFT_WATERMARK.description} collapsible={false} />
          <FormError error={load.error} />
          {!pack && !mayManage && <Text color="secondary">Only the compliance owner or an Admin can load a proposal.</Text>}
          {pack?.reviewedByName && <Text color="secondary">{`Source mapping reviewed by ${pack.reviewedByName} on ${day(pack.reviewedAt)}: ${pack.reviewNote ?? ''}`}</Text>}
        </VStack>
        {children}
      </VStack>
      {pack && <ReviewDialog entityId={entityId} pack={pack} reviewKey={keys.review} isOpen={isReviewing} onClose={() => setReviewing(false)} />}
    </PanelCard>
  );
}

type DrawerProps = {
  entityId: string;
  control: EntityControl;
  mayRecord: boolean;
  mayApprove: boolean;
  userId: string | null;
  owners: PersonRef[];
  changeKey: string;
  approveKey: string;
  onClose: () => void;
};

/** One control: its status, the source clause as written, its mapping and evidence, then whether it applies and who owns it. */
function ControlDrawer({entityId, control, mayRecord, mayApprove, userId, owners, changeKey, approveKey, onClose}: DrawerProps) {
  const [isEditing, setEditing] = useState(false);
  const [applicability, setApplicability] = useState<Applicability>(control.applicability);
  const [rationale, setRationale] = useState(control.rationale ?? '');
  const [ownerId, setOwnerId] = useState<string | null>(control.owner?.id ?? null);
  const save = useAction();
  const approve = useAction();
  const needsRationale = applicability === APPLICABILITY.notApplicable && rationale.trim() === '';
  const mayApproveThis =
    mayApprove && control.applicability === APPLICABILITY.notApplicable && !control.isRationaleApproved && control.decidedByUserId !== null && control.decidedByUserId !== userId;
  // Only what changed is sent: setting an owner alone must not record an applicability decision.
  const isDecisionChanged = applicability !== control.applicability || (applicability === APPLICABILITY.notApplicable && rationale.trim() !== (control.rationale ?? ''));
  const isOwnerChanged = ownerId !== (control.owner?.id ?? null);
  const changes = {
    ...(isDecisionChanged ? {applicability, ...(applicability === APPLICABILITY.notApplicable ? {rationale: rationale.trim()} : {})} : {}),
    ...(isOwnerChanged ? {ownerUserId: ownerId} : {}),
  };

  return (
    <Drawer isOpen onOpenChange={(isOpen) => !isOpen && onClose()} label={`${clauseLabel(control)} ${control.clauseHeading}`} width={560} padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>{`${clauseLabel(control)} · ${control.clauseHeading}`}</Heading>
          <HStack gap={2} wrap="wrap" vAlign="center">
            <StatusCell status={control.status} />
            {control.isPreview && <Badge variant="warning" label="Draft preview" />}
          </HStack>
        </VStack>
        {control.isPreview && <Banner status="warning" title={DRAFT_WATERMARK.title} description={DRAFT_WATERMARK.description} collapsible={false} />}
        <FormError error={approve.error} />
        {(mayRecord || mayApproveThis) && (
          <HStack gap={2} wrap="wrap">
            {mayRecord && <Button label="Change applicability or owner" variant={mayApproveThis ? 'secondary' : 'primary'} onClick={() => (save.clearError(), setEditing(true))} />}
            {mayApproveThis && <Button label="Approve rationale" variant="primary" isLoading={approve.isPending} onClick={() => approve.run(() => approveEntityControlAction(approveKey, entityId, control.id))} />}
          </HStack>
        )}
        <Divider />
        <Heading level={3}>Source clause</Heading>
        <Text display="block" color={control.clauseText ? undefined : 'secondary'}>
          {control.clauseText || 'No clause is mapped: the final text and its commencement are not verified.'}
        </Text>
        <MetadataList>
          <MetadataListItem label="Document">
            <Link href={control.sourceUrl} target="_blank" rel="noreferrer">{`${control.docTitle}, ${control.docVersion}`}</Link>
          </MetadataListItem>
          <MetadataListItem label="Classification">{control.classification}</MetadataListItem>
          <MetadataListItem label="Retrieved">{control.retrievedOn ? formatDate(control.retrievedOn) : NOT_SET}</MetadataListItem>
          <MetadataListItem label="Effective date">{control.effectiveDate ? formatDate(control.effectiveDate) : 'Not confirmed'}</MetadataListItem>
          <MetadataListItem label="Control">{`${control.controlRef}, pack version ${control.packVersion}`}</MetadataListItem>
        </MetadataList>
        <Divider />
        <Heading level={3}>Evidence</Heading>
        {control.linkedEvidence.length === 0 ? (
          <Text color="secondary" display="block">
            No evidence recorded yet. Until there is, this control is a gap.
          </Text>
        ) : (
          <VStack gap={1}>
            {control.linkedEvidence.map((evidence) => (
              <HStack key={evidence.id} gap={2} vAlign="center" wrap="wrap">
                <StatusDot variant={linkedEvidenceTag(evidence).tone} label={linkedEvidenceTag(evidence).label} />
                <Link href={cimaEvidenceItemRoute(entityId, EVIDENCE_TAB_PARAM.evidence, evidence.id)}>{evidence.title}</Link>
                <Text color="secondary">{`${linkedEvidenceTag(evidence).label}, version ${evidence.version}, expires ${formatDate(evidence.expiresOn)}`}</Text>
              </HStack>
            ))}
          </VStack>
        )}
        {control.openFindings.length > 0 && (
          <VStack gap={1}>
            <Text weight="semibold">Open findings</Text>
            {control.openFindings.map((finding) => (
              <HStack key={finding.id} gap={2} vAlign="center">
                <StatusDot variant="error" label="Open finding" />
                <Link href={cimaEvidenceItemRoute(entityId, EVIDENCE_TAB_PARAM.finding, finding.id)}>{finding.title}</Link>
              </HStack>
            ))}
          </VStack>
        )}
        <MetadataList>
          <MetadataListItem label="Evidence asked for">{control.requiredEvidence}</MetadataListItem>
          <MetadataListItem label="How it is covered">{COVERAGE_LABEL[control.coverage]}</MetadataListItem>
          <MetadataListItem label="How often">{cadenceLine(control)}</MetadataListItem>
          <MetadataListItem label="Feature">{control.featureId}</MetadataListItem>
        </MetadataList>
        <Divider />
        <Heading level={3}>Applicability</Heading>
        <MetadataList>
          <MetadataListItem label="Applies">{APPLICABILITY_LABEL[control.applicability]}</MetadataListItem>
          {control.rationale && <MetadataListItem label="Rationale">{control.rationale}</MetadataListItem>}
          {control.decidedByName && <MetadataListItem label="Decided by">{control.decidedByName}</MetadataListItem>}
          {control.applicability === APPLICABILITY.notApplicable && (
            <MetadataListItem label="Rationale approved">{control.approvedByName ? `By ${control.approvedByName}` : 'Not yet: someone else must approve it'}</MetadataListItem>
          )}
          <MetadataListItem label="Owner">{control.owner?.name ?? NOT_SET}</MetadataListItem>
        </MetadataList>
      </VStack>
      <EditDialog
        title="Change applicability or owner"
        subtitle={`${clauseLabel(control)} · ${control.clauseHeading}`}
        isOpen={isEditing}
        onClose={() => setEditing(false)}
        onSave={() =>
          save.run(
            () => updateEntityControlAction(changeKey, entityId, control.id, changes),
            () => setEditing(false),
          )
        }
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Save"
        isSaveDisabled={needsRationale || (!isDecisionChanged && !isOwnerChanged)}>
        <Selector label="Does this control apply?" options={APPLICABILITY_OPTIONS} value={applicability} onChange={(value) => setApplicability((value as Applicability | null) ?? APPLICABILITY.pending)} isRequired />
        {applicability === APPLICABILITY.notApplicable && (
          <TextArea label="Rationale" description="Why it does not apply. It counts only once someone else approves it." value={rationale} onChange={setRationale} isRequired />
        )}
        <Selector
          label="Owner"
          options={owners.map((person) => ({value: person.id, label: person.name}))}
          value={ownerId}
          onChange={(value) => setOwnerId(value)}
          placeholder="Nobody yet"
          hasClear
          isOptional
        />
      </EditDialog>
    </Drawer>
  );
}
