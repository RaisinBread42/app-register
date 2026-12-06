'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {
  ARRANGEMENT_STATUS,
  CIMA_TAB,
  cimaEntityRoute,
  type ArrangementCriticality,
  type ArrangementStatus,
  type Materiality,
} from '@/lib/constants';
import type {AppRef, Arrangement, ArrangementInput, CimaProviderDetail, LegalEntity, PersonRef, ProviderHistoryEvent} from '@/lib/ui/api-client';
import {
  ARRANGEMENT_CRITICALITY_LABEL,
  ARRANGEMENT_CRITICALITY_OPTIONS,
  ARRANGEMENT_GAP_LABEL,
  ARRANGEMENT_STATUS_LABEL,
  ARRANGEMENT_STATUS_OPTIONS,
  COUNTRY_OPTIONS,
  CYBER_EXPOSURE_OPTIONS,
  DUE_DILIGENCE_LABEL,
  EMPTY_ARRANGEMENT,
  MATERIALITY_OPTIONS,
  UNKNOWN,
  arrangementForm,
  countryList,
  exposureChoice,
  exposureFromChoice,
  gapCountText,
  historyChange,
} from '@/lib/ui/cima-providers';
import {AUDIT_ACTION_LABEL, NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {createArrangementAction, linkProviderAppsAction, terminateArrangementAction, updateArrangementAction, updateProviderAction} from '../../../../../actions';
import {KeyValueRows, PanelCard} from '../../../../../_components/Cards';
import {EditDialog} from '../../../../../_components/EditDialog';
import {isoDate} from '../../../../../_components/iso-date';
import {useAction} from '../../../../../_components/use-action';
import {MaterialityBadge} from '../MaterialityBadge';
import {ProviderFields} from '../ProvidersView';
import {DueDiligencePanel, type DueDiligenceKeys} from './DueDiligencePanel';

type Props = {
  entity: LegalEntity;
  provider: CimaProviderDetail;
  mayRecord: boolean;
  /** [99] May mark due diligence reviewed and approve someone else's exception: signed in, with the approve action. */
  mayApprove: boolean;
  userId: string | null;
  people: PersonRef[];
  apps: AppRef[];
  keys: {provider: string; arrangement: string; link: string; change: Record<string, string>; terminate: Record<string, string>; dueDiligence: Record<string, DueDiligenceKeys>};
};

type Terminating = {arrangement: Arrangement; terminatedOn: string | null; exitEvidence: string | null; dataReturnEvidence: string | null};

const dateOrGap = (value: string | null) => (value ? formatDate(value) : NOT_SET);
/** [104] Once an arrangement has exit tasks, they decide its exit evidence, and the free text is a note only. */
const EXIT_NOTE_HINT = 'A note only once the arrangement has exit tasks: those, completed with evidence on the Continuity tab, close this gap.';

/**
 * [97] One provider: its arrangements with what each is missing come first, then its details, linked applications and
 * history. Adding an arrangement is the one primary action; changing and terminating are per row. Terminating keeps the
 * arrangement and asks for exit and data-return evidence.
 */
export function ProviderView({entity, provider, mayRecord, mayApprove, userId, people, apps, keys}: Props) {
  const [isEditingProvider, setEditingProvider] = useState(false);
  const [providerValues, setProviderValues] = useState({legalName: provider.legalName, services: provider.services, isAffiliate: provider.isAffiliate});
  const [isLinking, setLinking] = useState(false);
  const [linkIds, setLinkIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<{arrangement: Arrangement | null; values: ArrangementInput} | null>(null);
  const [terminating, setTerminating] = useState<Terminating | null>(null);
  const saveProvider = useAction();
  const link = useAction();
  const saveArrangement = useAction();
  const terminate = useAction();
  const linked = new Set(provider.apps.map((app) => app.id));
  // Owners in the history by name, where this page knows them: today's owners and the people who may be chosen.
  const nameOf = new Map([...provider.arrangements.flatMap(({owner}) => (owner ? [[owner.id, owner.name] as const] : [])), ...people.map((person) => [person.id, person.name] as const)]);

  const saveEdit = () => {
    if (!editing) return;
    const done = () => setEditing(null);
    saveArrangement.run(
      () =>
        editing.arrangement
          ? updateArrangementAction(keys.change[editing.arrangement.id], entity.id, editing.arrangement.id, editing.values)
          : createArrangementAction(keys.arrangement, entity.id, provider.id, editing.values),
      done,
    );
  };
  const openEdit = (arrangement: Arrangement | null) => {
    saveArrangement.clearError();
    setEditing({arrangement, values: arrangement ? arrangementForm(arrangement) : EMPTY_ARRANGEMENT});
  };

  return (
    <VStack gap={6}>
      <HStack>
        <Link href={cimaEntityRoute(entity.id, CIMA_TAB.providers)}>All providers</Link>
      </HStack>
      <PanelCard
        title={`Arrangements with ${provider.legalName}`}
        subtitle="What is outsourced to this provider and what each arrangement is missing."
        action={mayRecord && <Button label="Add arrangement" variant="primary" onClick={() => openEdit(null)} />}
        isFlush>
        <Table
          aria-label={`Arrangements with ${provider.legalName}`}
          data={provider.arrangements}
          idKey="id"
          emptyState={<EmptyState title="No arrangements yet" description="Record what this provider does for the entity, whether it is material and why." isCompact />}
          columns={[
            {
              key: 'service',
              header: 'Service',
              renderCell: (row: Arrangement) => (
                <VStack gap={0.5}>
                  <Text weight="semibold">{row.service}</Text>
                  <Text type="supporting" color="secondary">
                    {[row.isNonIt ? 'Not IT' : null, row.owner ? `Owner: ${row.owner.name}` : 'No accountable owner', `Runs from: ${countryList(row.serviceCountries, NOT_SET)}`, `Data in: ${countryList(row.dataLocations, NOT_SET)}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </VStack>
              ),
            },
            {key: 'materiality', header: 'Materiality', renderCell: (row: Arrangement) => <MaterialityBadge materiality={row.materiality} />},
            {key: 'criticality', header: 'Criticality', renderCell: (row: Arrangement) => (row.criticality ? ARRANGEMENT_CRITICALITY_LABEL[row.criticality] : NOT_SET)},
            {key: 'dueDiligence', header: 'Due diligence', renderCell: (row: Arrangement) => (row.dueDiligenceStatus ? DUE_DILIGENCE_LABEL[row.dueDiligenceStatus] : UNKNOWN)},
            {key: 'review', header: 'Next review', renderCell: (row: Arrangement) => dateOrGap(row.nextReviewOn)},
            {
              key: 'status',
              header: 'Status',
              renderCell: (row: Arrangement) => (row.terminatedOn ? `${ARRANGEMENT_STATUS_LABEL[row.status]} ${formatDate(row.terminatedOn)}` : ARRANGEMENT_STATUS_LABEL[row.status]),
            },
            {
              key: 'gaps',
              header: 'Missing',
              renderCell: (row: Arrangement) =>
                row.gaps.length === 0 ? (
                  <Text color="secondary">{gapCountText(0)}</Text>
                ) : (
                  <VStack gap={0.5}>
                    <Badge label={gapCountText(row.gaps.length)} variant="warning" />
                    <Text type="supporting" color="secondary">
                      {row.gaps.map((gap) => (row.exceptedGaps.includes(gap) ? `${ARRANGEMENT_GAP_LABEL[gap]} (exception in force)` : ARRANGEMENT_GAP_LABEL[gap])).join(', ')}
                    </Text>
                  </VStack>
                ),
            },
            ...(mayRecord
              ? [
                  {
                    key: 'actions',
                    header: '',
                    renderCell: (row: Arrangement) => (
                      <HStack justify="end" gap={1}>
                        <Button label={`Change ${row.service}`} variant="ghost" size="sm" onClick={() => openEdit(row)} />
                        {row.status !== ARRANGEMENT_STATUS.terminated && (
                          <Button
                            label={`Terminate ${row.service}`}
                            variant="ghost"
                            size="sm"
                            onClick={() => (terminate.clearError(), setTerminating({arrangement: row, terminatedOn: null, exitEvidence: row.exitEvidence, dataReturnEvidence: row.dataReturnEvidence}))}
                          />
                        )}
                      </HStack>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </PanelCard>

      {provider.arrangements.map((arrangement) => (
        <DueDiligencePanel key={arrangement.id} entityId={entity.id} arrangement={arrangement} mayRecord={mayRecord} mayApprove={mayApprove} userId={userId} keys={keys.dueDiligence[arrangement.id]} />
      ))}

      <PanelCard title="Provider" subtitle="Each change is kept in the history below." action={mayRecord && <Button label="Change provider" variant="secondary" onClick={() => setEditingProvider(true)} />}>
        <KeyValueRows
          rows={[
            {label: 'Legal name', value: provider.legalName},
            {label: 'Services', value: provider.services ?? NOT_SET},
            {label: 'Affiliate', value: provider.isAffiliate ? 'Yes, in the same group' : 'No'},
            {label: 'Applications that rely on it', value: provider.apps.length ? provider.apps.map((app) => app.name).join(', ') : NOT_SET},
          ]}
        />
        {mayRecord && (
          <HStack>
            <Button label="Link applications" variant="ghost" onClick={() => (link.clearError(), setLinkIds([]), setLinking(true))} />
          </HStack>
        )}
      </PanelCard>

      <PanelCard title="History" subtitle="Every change to the provider and its arrangements, newest first, from what to what. Notes are named, not quoted." isFlush>
        <Table
          aria-label="History"
          data={provider.history}
          idKey="id"
          emptyState={<EmptyState title="No changes yet" isCompact />}
          columns={[
            {key: 'when', header: 'When', renderCell: (row: ProviderHistoryEvent) => formatDate(row.occurredAt.slice(0, 10))},
            {key: 'who', header: 'Who', renderCell: (row: ProviderHistoryEvent) => row.actor},
            {
              key: 'what',
              header: 'What',
              renderCell: (row: ProviderHistoryEvent) => {
                const arrangement = provider.arrangements.find((item) => item.id === row.arrangementId);
                const change = historyChange(row, nameOf);
                return [AUDIT_ACTION_LABEL[row.action], arrangement ? `${provider.legalName} (${arrangement.service})` : provider.legalName, change && `: ${change}`].filter(Boolean).join(' ');
              },
            },
          ]}
        />
      </PanelCard>

      <EditDialog
        title="Change provider"
        subtitle={provider.legalName}
        isOpen={isEditingProvider}
        onClose={() => (setEditingProvider(false), saveProvider.clearError())}
        onSave={() => saveProvider.run(() => updateProviderAction(keys.provider, entity.id, provider.id, providerValues), () => setEditingProvider(false))}
        isSaving={saveProvider.isPending}
        error={saveProvider.error}
        saveLabel="Save provider"
        isSaveDisabled={!providerValues.legalName.trim()}>
        <ProviderFields values={providerValues} onChange={setProviderValues} />
      </EditDialog>
      <EditDialog
        title="Link applications"
        subtitle={provider.legalName}
        isOpen={isLinking}
        onClose={() => setLinking(false)}
        onSave={() => link.run(() => linkProviderAppsAction(keys.link, entity.id, provider.id, linkIds), () => setLinking(false))}
        isSaving={link.isPending}
        error={link.error}
        saveLabel="Link applications"
        isSaveDisabled={linkIds.length === 0}>
        <MultiSelector
          label="Applications that rely on it"
          options={apps.filter((app) => !linked.has(app.id)).map((app) => ({value: app.id, label: app.name}))}
          value={linkIds}
          onChange={setLinkIds}
          triggerDisplay="labels"
          emptyText="Every application is already linked"
          hasSearch
          isRequired
        />
      </EditDialog>
      <EditDialog
        title={editing?.arrangement ? `Change ${editing.arrangement.service}` : 'Add arrangement'}
        subtitle={provider.legalName}
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSave={saveEdit}
        isSaving={saveArrangement.isPending}
        error={saveArrangement.error}
        saveLabel={editing?.arrangement ? 'Save arrangement' : 'Add arrangement'}
        isSaveDisabled={!editing?.values.service.trim()}>
        {editing && <ArrangementFields values={editing.values} onChange={(values) => setEditing({...editing, values})} people={people} isTerminated={editing.arrangement?.status === ARRANGEMENT_STATUS.terminated} />}
      </EditDialog>
      <EditDialog
        title={terminating ? `Terminate ${terminating.arrangement.service}` : ''}
        subtitle={provider.legalName}
        isOpen={terminating !== null}
        onClose={() => setTerminating(null)}
        onSave={() =>
          terminating &&
          terminate.run(
            () =>
              terminateArrangementAction(keys.terminate[terminating.arrangement.id], entity.id, terminating.arrangement.id, {
                terminatedOn: terminating.terminatedOn,
                exitEvidence: terminating.exitEvidence,
                dataReturnEvidence: terminating.dataReturnEvidence,
              }),
            () => setTerminating(null),
          )
        }
        isSaving={terminate.isPending}
        error={terminate.error}
        saveLabel="Terminate">
        {terminating && (
          <>
            <Text color="secondary" display="block">
              The arrangement and its history stay. Terminating adds its exit tasks on the Continuity tab, and until a person completes them there with evidence, the exit and the return or destruction of data each show as missing.
            </Text>
            <DateInput label="Terminated on" description="Today when left empty." value={isoDate(terminating.terminatedOn ?? '')} onChange={(value) => setTerminating({...terminating, terminatedOn: value ?? null})} hasClear isOptional />
            <TextArea label="Exit evidence" description={EXIT_NOTE_HINT} value={terminating.exitEvidence ?? ''} onChange={(value) => setTerminating({...terminating, exitEvidence: value || null})} isOptional />
            <TextArea
              label="Data-return evidence"
              description={EXIT_NOTE_HINT}
              value={terminating.dataReturnEvidence ?? ''}
              onChange={(value) => setTerminating({...terminating, dataReturnEvidence: value || null})}
              isOptional
            />
          </>
        )}
      </EditDialog>
    </VStack>
  );
}

/**
 * [97] An arrangement's fields. Every decision left empty stays unknown, and shows as a gap where it matters. [99] Due
 * diligence is recorded in its own panel, area by area, not here.
 */
function ArrangementFields({values, onChange, people, isTerminated}: {values: ArrangementInput; onChange: (values: ArrangementInput) => void; people: PersonRef[]; isTerminated: boolean}) {
  const set = <K extends keyof ArrangementInput>(key: K) => (value: ArrangementInput[K]) => onChange({...values, [key]: value});
  const note = (key: 'materialityRationale' | 'subcontractors' | 'exitPlan' | 'recoveryCommitments' | 'exitEvidence' | 'dataReturnEvidence') => (value: string) => set(key)(value || null);
  const day = (key: 'startOn' | 'endOn') => (value: string | undefined) => set(key)(value ?? null);
  return (
    <>
      <TextInput label="Service" description="What is outsourced, such as hosting of the client portal." value={values.service} onChange={set('service')} isRequired />
      <Switch label="Not IT (kept here because it has cyber exposure)" value={values.isNonIt} onChange={set('isNonIt')} />
      <Selector
        label="Cyber exposure"
        options={CYBER_EXPOSURE_OPTIONS}
        value={exposureChoice(values.hasCyberExposure)}
        onChange={(value) => set('hasCyberExposure')(exposureFromChoice(value))}
        placeholder={UNKNOWN}
        hasClear
        isOptional
      />
      <Selector label="Materiality" description="Unknown until decided: never read as not material." options={MATERIALITY_OPTIONS} value={values.materiality} onChange={(value) => set('materiality')(value as Materiality | null)} placeholder={UNKNOWN} hasClear isOptional />
      <TextArea label="Why" description="The rationale for the materiality decision." value={values.materialityRationale ?? ''} onChange={note('materialityRationale')} isOptional />
      <Selector label="Criticality" options={ARRANGEMENT_CRITICALITY_OPTIONS} value={values.criticality} onChange={(value) => set('criticality')(value as ArrangementCriticality | null)} placeholder="Not assessed yet" hasClear isOptional />
      <Selector
        label="Accountable owner"
        options={people.map((person) => ({value: person.id, label: person.name}))}
        value={values.ownerId}
        onChange={(value) => set('ownerId')(value ?? null)}
        placeholder="Nobody yet"
        emptyText="Add people in Settings › People first"
        hasSearch
        hasClear
        isOptional
      />
      <MultiSelector label="Runs from" description="The countries the service is run from." options={COUNTRY_OPTIONS} value={values.serviceCountries} onChange={set('serviceCountries')} triggerDisplay="labels" placeholder="None recorded" hasSearch isOptional />
      <MultiSelector label="Data held in" description="The countries the entity's data is held in." options={COUNTRY_OPTIONS} value={values.dataLocations} onChange={set('dataLocations')} triggerDisplay="labels" placeholder="None recorded" hasSearch isOptional />
      <TextArea label="Subcontractors" description="Who the provider relies on for this service." value={values.subcontractors ?? ''} onChange={note('subcontractors')} isOptional />
      <DateInput label="Starts" value={isoDate(values.startOn ?? '')} onChange={day('startOn')} hasClear isOptional />
      <DateInput label="Ends" value={isoDate(values.endOn ?? '')} onChange={day('endOn')} hasClear isOptional />
      {!isTerminated && (
        <Selector
          label="Status"
          description="Active once its due diligence is reviewed, or an exception to it is approved. One not material needs neither."
          options={ARRANGEMENT_STATUS_OPTIONS}
          value={values.status ?? ARRANGEMENT_STATUS.proposed}
          onChange={(value) => set('status')((value as ArrangementStatus | null) ?? ARRANGEMENT_STATUS.proposed)}
        />
      )}
      <TextArea label="Exit plan" value={values.exitPlan ?? ''} onChange={note('exitPlan')} isOptional />
      <TextArea label="Recovery commitments" description="Such as the provider's recovery time and data loss commitments." value={values.recoveryCommitments ?? ''} onChange={note('recoveryCommitments')} isOptional />
      <TextInput label="Contract link" description="Where the contract is kept (https://…)." value={values.contractUrl ?? ''} onChange={(value) => set('contractUrl')(value || null)} isOptional />
      {isTerminated && (
        <>
          <TextArea label="Exit evidence" description={EXIT_NOTE_HINT} value={values.exitEvidence ?? ''} onChange={note('exitEvidence')} isOptional />
          <TextArea label="Data-return evidence" description={EXIT_NOTE_HINT} value={values.dataReturnEvidence ?? ''} onChange={note('dataReturnEvidence')} isOptional />
        </>
      )}
    </>
  );
}
