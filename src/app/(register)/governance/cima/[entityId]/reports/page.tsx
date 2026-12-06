import {CIMA_REPORT_KINDS, ENTITY_ACTION, MEMBER_ROLE, REPORT_DOWNLOAD_PARAM, REPORT_PREVIEW_PARAM, mayOnEntity, type CimaReportKind} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {loadEntity} from '../load-entity';
import {ReportsView} from './ReportsView';

const isReportKind = (value: string | null): value is CimaReportKind => value !== null && (CIMA_REPORT_KINDS as readonly string[]).includes(value);

/**
 * [106] A legal entity's Reports tab: the nine inspection reports of its current state (each previewed before download, as
 * PDF or CSV, or all of them as the ZIP bundle, redacted when asked), and its snapshots, each a draft until someone other
 * than who generated it approves it. `?preview=<kind>&snapshot=<id>` opens one report's preview beside the tab.
 */
export default async function CimaReportsPage({params, searchParams}: {params: Promise<{entityId: string}>; searchParams?: Promise<Record<string, string | string[] | undefined>>}) {
  const {entityId} = await params;
  const query = (await searchParams) ?? {};
  const opened = (param: string) => (typeof query[param] === 'string' ? query[param] : null);
  const entity = await loadEntity(entityId);
  const client = apiClient();
  const [summaries, snapshots, {user}] = await Promise.all([client.getReportSummaries(entityId), client.listReportSnapshots(entityId), client.currentSession()]);
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  const isOpen = !entity.archivedAt;
  const kind = opened(REPORT_PREVIEW_PARAM);
  const asked = opened(REPORT_DOWNLOAD_PARAM.snapshot);
  const snapshotId = snapshots.some((snapshot) => snapshot.id === asked) ? asked : null;
  const preview = isReportKind(kind) ? await client.previewReport(entityId, kind, snapshotId) : null;
  return (
    <ReportsView
      entity={entity}
      summaries={summaries}
      snapshots={snapshots}
      preview={preview && {...preview, snapshotId}}
      userId={user?.id ?? null}
      mayRecord={isOpen && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin)}
      mayApprove={isOpen && mayOnEntity(ENTITY_ACTION.approve, entity.myRole, isAdmin)}
      keys={{generate: crypto.randomUUID(), approve: Object.fromEntries(snapshots.map((snapshot) => [snapshot.id, crypto.randomUUID()]))}}
    />
  );
}
