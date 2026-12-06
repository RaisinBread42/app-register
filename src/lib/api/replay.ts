import {RESOURCE_KIND} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {listApiKeys} from '@/lib/services/api-keys';
import {getApp} from '@/lib/services/apps';
import {getDependency} from '@/lib/services/dependencies';
import {NotFoundError} from '@/lib/services/errors';
import {getHosting} from '@/lib/services/hosting';
import type {WrittenResource} from '@/lib/services/idempotency';
import {getAlert} from '@/lib/services/notice-alerts';
import {getMatch, getNotice} from '@/lib/services/notices';
import {getUser} from '@/lib/services/users';
import {getPerson} from '@/lib/services/people';
import {getRelationship} from '@/lib/services/relationships';
import {getProposal} from '@/lib/services/change-log';
import {getEntraConnection} from '@/lib/services/entra-sync';
import {getAzureConnection} from '@/lib/services/azure-sync';
import {addedWithoutRepository} from '@/lib/services/discovery';
import {getAccess} from '@/lib/services/app-access';
import {personFootprint} from '@/lib/services/leavers';
import {getEntityRole, getLegalEntity} from '@/lib/services/legal-entities';
import {getArrangement, getProvider} from '@/lib/services/cima-providers';
import {getRiskById, riskPolicyOf} from '@/lib/services/cima-risks';
import {contractReminders, getAgreement} from '@/lib/services/cima-contracts';
import {calendarReminders, getCalendarDelivery} from '@/lib/services/cima-calendar';
import {getControlPackById, getEntityControlById} from '@/lib/services/control-packs';
import {getEntityAsset} from '@/lib/services/entity-assets';
import {getIncident} from '@/lib/services/cima-incidents';
import {getEvidenceById, listRetention} from '@/lib/services/cima-evidence';
import {getFindingById} from '@/lib/services/cima-findings';
import {getAssessmentRegister} from '@/lib/services/cima-assessments';
import {getSecurityOverview, getSecurityTaskById} from '@/lib/services/cima-security';
import {getContinuityPlanById, getExerciseById, getExitTaskById} from '@/lib/services/cima-continuity';
import {getSnapshotById} from '@/lib/services/cima-report-snapshots';
import {getShareLink} from '@/lib/services/share-links';
import {listCredentials} from '@/lib/services/source-sync';
import {getInvitation, getWorkspace} from '@/lib/services/workspaces';

/**
 * The response body for a repeated POST or PATCH: the resource the first run
 * answered about, read again as it is now, in the shape that route answers
 * with. A resource that has since been deleted is a 404, like any read.
 * An API key replay never includes the secret (it was shown only on first create).
 * `userId`: [93] the signed-in caller, whose own role a legal entity answers with (null for an API key).
 */
