'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, CLAUSE_SOURCE, CLAUSE_STATUS, OBLIGATION_STATUS, cimaEntityRoute, type ClauseSource, type ClauseStatus} from '@/lib/constants';
import type {AgreementClause, AgreementHistoryEvent, AgreementObligation, AgreementVersion, CimaAgreementDetail, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {
  AGREEMENT_GAP_LABEL,
  CLAUSE_GAP_LABEL,
  CLAUSE_SOURCE_OPTIONS,
  CLAUSE_STATUS_OPTIONS,
  CONTRACT_CLAUSE_LABEL,
  OBLIGATION_STATUS_LABEL,
  RENEWAL_TYPE_LABEL,
  annualCost,
  clauseBadge,
  clauseDetail,
  contractHistoryChange,
  dateOrUnknown,
  noticePeriodText,
  reminderText,
  termsForm,
  termsInput,
  type TermsForm,
} from '@/lib/ui/cima-contracts';
import {UNKNOWN, gapCountText} from '@/lib/ui/cima-providers';
import {AUDIT_ACTION_LABEL, NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {addAgreementVersionAction, addObligationAction, approveClauseAction, recordClauseAction, updateAgreementAction, updateObligationAction} from '../../../../../actions';
import {KeyValueRows, PanelCard} from '../../../../../_components/Cards';
import {EditDialog} from '../../../../../_components/EditDialog';
import {FormError} from '../../../../../_components/FormError';
import {isoDate} from '../../../../../_components/iso-date';
import {useAction} from '../../../../../_components/use-action';
import {TermsFields} from '../TermsFields';

type Props = {
  entity: LegalEntity;
  agreement: CimaAgreementDetail;
  mayRecord: boolean;
  mayApprove: boolean;
  /** Who is looking: they never see Approve on a clause they recorded. */
  myUserId: string | null;
  people: PersonRef[];
  /** The provider's open arrangements, to cover. */
  arrangements: {id: string; name: string}[];
  keys: {agreement: string; version: string; obligation: string; record: Record<string, string>; approve: Record<string, string>; change: Record<string, string>; met: Record<string, string>};
};

type AgreementForm = {title: string; ownerId: string | null; arrangementIds: string[]};
type ClauseForm = {clause: AgreementClause; status: ClauseStatus | null; pageReference: string | null; evidence: string | null; source: ClauseSource};
type ObligationForm = {obligation: AgreementObligation | null; description: string; ownerId: string | null; dueOn: string | null};

const agreementForm = (agreement: CimaAgreementDetail): AgreementForm => ({title: agreement.title, ownerId: agreement.owner?.id ?? null, arrangementIds: agreement.arrangements.map((arrangement) => arrangement.id)});

/** Only what changed is sent, so an owner who has since left is kept when another field changes. */
function changedAgreement(form: AgreementForm, before: AgreementForm): Partial<AgreementForm> {
  return {
    ...(form.title !== before.title ? {title: form.title} : {}),
    ...(form.ownerId !== before.ownerId ? {ownerId: form.ownerId} : {}),
    ...([...form.arrangementIds].sort().join() !== [...before.arrangementIds].sort().join() ? {arrangementIds: form.arrangementIds} : {}),
  };
}

function changedObligation(form: ObligationForm, before: AgreementObligation) {
  return {
    ...(form.description !== before.description ? {description: form.description} : {}),
    ...(form.ownerId !== (before.owner?.id ?? null) ? {ownerId: form.ownerId} : {}),
    ...(form.dueOn !== before.dueOn && form.dueOn ? {dueOn: form.dueOn} : {}),
  };
}

/** Who read the clause as the dialog opens: the AI, if it was the AI's reading, else the person recording it. */
const readerOf = (clause: AgreementClause): ClauseSource => (clause.source === CLAUSE_SOURCE.ai ? CLAUSE_SOURCE.ai : CLAUSE_SOURCE.person);

/** Only what changed is sent. A new reader goes with the status chosen for them: a person's own reading of an AI's clause needs both. */
function changedClause(form: ClauseForm) {
  const {clause} = form;
  const isNewReader = form.source !== readerOf(clause);
  return {
    ...(form.status && (form.status !== clause.status || isNewReader) ? {status: form.status} : {}),
    ...(form.pageReference !== clause.pageReference ? {pageReference: form.pageReference} : {}),
    ...(form.evidence !== clause.evidence ? {evidence: form.evidence} : {}),
    ...(isNewReader ? {source: form.source} : {}),
  };
}

/** "Read by Casey Contributor", "An AI's reading, waiting for approval", or nothing yet. */
function readerText(clause: AgreementClause): string {
  if (clause.status === CLAUSE_STATUS.pending) return NOT_SET;
  if (clause.isVerified) return clause.reviewer ?? NOT_SET;
  return clause.source === CLAUSE_SOURCE.ai ? 'An AI’s reading, not approved yet' : `Recorded by ${clause.recordedBy ?? 'a script'}, not approved yet`;
}

/**
 * [98] One agreement: when notice must be given and what is missing come first; then the current version's clause
 * checklist, the obligations, the terms, the earlier versions (their reviews kept as they were) and the history.
 * Recording a new version is the one primary action; recording and approving a clause and the obligation changes are per row.
 */
export function AgreementView({entity, agreement, mayRecord, mayApprove, myUserId, people, arrangements, keys}: Props) {
  const [editingAgreement, setEditingAgreement] = useState<AgreementForm | null>(null);
  const [newTerms, setNewTerms] = useState<TermsForm | null>(null);
  const [recording, setRecording] = useState<ClauseForm | null>(null);
  const [editingObligation, setEditingObligation] = useState<ObligationForm | null>(null);
  const [meeting, setMeeting] = useState<{obligation: AgreementObligation; metOn: string | null} | null>(null);
  const saveAgreement = useAction();
  const saveVersion = useAction();
  const saveClause = useAction();
  const approve = useAction();
  const saveObligation = useAction();
  const meet = useAction();
  const current = agreement.current;
  const earlier = agreement.versions.filter((version) => version.id !== current.id);
  const nameOf = new Map([...(agreement.owner ? [[agreement.owner.id, agreement.owner.name] as const] : []), ...people.map((person) => [person.id, person.name] as const)]);
  const clauseName = new Map(agreement.versions.flatMap((version) => version.clauses.map((clause) => [clause.id, `${CONTRACT_CLAUSE_LABEL[clause.clause]} (version ${version.number})`] as const)));
  const obligationName = new Map(agreement.obligations.map((obligation) => [obligation.id, obligation.description] as const));
  const coverable = [...agreement.arrangements.map(({id, service}) => ({id, name: service})), ...arrangements.filter((choice) => !agreement.arrangements.some((linked) => linked.id === choice.id))];

  const mayApproveClause = (clause: AgreementClause) => mayApprove && clause.status !== CLAUSE_STATUS.pending && !clause.isVerified && clause.recordedByUserId !== myUserId;
  const saveObligationForm = () => {
    if (!editingObligation) return;
    const {obligation, description, ownerId, dueOn} = editingObligation;
    const done = () => setEditingObligation(null);
    saveObligation.run(
      () =>
        obligation
          ? updateObligationAction(keys.change[obligation.id], entity.id, obligation.id, changedObligation(editingObligation, obligation))
          : addObligationAction(keys.obligation, entity.id, agreement.id, {description, ownerId, dueOn: dueOn ?? undefined}),
      done,
    );
  };

  const clauseColumns = (isCurrent: boolean) => [
    {key: 'clause', header: 'Clause', renderCell: (row: AgreementClause) => <Text weight="semibold">{CONTRACT_CLAUSE_LABEL[row.clause]}</Text>},
    {key: 'status', header: 'In the contract', renderCell: (row: AgreementClause) => <Badge {...clauseBadge(row)} />},
    {key: 'detail', header: 'Page and evidence', renderCell: (row: AgreementClause) => clauseDetail(row)},
    {key: 'reviewer', header: 'Reviewer', renderCell: (row: AgreementClause) => readerText(row)},
    {key: 'gap', header: 'Missing', renderCell: (row: AgreementClause) => (row.gap ? <Text color="secondary">{CLAUSE_GAP_LABEL[row.gap]}</Text> : <Text color="secondary">{gapCountText(0)}</Text>)},
    ...(isCurrent && (mayRecord || mayApprove)
      ? [
          {
            key: 'actions',
            header: '',
            renderCell: (row: AgreementClause) => (
              <HStack justify="end" gap={1}>
                {mayRecord && (
                  <Button
                    label={`Record ${CONTRACT_CLAUSE_LABEL[row.clause]}`}
                    variant="ghost"
                    size="sm"
                    onClick={() => (saveClause.clearError(), setRecording({clause: row, status: row.status === CLAUSE_STATUS.pending ? null : row.status, pageReference: row.pageReference, evidence: row.evidence, source: readerOf(row)}))}
                  />
                )}
                {mayApproveClause(row) && (
                  <Button label={`Approve ${CONTRACT_CLAUSE_LABEL[row.clause]}`} variant="secondary" size="sm" isDisabled={approve.isPending} onClick={() => approve.run(() => approveClauseAction(keys.approve[row.id], entity.id, row.id))} />
                )}
              </HStack>
            ),
          },
        ]
      : []),
  ];

  return (
    <VStack gap={6}>
      <HStack>
        <Link href={cimaEntityRoute(entity.id, CIMA_TAB.contracts)}>All contracts</Link>
      </HStack>
      <Card padding={5}>
        <HStack gap={4} hAlign="between" vAlign="center" wrap="wrap">
          <VStack gap={2}>
            <Heading level={2}>
              {agreement.noticeDeadline
                ? `${agreement.isNoticeDeadlinePassed ? 'Notice deadline passed' : 'Notice deadline'}: ${formatDate(agreement.noticeDeadline)}`
                : 'Notice deadline unknown: add the end date and notice period'}
            </Heading>
            <Text color="secondary">
              {[
                `${agreement.title} with ${agreement.providerName}, version ${current.number}.`,
                agreement.reminders.length > 0 && !agreement.isNoticeDeadlinePassed ? `Reminders: ${agreement.reminders.map(reminderText).join(', ')}.` : null,
                agreement.gaps.length > 0 ? `Missing: ${agreement.gaps.map((gap) => AGREEMENT_GAP_LABEL[gap]).join(', ')}.` : `${gapCountText(0)}.`,
              ]
                .filter(Boolean)
                .join(' ')}
            </Text>
          </VStack>
          {mayRecord && <Button label="Record a new version" variant="primary" onClick={() => (saveVersion.clearError(), setNewTerms(termsForm(current)))} />}
        </HStack>
      </Card>
      <FormError error={approve.error} />

      <PanelCard title={`Clauses in version ${current.number}`} subtitle="Each clause the contract should hold. An AI’s reading, and audit and regulator access marked not applicable, count only once a person other than their recorder approves them." isFlush>
        <Table aria-label={`Clauses in version ${current.number}`} data={current.clauses} idKey="id" columns={clauseColumns(true)} />
      </PanelCard>

      <PanelCard
        title="Obligations"
        subtitle="What the agreement requires and by when, each with an owner. Once met, an obligation is closed."
        action={mayRecord && <Button label="Add obligation" variant="secondary" onClick={() => (saveObligation.clearError(), setEditingObligation({obligation: null, description: '', ownerId: null, dueOn: null}))} />}
        isFlush>
        <Table
          aria-label="Obligations"
          data={agreement.obligations}
          idKey="id"
          emptyState={<EmptyState title="No obligations yet" description="Add what the provider or the entity must do under the agreement, such as an annual assurance report." isCompact />}
          columns={[
            {key: 'description', header: 'Obligation', renderCell: (row: AgreementObligation) => row.description},
            {key: 'owner', header: 'Owner', renderCell: (row: AgreementObligation) => row.owner?.name ?? 'No owner'},
            {key: 'dueOn', header: 'Due', renderCell: (row: AgreementObligation) => formatDate(row.dueOn)},
            {
              key: 'status',
              header: 'Status',
              renderCell: (row: AgreementObligation) =>
                row.isOverdue ? (
                  <Badge label="Overdue" variant="error" />
                ) : (
                  <Text color="secondary">{row.metOn ? `${OBLIGATION_STATUS_LABEL[row.status]} ${formatDate(row.metOn)}` : OBLIGATION_STATUS_LABEL[row.status]}</Text>
                ),
            },
            ...(mayRecord
              ? [
                  {
                    key: 'actions',
                    header: '',
                    renderCell: (row: AgreementObligation) =>
                      row.status === OBLIGATION_STATUS.open && (
                        <HStack justify="end" gap={1}>
                          <Button
                            label={`Change ${row.description}`}
                            variant="ghost"
                            size="sm"
                            onClick={() => (saveObligation.clearError(), setEditingObligation({obligation: row, description: row.description, ownerId: row.owner?.id ?? null, dueOn: row.dueOn}))}
                          />
                          <Button label={`Mark ${row.description} met`} variant="ghost" size="sm" onClick={() => (meet.clearError(), setMeeting({obligation: row, metOn: null}))} />
                        </HStack>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </PanelCard>

      <PanelCard title="Agreement" subtitle="The current version’s terms. A new version keeps the earlier one and its review." action={mayRecord && <Button label="Change agreement" variant="secondary" onClick={() => (saveAgreement.clearError(), setEditingAgreement(agreementForm(agreement)))} />}>
        <KeyValueRows
          rows={[
            {label: 'Provider', value: agreement.providerName},
            {label: 'Accountable owner', value: agreement.owner?.name ?? 'No accountable owner'},
            {label: 'Arrangements it covers', value: agreement.arrangements.length ? agreement.arrangements.map((arrangement) => arrangement.service).join(', ') : NOT_SET},
            {label: 'Reference', value: current.reference ?? NOT_SET},
            {label: 'Starts', value: dateOrUnknown(current.startsOn)},
            {label: 'Ends or renews', value: dateOrUnknown(current.endsOn)},
            {label: 'Renewal', value: current.renewalType ? RENEWAL_TYPE_LABEL[current.renewalType] : UNKNOWN},
            {label: 'Notice period', value: noticePeriodText(current.noticePeriodDays)},
            {label: 'Annual cost', value: annualCost(current.annualCostCents, current.currency)},
          ]}
        />
      </PanelCard>

      {earlier.map((version: AgreementVersion) => (
        <PanelCard
          key={version.id}
          title={`Version ${version.number} (earlier)`}
          subtitle={`Recorded by ${version.createdBy} on ${formatDate(version.createdAt.slice(0, 10))}. Ends ${dateOrUnknown(version.endsOn)}, notice ${noticePeriodText(version.noticePeriodDays)}, ${annualCost(version.annualCostCents, version.currency)}. Its review is kept as it was.`}
          isFlush>
          <Table aria-label={`Clauses in version ${version.number}`} data={version.clauses} idKey="id" columns={clauseColumns(false)} />
        </PanelCard>
      ))}

      <PanelCard title="History" subtitle="Every change to the agreement, its clauses and obligations, newest first, from what to what. Free text is named, not quoted." isFlush>
        <Table
          aria-label="History"
          data={agreement.history}
          idKey="id"
          emptyState={<EmptyState title="No changes yet" isCompact />}
          columns={[
            {key: 'when', header: 'When', renderCell: (row: AgreementHistoryEvent) => formatDate(row.occurredAt.slice(0, 10))},
            {key: 'who', header: 'Who', renderCell: (row: AgreementHistoryEvent) => row.actor},
            {
              key: 'what',
              header: 'What',
              renderCell: (row: AgreementHistoryEvent) => {
                const subject = (row.clauseId && clauseName.get(row.clauseId)) || (row.obligationId && obligationName.get(row.obligationId)) || agreement.title;
                const change = contractHistoryChange(row, nameOf);
                return [AUDIT_ACTION_LABEL[row.action], subject, change && `: ${change}`].filter(Boolean).join(' ');
              },
            },
          ]}
        />
      </PanelCard>

      <EditDialog
        title="Record a new version"
        subtitle={agreement.title}
        isOpen={newTerms !== null}
        onClose={() => setNewTerms(null)}
        onSave={() => newTerms && saveVersion.run(() => addAgreementVersionAction(keys.version, entity.id, agreement.id, termsInput(newTerms, termsForm(current))), () => setNewTerms(null))}
        isSaving={saveVersion.isPending}
        error={saveVersion.error}
        saveLabel="Record version">
        <Text color="secondary" display="block">
          For an amendment or a renewal. Version {current.number} and its clause review stay as they are; the new version’s clauses start not reviewed.
        </Text>
        {newTerms && <TermsFields values={newTerms} onChange={setNewTerms} />}
      </EditDialog>
      <EditDialog
        title="Change agreement"
        subtitle={agreement.title}
        isOpen={editingAgreement !== null}
        onClose={() => setEditingAgreement(null)}
        onSave={() => editingAgreement && saveAgreement.run(() => updateAgreementAction(keys.agreement, entity.id, agreement.id, changedAgreement(editingAgreement, agreementForm(agreement))), () => setEditingAgreement(null))}
        isSaving={saveAgreement.isPending}
        error={saveAgreement.error}
        saveLabel="Save agreement"
        isSaveDisabled={!editingAgreement?.title.trim()}>
        {editingAgreement && (
          <>
            <TextInput label="Title" value={editingAgreement.title} onChange={(title) => setEditingAgreement({...editingAgreement, title})} isRequired />
            <Selector
              label="Accountable owner"
              options={people.map((person) => ({value: person.id, label: person.name}))}
              value={editingAgreement.ownerId}
              onChange={(ownerId) => setEditingAgreement({...editingAgreement, ownerId: ownerId ?? null})}
              placeholder="Nobody yet"
              hasSearch
              hasClear
              isOptional
            />
            <MultiSelector
              label="Arrangements it covers"
              options={coverable.map((choice) => ({value: choice.id, label: choice.name}))}
              value={editingAgreement.arrangementIds}
              onChange={(arrangementIds) => setEditingAgreement({...editingAgreement, arrangementIds})}
              triggerDisplay="labels"
              placeholder="None"
              emptyText="The provider has no open arrangements"
              isOptional
            />
          </>
        )}
      </EditDialog>
      <EditDialog
        title={recording ? `Record ${CONTRACT_CLAUSE_LABEL[recording.clause.clause]}` : ''}
        subtitle={`${agreement.title}, version ${current.number}`}
        isOpen={recording !== null}
        onClose={() => setRecording(null)}
        onSave={() =>
          recording &&
          saveClause.run(
            () => recordClauseAction(keys.record[recording.clause.id], entity.id, recording.clause.id, changedClause(recording)),
            () => setRecording(null),
          )
        }
        isSaving={saveClause.isPending}
        error={saveClause.error}
        saveLabel="Record clause"
        isSaveDisabled={!recording?.status}>
        {recording && (
          <>
            <Selector label="In the contract" options={CLAUSE_STATUS_OPTIONS} value={recording.status ?? undefined} onChange={(status) => setRecording({...recording, status: status as ClauseStatus})} isRequired />
            <TextInput label="Page reference" description="Such as Clause 18.2, page 14." value={recording.pageReference ?? ''} onChange={(value) => setRecording({...recording, pageReference: value || null})} isOptional />
            <TextArea label="Evidence" description="Where the signed contract or the reading is kept." value={recording.evidence ?? ''} onChange={(value) => setRecording({...recording, evidence: value || null})} isOptional />
            <Selector
              label="Read by"
              description={recording.clause.source === CLAUSE_SOURCE.ai ? 'An AI read this clause. To record your own reading, read the contract and choose its status again.' : undefined}
              options={CLAUSE_SOURCE_OPTIONS}
              value={recording.source}
              onChange={(value) => {
                const source = (value as ClauseSource | null) ?? CLAUSE_SOURCE.person;
                const isOwnReadingOfAi = source === CLAUSE_SOURCE.person && recording.clause.source === CLAUSE_SOURCE.ai;
                setRecording({...recording, source, status: isOwnReadingOfAi ? null : recording.status});
              }}
              isRequired
            />
          </>
        )}
      </EditDialog>
      <EditDialog
        title={editingObligation?.obligation ? 'Change obligation' : 'Add obligation'}
        subtitle={agreement.title}
        isOpen={editingObligation !== null}
        onClose={() => setEditingObligation(null)}
        onSave={saveObligationForm}
        isSaving={saveObligation.isPending}
        error={saveObligation.error}
        saveLabel={editingObligation?.obligation ? 'Save obligation' : 'Add obligation'}
        isSaveDisabled={!editingObligation?.description.trim() || !editingObligation.ownerId || !editingObligation.dueOn}>
        {editingObligation && (
          <>
            <TextArea label="Obligation" description="What must be done, such as Northwind sends its annual assurance report." value={editingObligation.description} onChange={(description) => setEditingObligation({...editingObligation, description})} isRequired />
            <Selector
              label="Owner"
              options={people.map((person) => ({value: person.id, label: person.name}))}
              value={editingObligation.ownerId ?? undefined}
              onChange={(ownerId) => setEditingObligation({...editingObligation, ownerId})}
              emptyText="Add people in Settings › People first"
              hasSearch
              isRequired
            />
            <DateInput
              label="Due"
              description={editingObligation.obligation?.isOverdue && !mayApprove ? 'It is overdue: only the compliance owner or an Admin can move it to a later date.' : undefined}
              value={isoDate(editingObligation.dueOn ?? '')}
              onChange={(dueOn) => setEditingObligation({...editingObligation, dueOn: dueOn ?? null})}
              isRequired
            />
          </>
        )}
      </EditDialog>
      <EditDialog
        title={meeting ? `Mark ${meeting.obligation.description} met` : ''}
        subtitle={agreement.title}
        isOpen={meeting !== null}
        onClose={() => setMeeting(null)}
        onSave={() =>
          meeting && meet.run(() => updateObligationAction(keys.met[meeting.obligation.id], entity.id, meeting.obligation.id, {status: OBLIGATION_STATUS.met, ...(meeting.metOn ? {metOn: meeting.metOn} : {})}), () => setMeeting(null))
        }
        isSaving={meet.isPending}
        error={meet.error}
        saveLabel="Mark met">
        {meeting && (
          <>
            <Text color="secondary" display="block">
              A met obligation is closed: it can no longer be changed.
            </Text>
            <DateInput label="Met on" description="Today when left empty." value={isoDate(meeting.metOn ?? '')} onChange={(metOn) => setMeeting({...meeting, metOn: metOn ?? null})} hasClear isOptional />
          </>
        )}
      </EditDialog>
    </VStack>
  );
}
