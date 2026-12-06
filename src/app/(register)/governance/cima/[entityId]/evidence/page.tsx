import {ENTITY_ACTION, EVIDENCE_TAB_PARAM, MEMBER_ROLE, RETENTION_MEASURES, mayOnEntity} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import {apiClient} from '@/lib/ui/api-client';
import {clauseLabel} from '@/lib/ui/cima';
import {EVIDENCE_STEPS, FINDING_STEPS} from '@/lib/ui/cima-evidence';
import {loadEntity} from '../load-entity';
import {EvidenceView} from './EvidenceView';

/** One fresh Idempotency-Key per step of each row, made when the page renders: a retry of a step sends the same key. */
function stepKeys<Step extends string>(items: {id: string}[], steps: readonly Step[]): Record<string, Record<Step, string>> {
  return Object.fromEntries(items.map((item) => [item.id, Object.fromEntries(steps.map((step) => [step, crypto.randomUUID()])) as Record<Step, string>]));
}

/**
 * [95] A legal entity's Evidence & Findings tab: its evidence vault, its findings and how long evidence files are kept.
 * What each person may do follows their role on the entity; an archived entity is read only.
 */
export default async function CimaEvidencePage({params, searchParams}: {params: Promise<{entityId: string}>; searchParams?: Promise<Record<string, string | string[] | undefined>>}) {
  const {entityId} = await params;
  const query = (await searchParams) ?? {};
  const opened = (param: string) => (typeof query[param] === 'string' ? query[param] : null);
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [vault, findings, controls, {user}] = await Promise.all([client.listEvidence(entityId), client.listFindings(entityId), client.listEntityControls(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const isOpen = !entity.archivedAt;
  const mayRecord = isOpen && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  // Assets and owners are only offered in the forms of those who may record.
  const [register, roles] = mayRecord ? await Promise.all([client.listEntityAssets(entityId), client.listEntityRoles(entityId)]) : [null, []];
  return (
    <EvidenceView
      entity={entity}
      vault={vault}
      findings={findings}
      controls={controls.controls.filter((control) => !control.isPreview).map((control) => ({id: control.id, controlRef: control.controlRef, label: `${clauseLabel(control)} · ${control.clauseHeading}`}))}
      assets={(register?.assets ?? []).filter((asset) => !asset.removedAt && !asset.app.archivedAt).map((asset) => ({id: asset.id, label: asset.app.name}))}
      owners={[...new Map(roles.filter((role) => !role.removedAt).map((role) => [role.user.id, role.user])).values()]}
      openEvidenceId={opened(EVIDENCE_TAB_PARAM.evidence)}
      openFindingId={opened(EVIDENCE_TAB_PARAM.finding)}
      userId={user?.id ?? null}
      today={todayIn(entity.timeZone, new Date())}
      mayRecord={mayRecord}
      mayApprove={isOpen && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin)}
      mayManage={isOpen && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin)}
      keys={{
        add: crypto.randomUUID(),
        open: crypto.randomUUID(),
        retention: Object.fromEntries(RETENTION_MEASURES.map((measure) => [measure, crypto.randomUUID()])) as Record<(typeof RETENTION_MEASURES)[number], string>,
        evidence: stepKeys(vault.evidence, EVIDENCE_STEPS),
        findings: stepKeys(findings, FINDING_STEPS),
      }}
    />
  );
}
