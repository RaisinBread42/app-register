'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, REVIEW_MONTHS_MAX, REVIEW_MONTHS_MIN, RISK_SCORE_MAX, type RiskTreatment} from '@/lib/constants';
import type {LegalEntity, PersonRef, Risk, RiskInput, RiskPolicyInput, RiskRegister} from '@/lib/ui/api-client';
import {CIMA_TAB_EMPTY} from '@/lib/ui/cima';
import {UNKNOWN, gapCountText} from '@/lib/ui/cima-providers';
import {EMPTY_RISK, RATING_OPTIONS, RISK_GAP_LABEL, RISK_TREATMENT_LABEL, RISK_TREATMENT_OPTIONS, changedFields, ratingOf, riskForm, scoreText, toleranceText} from '@/lib/ui/cima-risks';
import {NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {approveRiskAction, createRiskAction, updateRiskAction, updateRiskPolicyAction} from '../../../../actions';
import {KeyValueRows, PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {isoDate} from '../../../../_components/iso-date';
import {useAction} from '../../../../_components/use-action';

type Props = {
  entity: LegalEntity;
  register: RiskRegister;
  /** A compliance owner, a contributor or a tenant admin, signed in, on an entity that is not archived. */
  mayRecord: boolean;
  /** A compliance owner, an independent reviewer or a tenant admin, signed in, on an entity that is not archived. */
  mayApprove: boolean;
  /** A compliance owner or a tenant admin, signed in, on an entity that is not archived. */
  mayManage: boolean;
  /** The signed-in person: nobody approves the assessment they made. */
  userId: string | null;
  people: PersonRef[];
  keys: {add: string; policy: string; change: Record<string, string>; approve: Record<string, string>};
};

const POLICY_LABEL = '(policy)';
const monthsText = (months: number) => `Every ${months} ${months === 1 ? 'month' : 'months'}`;

/**
 * [99] Risks: which of this entity's risks are above its approved tolerance, and what is each missing? Escalated risks
 * come first, then every risk with its inherent and residual score (likelihood × impact). Adding a risk is the one
 * primary action. The tolerance and the reassessment intervals are the entity's policy, labelled as such.
 */
export function RisksView({entity, register, mayRecord, mayApprove, mayManage, userId, people, keys}: Props) {
  const {risks, policy} = register;
  const [editing, setEditing] = useState<{risk: Risk | null; values: RiskInput} | null>(null);
  const [policyValues, setPolicyValues] = useState<RiskPolicyInput | null>(null);
  const save = useAction();
  const approve = useAction();
  const savePolicy = useAction();
  const escalated = risks.filter((risk) => risk.isEscalated);
  const policyForm: RiskPolicyInput = {
    tolerance: policy.tolerance,
    toleranceApprovedOn: policy.toleranceApprovedOn,
    toleranceApproval: policy.toleranceApproval,
    reviewMonths: policy.reviewMonths,
    highRiskReviewMonths: policy.highRiskReviewMonths,
  };
  const openEdit = (risk: Risk | null) => {
    save.clearError();
    setEditing({risk, values: risk ? riskForm(risk) : EMPTY_RISK});
  };
  const saveEdit = () => {
    if (!editing) return;
    const {risk, values} = editing;
    save.run(() => (risk ? updateRiskAction(keys.change[risk.id], entity.id, risk.id, changedFields(values, riskForm(risk))) : createRiskAction(keys.add, entity.id, values)), () => setEditing(null));
  };
  const openPolicy = () => {
    savePolicy.clearError();
    setPolicyValues(policyForm);
  };
  const mayApproveRisk = (risk: Risk) => mayApprove && !risk.approvedAt && risk.isReadyForApproval && userId !== null && !risk.assessorUserIds.includes(userId);

  return (
    <VStack gap={6}>
      {policy.tolerance === null && (
        <Banner
          status="warning"
          title="No approved risk tolerance"
          description="Until the tolerance the board approved is recorded, no residual score can be checked against it."
          endContent={mayManage && <Button label="Record tolerance" variant="secondary" onClick={openPolicy} />}
          collapsible={false}
        />
      )}
      {escalated.length > 0 && (
        <Banner
          status="error"
          title={`${escalated.length} ${escalated.length === 1 ? 'risk is' : 'risks are'} above the approved tolerance`}
          description={`Residual score above ${policy.tolerance}: ${escalated.map((risk) => risk.title).join(', ')}. Escalate to the board.`}
          collapsible={false}
        />
      )}
      <PanelCard
        title="Risks"
        subtitle="Score = likelihood × impact, each from 1 to 5. Escalated first, then by residual score."
        action={mayRecord && <Button label="Add risk" variant="primary" onClick={() => openEdit(null)} />}
        isFlush>
        <FormError error={approve.error} />
        <Table
          aria-label="Risks"
          data={risks}
          idKey="id"
          emptyState={<EmptyState title={CIMA_TAB_EMPTY[CIMA_TAB.risks].title} description={CIMA_TAB_EMPTY[CIMA_TAB.risks].description} isCompact />}
          columns={[
            {
              key: 'title',
              header: 'Risk',
              renderCell: (row: Risk) => (
                <VStack gap={0.5}>
                  <Text weight="semibold">{row.title}</Text>
                  <Text type="supporting" color="secondary">
                    {[row.owner ? `Owner: ${row.owner.name}` : 'No accountable owner', `Review: ${row.reviewOn ? formatDate(row.reviewOn) : NOT_SET}`].join(' · ')}
                  </Text>
                </VStack>
              ),
            },
            {key: 'inherent', header: 'Inherent', renderCell: (row: Risk) => scoreText(row.inherentLikelihood, row.inherentImpact, row.inherentScore, UNKNOWN)},
            {key: 'residual', header: 'Residual', renderCell: (row: Risk) => scoreText(row.residualLikelihood, row.residualImpact, row.residualScore, UNKNOWN)},
            {key: 'tolerance', header: 'Tolerance', renderCell: (row: Risk) => <EscalationBadge isEscalated={row.isEscalated} />},
            {key: 'treatment', header: 'Treatment', renderCell: (row: Risk) => (row.treatment ? RISK_TREATMENT_LABEL[row.treatment] : NOT_SET)},
            {key: 'approval', header: 'Approval', renderCell: (row: Risk) => (row.approvedAt && row.approvedByName ? `${row.approvedByName}, ${formatDate(row.approvedAt.slice(0, 10))}` : NOT_SET)},
            {
              key: 'gaps',
              header: 'Missing',
              renderCell: (row: Risk) =>
                row.gaps.length === 0 ? (
                  <Text color="secondary">{gapCountText(0)}</Text>
                ) : (
                  <VStack gap={0.5}>
                    <Badge label={gapCountText(row.gaps.length)} variant="warning" />
                    <Text type="supporting" color="secondary">
                      {row.gaps.map((gap) => RISK_GAP_LABEL[gap]).join(', ')}
                    </Text>
                  </VStack>
                ),
            },
            ...(mayRecord || mayApprove
              ? [
                  {
                    key: 'actions',
                    header: '',
                    renderCell: (row: Risk) => (
                      <HStack justify="end" gap={1}>
                        {mayRecord && <Button label={`Change ${row.title}`} variant="ghost" size="sm" onClick={() => openEdit(row)} />}
                        {mayApproveRisk(row) && (
                          <Button label={`Approve ${row.title}`} variant="ghost" size="sm" isDisabled={approve.isPending} onClick={() => approve.run(() => approveRiskAction(keys.approve[row.id], entity.id, row.id))} />
                        )}
                      </HStack>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </PanelCard>

      <PanelCard
        title="Tolerance and reassessment"
        subtitle={`The entity's policy. ${policy.isProductDefault ? 'The reassessment interval is the product default until changed.' : 'Each change is kept in the entity history.'}`}
        action={mayManage && policy.tolerance !== null && <Button label="Change policy" variant="secondary" onClick={openPolicy} />}>
        <KeyValueRows
          rows={[
            {label: 'Approved risk tolerance', value: toleranceText(policy)},
            {label: 'Approved on', value: policy.toleranceApprovedOn ? formatDate(policy.toleranceApprovedOn) : NOT_SET},
            {label: 'Approval reference', value: policy.toleranceApproval ?? NOT_SET},
            {label: `Reassessment ${POLICY_LABEL}`, value: `${monthsText(policy.reviewMonths)}${policy.isProductDefault ? ', the product default' : ''}`},
            {label: `High-risk providers ${POLICY_LABEL}`, value: policy.highRiskReviewMonths === null ? 'As every other provider' : monthsText(policy.highRiskReviewMonths)},
          ]}
        />
      </PanelCard>

      <EditDialog
        title={editing?.risk ? `Change ${editing.risk.title}` : 'Add risk'}
        subtitle={entity.legalName}
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSave={saveEdit}
        isSaving={save.isPending}
        error={save.error}
        saveLabel={editing?.risk ? 'Save risk' : 'Add risk'}
        isSaveDisabled={!editing?.values.title.trim()}>
        {editing && <RiskFields values={editing.values} onChange={(values) => setEditing({...editing, values})} people={people} />}
      </EditDialog>
      <EditDialog
        title="Tolerance and reassessment"
        subtitle={entity.legalName}
        isOpen={policyValues !== null}
        onClose={() => setPolicyValues(null)}
        onSave={() => policyValues && savePolicy.run(() => updateRiskPolicyAction(keys.policy, entity.id, changedFields(policyValues, policyForm)), () => setPolicyValues(null))}
        isSaving={savePolicy.isPending}
        error={savePolicy.error}
        saveLabel="Save policy">
        {policyValues && <PolicyFields values={policyValues} onChange={setPolicyValues} />}
      </EditDialog>
    </VStack>
  );
}

/** Above tolerance is red; within is quiet; unknown (no tolerance or no residual score) is a gap, never a pass. */
function EscalationBadge({isEscalated}: {isEscalated: boolean | null}) {
  if (isEscalated === null) {
    return <Badge label="Not checked" variant="warning" />;
  }
  return isEscalated ? <Badge label="Above tolerance" variant="error" /> : <Text color="secondary">Within tolerance</Text>;
}

/** A risk's fields. A rating left empty stays unknown and shows as a gap. */
function RiskFields({values, onChange, people}: {values: RiskInput; onChange: (values: RiskInput) => void; people: PersonRef[]}) {
  const set = <K extends keyof RiskInput>(key: K) => (value: RiskInput[K]) => onChange({...values, [key]: value});
  const rating = (key: 'inherentLikelihood' | 'inherentImpact' | 'residualLikelihood' | 'residualImpact', label: string) => (
    <Selector label={label} options={RATING_OPTIONS} value={values[key] === null ? null : String(values[key])} onChange={(value) => set(key)(ratingOf(value))} placeholder={UNKNOWN} hasClear isOptional />
  );
  return (
    <>
      <TextInput label="Risk" description="What could happen, such as loss of the client portal's hosting." value={values.title} onChange={set('title')} isRequired />
      <HStack gap={3} wrap="wrap">
        {rating('inherentLikelihood', 'Inherent likelihood')}
        {rating('inherentImpact', 'Inherent impact')}
      </HStack>
      <HStack gap={3} wrap="wrap">
        {rating('residualLikelihood', 'Residual likelihood')}
        {rating('residualImpact', 'Residual impact')}
      </HStack>
      <TextArea label="Rationale" description="Why these ratings." value={values.rationale ?? ''} onChange={(value) => set('rationale')(value || null)} isOptional />
      <TextArea label="Controls" description="What reduces the risk from inherent to residual." value={values.controls ?? ''} onChange={(value) => set('controls')(value || null)} isOptional />
      <Selector label="Treatment" options={RISK_TREATMENT_OPTIONS} value={values.treatment} onChange={(value) => set('treatment')(value as RiskTreatment | null)} placeholder="Not decided" hasClear isOptional />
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
      <DateInput label="Review on" value={isoDate(values.reviewOn ?? '')} onChange={(value) => set('reviewOn')(value ?? null)} hasClear isOptional />
      <Text type="supporting" color="secondary">
        A changed rating, rationale, control or treatment needs approving again, by someone other than the person who changed it.
      </Text>
    </>
  );
}

/** The tolerance the board approved, where, and the reassessment intervals: the entity's policy. */
function PolicyFields({values, onChange}: {values: RiskPolicyInput; onChange: (values: RiskPolicyInput) => void}) {
  const set = <K extends keyof RiskPolicyInput>(key: K) => (value: RiskPolicyInput[K]) => onChange({...values, [key]: value});
  const whole = (value: number | null) => (value !== null && Number.isFinite(value) ? value : null);
  return (
    <>
      <NumberInput
        label="Approved risk tolerance"
        description={`A residual score above this escalates (1 to ${RISK_SCORE_MAX}). A new value needs the date and reference of the decision that approved it.`}
        value={values.tolerance ?? undefined}
        onChange={(value) => set('tolerance')(whole(value))}
        min={1}
        max={RISK_SCORE_MAX}
        step={1}
        hasClear
      />
      <DateInput label="Approved on" value={isoDate(values.toleranceApprovedOn ?? '')} onChange={(value) => set('toleranceApprovedOn')(value ?? null)} hasClear isOptional />
      <TextInput label="Approval reference" description="Such as the board minute that approved it." value={values.toleranceApproval ?? ''} onChange={(value) => set('toleranceApproval')(value || null)} isOptional />
      <NumberInput
        label="Reassess every (months) (policy)"
        description="A product policy, annual by default: not a CIMA rule."
        value={values.reviewMonths}
        onChange={(value) => set('reviewMonths')(whole(value) ?? values.reviewMonths)}
        min={REVIEW_MONTHS_MIN}
        max={REVIEW_MONTHS_MAX}
        step={1}
      />
      <NumberInput
        label="High-risk providers: reassess every (months) (policy)"
        description="Arrangements whose criticality is critical or high. Empty: as every other provider."
        value={values.highRiskReviewMonths ?? undefined}
        onChange={(value) => set('highRiskReviewMonths')(whole(value))}
        min={REVIEW_MONTHS_MIN}
        max={REVIEW_MONTHS_MAX}
        step={1}
        hasClear
      />
    </>
  );
}