export async function replayBody(db: AppDatabase, workspaceId: string, resource: WrittenResource, userId: string | null = null): Promise<unknown> {
  switch (resource.kind) {
    case RESOURCE_KIND.app:
      return {app: await getApp(db, workspaceId, resource.id)};
    case RESOURCE_KIND.person:
      return {person: await getPerson(db, workspaceId, resource.id)};
    case RESOURCE_KIND.dependency:
      return {dependency: await getDependency(db, workspaceId, resource.id)};
    case RESOURCE_KIND.hosting:
      return {hosting: await getHosting(db, workspaceId, resource.id)};
    case RESOURCE_KIND.noticeAlert:
      return {alert: await getAlert(db, workspaceId, resource.id)};
    case RESOURCE_KIND.noticeMatch:
      return {match: await getMatch(db, workspaceId, resource.id)};
    case RESOURCE_KIND.notice:
      return {notice: await getNotice(db, workspaceId, resource.id)};
    case RESOURCE_KIND.user:
      return {user: await getUser(db, workspaceId, resource.id)};
    case RESOURCE_KIND.relationship:
      return {relationship: await getRelationship(db, workspaceId, resource.id)};
    case RESOURCE_KIND.proposal:
      return {proposal: await getProposal(db, workspaceId, resource.id)};
    case RESOURCE_KIND.access:
      return {access: await getAccess(db, workspaceId, resource.id)};
    case RESOURCE_KIND.handOver:
      // The hand-over is for Admins only, who may read every entity's arrangements.
      return {footprint: await personFootprint(db, workspaceId, resource.id, {userId, isTenantAdmin: true})};
    case RESOURCE_KIND.workspace:
      return {workspace: await getWorkspace(db, resource.id)};
    case RESOURCE_KIND.invitation:
      return {invitation: await getInvitation(db, workspaceId, resource.id)};
    case RESOURCE_KIND.azureConnection: {
      const azure = await getAzureConnection(db, workspaceId);
      if (!azure) {
        throw new NotFoundError('Azure is not connected');
      }
      return {azure};
    }
    case RESOURCE_KIND.legalEntity:
      return {entity: await getLegalEntity(db, workspaceId, resource.id, userId)};
    case RESOURCE_KIND.entityRole:
      return {role: await getEntityRole(db, workspaceId, resource.id)};
    case RESOURCE_KIND.cimaProvider:
      return {provider: await getProvider(db, workspaceId, resource.id)};
    case RESOURCE_KIND.cimaArrangement:
      return {arrangement: await getArrangement(db, workspaceId, resource.id)};
    case RESOURCE_KIND.cimaRisk:
      return {risk: await getRiskById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.cimaRiskPolicy:
      return {policy: await riskPolicyOf(db, workspaceId, resource.id)};
    case RESOURCE_KIND.cimaAgreement:
      return {agreement: await getAgreement(db, workspaceId, resource.id)};
    case RESOURCE_KIND.contractReminders:
      return {reminders: await contractReminders(db, workspaceId, resource.id)};
    case RESOURCE_KIND.calendarReminders:
      return {reminders: await calendarReminders(db, workspaceId, resource.id)};
    case RESOURCE_KIND.calendarDelivery:
      return {delivery: await getCalendarDelivery(db, workspaceId, resource.id)};
    case RESOURCE_KIND.controlPack:
      return {pack: await getControlPackById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.entityControl:
      return {control: await getEntityControlById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.entityAsset:
      return {asset: await getEntityAsset(db, workspaceId, resource.id)};
    case RESOURCE_KIND.cimaIncident:
      return {incident: await getIncident(db, workspaceId, resource.id)};
    case RESOURCE_KIND.evidence:
      return {evidence: await getEvidenceById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.finding:
      return {finding: await getFindingById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.continuityPlan:
      return {plan: await getContinuityPlanById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.recoveryExercise:
      return {exercise: await getExerciseById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.exitTask:
      return {exitTask: await getExitTaskById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.evidenceRetention:
      return {retention: await listRetention(db, workspaceId, resource.id)};
    case RESOURCE_KIND.reportSnapshot:
      return {snapshot: await getSnapshotById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.cimaAssessments:
      return {register: await getAssessmentRegister(db, workspaceId, resource.id)};
    case RESOURCE_KIND.securityTask:
      return {task: await getSecurityTaskById(db, workspaceId, resource.id)};
    case RESOURCE_KIND.securityTasks:
      return {tasks: (await getSecurityOverview(db, workspaceId, resource.id)).tasks};
    case RESOURCE_KIND.shareLink:
      return {shareLink: {...(await getShareLink(db, workspaceId, resource.id)), token: null, url: null}};
    case RESOURCE_KIND.dependencyImport:
    case RESOURCE_KIND.appImport:
    case RESOURCE_KIND.accessImport:
    case RESOURCE_KIND.securityImport:
      return {import: resource.counts};
    case RESOURCE_KIND.discoveryAdd:
      return {import: resource.counts, withoutRepository: await addedWithoutRepository(db, workspaceId)};
    case RESOURCE_KIND.apiKey: {
      const apiKey = (await listApiKeys(db, workspaceId)).find((row) => row.id === resource.id);
      if (!apiKey) {
        throw new NotFoundError('API key not found');
      }
      return {apiKey: {...apiKey, key: null}};
    }
    case RESOURCE_KIND.entraConnection: {
      const connection = await getEntraConnection(db, workspaceId);
      if (!connection) {
        throw new NotFoundError('Microsoft Entra ID is not connected');
      }
      return {connection};
    }
    case RESOURCE_KIND.sourceCredential: {
      const credential = (await listCredentials(db, workspaceId)).find((row) => row.id === resource.id);
      if (!credential) {
        throw new NotFoundError('Token not found');
      }
      return {credential};
    }
  }
}
