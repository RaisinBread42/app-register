'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, CONTRACT_REMINDERS_MAX, CONTRACT_REMINDER_MAX_DAYS, cimaAgreementRoute, cimaEntityRoute} from '@/lib/constants';
import type {CimaAgreement, ContractRegister, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {CIMA_TAB_EMPTY} from '@/lib/ui/cima';
import {AGREEMENT_GAP_LABEL, EMPTY_TERMS, dateOrUnknown, parseOffsets, reminderText, termsInput, type TermsForm} from '@/lib/ui/cima-contracts';
import {gapCountText} from '@/lib/ui/cima-providers';
import {NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {createAgreementAction, setContractRemindersAction} from '../../../../actions';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {useAction} from '../../../../_components/use-action';
import {TermsFields} from './TermsFields';

/** A provider an agreement can be with, and its open arrangements (the services an agreement can cover). */
export type ProviderChoice = {id: string; name: string; arrangements: {id: string; name: string}[]};

type Props = {
  entity: LegalEntity;
  register: ContractRegister;
  /** A compliance owner, a contributor or a tenant admin, on an entity that is not archived. */
  mayRecord: boolean;
  /** The compliance owner or a tenant admin: sets the reminder offsets. */
  mayManage: boolean;
  providers: ProviderChoice[];
  people: PersonRef[];
  keys: {add: string; reminders: string};
};

type NewAgreement = {providerId: string | null; title: string; ownerId: string | null; arrangementIds: string[]; terms: TermsForm};
const EMPTY_AGREEMENT: NewAgreement = {providerId: null, title: '', ownerId: null, arrangementIds: [], terms: EMPTY_TERMS};

/** "1 Nov 2027", with "passed" once the day is over in the entity's time zone, or unknown. */
function deadlineCell(agreement: CimaAgreement) {
  if (!agreement.noticeDeadline) {
    return <Text color="secondary">Unknown</Text>;
  }
  return agreement.isNoticeDeadlinePassed ? <Badge label={`Passed ${formatDate(agreement.noticeDeadline)}`} variant="neutral" /> : <Text weight="semibold">{formatDate(agreement.noticeDeadline)}</Text>;
}

/**
 * [98] Contracts: which agreement needs a decision first, and what is missing from each? The heading answers with the
 * next notice deadline; the agreements follow, soonest deadline first, with their reminders and gaps; then the
 * entity's reminder offsets. Adding an agreement is the one primary action.
 */
export function ContractsView({entity, register, mayRecord, mayManage, providers, people, keys}: Props) {
  const [isAdding, setAdding] = useState(false);
  const [values, setValues] = useState(EMPTY_AGREEMENT);
  const [isChangingReminders, setChangingReminders] = useState(false);
  const [offsetsText, setOffsetsText] = useState('');
  const add = useAction();
  const reminders = useAction();
  const {agreements} = register;
  const withGaps = agreements.filter((agreement) => agreement.gaps.length > 0);
  const next = agreements.find((agreement) => agreement.noticeDeadline && !agreement.isNoticeDeadlinePassed);
  const provider = providers.find((choice) => choice.id === values.providerId);
  const offsets = parseOffsets(offsetsText);
  const closeAdd = () => {
    setAdding(false);
    setValues(EMPTY_AGREEMENT);
    add.clearError();
  };
  const saveAdd = () =>
    add.run(
      () => createAgreementAction(keys.add, entity.id, {providerId: values.providerId ?? undefined, title: values.title, ownerId: values.ownerId, arrangementIds: values.arrangementIds, ...termsInput(values.terms)}),
      closeAdd,
    );

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <HStack gap={4} hAlign="between" vAlign="center" wrap="wrap">
          <VStack gap={2}>
            <Heading level={2}>{next ? `Next notice deadline: ${formatDate(next.noticeDeadline ?? '')}, ${next.title}` : agreements.length === 0 ? 'No agreements recorded yet' : 'No notice deadline ahead'}</Heading>
            <Text color="secondary">
              {agreements.length === 0
                ? 'Record the agreements with this entity’s providers: their terms, the clauses they hold and the obligations under them.'
                : withGaps.length === 0
                  ? 'Nothing is missing from the agreements recorded.'
                  : `${withGaps.length} ${withGaps.length === 1 ? 'agreement is' : 'agreements are'} missing something. Unknown terms and clauses not reviewed are shown as gaps.`}
            </Text>
          </VStack>
          {mayRecord && <Button label="Add agreement" variant="primary" onClick={() => setAdding(true)} />}
        </HStack>
      </Card>

      <PanelCard title="Agreements" subtitle="Soonest notice deadline first. The deadline is the end date less the notice period; reminders count back from it." isFlush>
        <Table
          aria-label="Agreements"
          data={agreements}
          idKey="id"
          emptyState={<EmptyState title={CIMA_TAB_EMPTY[CIMA_TAB.contracts].title} description={CIMA_TAB_EMPTY[CIMA_TAB.contracts].description} isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Agreement',
              renderCell: (row: CimaAgreement) => (
                <VStack gap={0.5}>
                  <Link href={cimaAgreementRoute(entity.id, row.id)}>{row.title}</Link>
                  <Text type="supporting" color="secondary">
                    {[row.providerName, row.owner ? `Owner: ${row.owner.name}` : 'No accountable owner', `Version ${row.current.number}`].join(' · ')}
                  </Text>
                </VStack>
              ),
            },
            {key: 'endsOn', header: 'Ends', renderCell: (row: CimaAgreement) => dateOrUnknown(row.current.endsOn)},
            {key: 'deadline', header: 'Notice deadline', renderCell: deadlineCell},
            {
              key: 'reminders',
              header: 'Reminders',
              renderCell: (row: CimaAgreement) =>
                row.reminders.length === 0 || row.isNoticeDeadlinePassed ? (
                  NOT_SET
                ) : (
                  <Text type="supporting" color="secondary">
                    {row.reminders.map(reminderText).join(', ')}
                  </Text>
                ),
            },
            {
              key: 'gaps',
              header: 'Missing',
              renderCell: (row: CimaAgreement) =>
                row.gaps.length === 0 ? (
                  <Text color="secondary">{gapCountText(0)}</Text>
                ) : (
                  <VStack gap={0.5}>
                    <Badge label={gapCountText(row.gaps.length)} variant="warning" />
                    <Text type="supporting" color="secondary">
                      {row.gaps.map((gap) => AGREEMENT_GAP_LABEL[gap]).join(', ')}
                    </Text>
                  </VStack>
                ),
            },
          ]}
        />
      </PanelCard>

      <PanelCard
        title="Reminders"
        subtitle="How many days before each notice deadline the entity is reminded. Its compliance owner sets them."
        action={mayManage && <Button label="Change reminders" variant="secondary" onClick={() => (reminders.clearError(), setOffsetsText(register.reminders.offsetDays.join(', ')), setChangingReminders(true))} />}>
        <Text>
          {`${register.reminders.offsetDays.join(', ')} days before the notice deadline${register.reminders.isDefault ? ' (the default for notice alerts)' : ''}.`}
        </Text>
      </PanelCard>

      <EditDialog title="Add agreement" subtitle={entity.legalName} isOpen={isAdding} onClose={closeAdd} onSave={saveAdd} isSaving={add.isPending} error={add.error} saveLabel="Add agreement" isSaveDisabled={!values.providerId || !values.title.trim()}>
        {providers.length === 0 && (
          <Text color="secondary" display="block">
            An agreement is with one of the entity’s providers. <Link href={cimaEntityRoute(entity.id, CIMA_TAB.providers)}>Add the provider first</Link>.
          </Text>
        )}
        <Selector
          label="Provider"
          options={providers.map((choice) => ({value: choice.id, label: choice.name}))}
          value={values.providerId ?? undefined}
          onChange={(providerId) => setValues({...values, providerId, arrangementIds: []})}
          emptyText="No providers yet"
          hasSearch
          isRequired
        />
        <TextInput label="Title" description="Such as Master services agreement." value={values.title} onChange={(title) => setValues({...values, title})} isRequired />
        <MultiSelector
          label="Arrangements it covers"
          description="The provider's outsourcing arrangements (services) under this agreement."
          options={(provider?.arrangements ?? []).map((arrangement) => ({value: arrangement.id, label: arrangement.name}))}
          value={values.arrangementIds}
          onChange={(arrangementIds) => setValues({...values, arrangementIds})}
          triggerDisplay="labels"
          placeholder="None yet"
          emptyText={provider ? 'This provider has no open arrangements' : 'Choose the provider first'}
          isOptional
        />
        <Selector
          label="Accountable owner"
          options={people.map((person) => ({value: person.id, label: person.name}))}
          value={values.ownerId}
          onChange={(ownerId) => setValues({...values, ownerId: ownerId ?? null})}
          placeholder="Nobody yet"
          emptyText="Add people in Settings › People first"
          hasSearch
          hasClear
          isOptional
        />
        <TermsFields values={values.terms} onChange={(terms) => setValues({...values, terms})} />
      </EditDialog>
      <EditDialog
        title="Change reminders"
        subtitle={entity.legalName}
        isOpen={isChangingReminders}
        onClose={() => setChangingReminders(false)}
        onSave={() => offsets && reminders.run(() => setContractRemindersAction(keys.reminders, entity.id, offsets), () => setChangingReminders(false))}
        isSaving={reminders.isPending}
        error={reminders.error}
        saveLabel="Save reminders"
        isSaveDisabled={!offsets}>
        <TextInput
          label="Days before the notice deadline"
          description={`Up to ${CONTRACT_REMINDERS_MAX} numbers of days, each from 1 to ${CONTRACT_REMINDER_MAX_DAYS}, separated by commas, such as 90, 60, 30.`}
          value={offsetsText}
          onChange={setOffsetsText}
          isRequired
        />
      </EditDialog>
    </VStack>
  );
}
