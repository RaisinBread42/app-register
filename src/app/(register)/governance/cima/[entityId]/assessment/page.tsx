import {ASSESSMENT_STATUS, ENTITY_ACTION, MEMBER_ROLE, mayOnEntity} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {ASSESSMENT_STEPS, BOARD_ACTION_STEPS} from '@/lib/ui/cima-assessments';
import {keysFor} from '../../../../_components/idempotency-keys';
import {loadEntity} from '../load-entity';
import {AssessmentView} from './AssessmentView';

/** One fresh Idempotency-Key per step of each row, made when the page renders: a retry of a step sends the same key. */
function stepKeys<Step extends string>(items: {id: string}[], steps: readonly Step[]): Record<string, Record<Step, string>> {
  return Object.fromEntries(items.map((item) => [item.id, Object.fromEntries(steps.map((step) => [step, crypto.randomUUID()])) as Record<Step, string>]));
}

/**
 * [101] A legal entity's Assessment & board tab: the annual self-assessment schedule, the assessment in progress with each
 * control attested, past assessments, and the board's decisions and follow-up actions. What each person may do follows
 * their role on the entity; an archived entity is read only.
 */
export default async function CimaAssessmentPage({params}: {params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [register, {user}] = await Promise.all([client.getAssessmentRegister(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const isOpen = !entity.archivedAt;
  const mayRecord = isOpen && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  // Evidence and people are only offered in the forms of those who may record.
  const [vault, roles] = mayRecord ? await Promise.all([client.listEvidence(entityId), client.listEntityRoles(entityId)]) : [null, []];
  const current = register.assessments.find((assessment) => assessment.status !== ASSESSMENT_STATUS.approved) ?? null;
  const actions = register.decisions.flatMap((decision) => decision.actions);
  return (
    <AssessmentView
      entity={entity}
      register={register}
      evidence={(vault?.evidence ?? []).filter((row) => !row.archivedAt).map((row) => ({id: row.id, title: row.title}))}
      people={[...new Map(roles.filter((role) => !role.removedAt).map((role) => [role.user.id, role.user])).values()]}
      userId={user?.id ?? null}
      mayRecord={mayRecord}
      mayApprove={isOpen && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin)}
      mayManage={isOpen && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin)}
      keys={{
        schedule: crypto.randomUUID(),
        start: crypto.randomUUID(),
        decision: crypto.randomUUID(),
        assessment: Object.fromEntries(ASSESSMENT_STEPS.map((step) => [step, crypto.randomUUID()])) as Record<(typeof ASSESSMENT_STEPS)[number], string>,
        attest: keysFor(current?.controls ?? []),
        addAction: keysFor(register.decisions),
        actions: stepKeys(actions, BOARD_ACTION_STEPS),
      }}
    />
  );
}
