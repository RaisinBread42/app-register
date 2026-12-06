'use client';

import {useRouter} from 'next/navigation';
import {Button} from '@astryxdesign/core/Button';
import {Drawer} from '@astryxdesign/core/Drawer';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, REPORT_FORMAT, REPORT_STATUS, cimaEntityRoute, cimaReportDownloadRoute, cimaReportPreviewRoute, type CimaReportKind, type ReportFormat} from '@/lib/constants';
import type {LegalEntity, ReportPreview, ReportSnapshot, ReportSummaries} from '@/lib/ui/api-client';
import {CIMA_TAB_EMPTY} from '@/lib/ui/cima';
import {INSPECTION_AID_LABEL, PDF_MORE_NOTE, REPORT_DEFINITION, REPORT_STATUS_LABEL, REPORTS_COPY} from '@/lib/ui/cima-reports';
import type {ReportBlock} from '@/lib/ui/governance-report';
import {formatDate} from '@/lib/ui/register-view';
import {PanelCard} from '../../../../_components/Cards';
import {FormError} from '../../../../_components/FormError';
import {useAction} from '../../../../_components/use-action';
import {approveSnapshotAction, generateSnapshotAction} from './actions';

type Summary = ReportSummaries['reports'][number];
type Props = {
  entity: LegalEntity;
  summaries: ReportSummaries;
  snapshots: ReportSnapshot[];
  preview: (ReportPreview & {snapshotId: string | null}) | null;
  userId: string | null;
  mayRecord: boolean;
  mayApprove: boolean;
  keys: {generate: string; approve: Record<string, string>};
};

/** A download: never a link the browser could prefetch. */
const download = (entityId: string, link: {format: ReportFormat; kind?: CimaReportKind; snapshotId?: string; isRedacted?: boolean}) => window.location.assign(cimaReportDownloadRoute(entityId, link));

function StateLine({tone, label}: {tone: 'success' | 'warning' | 'neutral'; label: string}) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={tone} label={label} />
      <Text>{label}</Text>
    </HStack>
  );
}

const statusLine = (snapshot: ReportSnapshot) =>
  snapshot.status === REPORT_STATUS.approved ? <StateLine tone="success" label={REPORT_STATUS_LABEL[REPORT_STATUS.approved]} /> : <StateLine tone="warning" label={REPORT_STATUS_LABEL[REPORT_STATUS.draft]} />;

/** [106] Reports: the nine reports of the current state first, then the snapshots; one primary action, Generate snapshot. */
export function ReportsView({entity, summaries, snapshots, preview, userId, mayRecord, mayApprove, keys}: Props) {
  const step = useAction();
  const router = useRouter();
  const tabRoute = cimaEntityRoute(entity.id, CIMA_TAB.reports);
  return (
    <VStack gap={6}>
      <PanelCard
        title={REPORTS_COPY.currentHeading}
        subtitle={`${REPORTS_COPY.intro} ${REPORTS_COPY.currentIntro} As of ${formatDate(summaries.asOf)}. ${INSPECTION_AID_LABEL}.`}
        action={
          <HStack gap={2} wrap="wrap">
            <Button label={REPORTS_COPY.exportZip} variant="secondary" onClick={() => download(entity.id, {format: REPORT_FORMAT.zip})} />
            <Button label={REPORTS_COPY.exportRedacted} variant="secondary" onClick={() => download(entity.id, {format: REPORT_FORMAT.zip, isRedacted: true})} />
            {mayRecord && <Button label={REPORTS_COPY.generate} variant="primary" isDisabled={step.isPending} onClick={() => step.run(() => generateSnapshotAction(keys.generate, entity.id))} />}
          </HStack>
        }
        isFlush>
        <VStack gap={2} paddingInline={5} paddingBlockEnd={3}>
          <FormError error={step.error} />
          <Text type="supporting" color="secondary" display="block">
            {REPORTS_COPY.redactedHint}
          </Text>
        </VStack>
        <Table
          aria-label="Inspection reports"
          data={summaries.reports}
          idKey="kind"
          columns={[
            {
              key: 'title',
              header: 'Report',
              width: proportional(3, {minWidth: 220}),
              renderCell: (row: Summary) => <Link href={cimaReportPreviewRoute(entity.id, row.kind)}>{row.title}</Link>,
            },
            {key: 'rowCount', header: 'Records', renderCell: (row: Summary) => String(row.rowCount)},
            {
              key: 'gapCount',
              header: 'Unresolved gaps',
              renderCell: (row: Summary) => (row.gapCount > 0 ? <StateLine tone="warning" label={`${row.gapCount} with gaps`} /> : <Text>{row.rowCount === 0 ? 'Nothing recorded' : 'None recorded'}</Text>),
            },
            {
              key: 'download',
              header: 'Download',
              renderCell: (row: Summary) => (
                <HStack gap={2}>
                  <Button label="PDF" variant="secondary" size="sm" onClick={() => download(entity.id, {format: REPORT_FORMAT.pdf, kind: row.kind})} />
                  <Button label="CSV" variant="secondary" size="sm" onClick={() => download(entity.id, {format: REPORT_FORMAT.csv, kind: row.kind})} />
                </HStack>
              ),
            },
          ]}
        />
      </PanelCard>
      <PanelCard title={REPORTS_COPY.snapshotsHeading} subtitle={REPORTS_COPY.snapshotsIntro} isFlush>
        <Table
          aria-label="Report snapshots"
          data={snapshots}
          idKey="id"
          emptyState={<EmptyState title={CIMA_TAB_EMPTY[CIMA_TAB.reports].title} description={CIMA_TAB_EMPTY[CIMA_TAB.reports].description} isCompact />}
          columns={[
            {key: 'asOf', header: 'As of', renderCell: (row: ReportSnapshot) => formatDate(row.asOf)},
            {key: 'status', header: 'Status', renderCell: statusLine},
            {
              key: 'generated',
              header: 'Generated by',
              width: proportional(2, {minWidth: 160}),
              renderCell: (row: ReportSnapshot) => row.generatedByName,
            },
            {
              key: 'approved',
              header: 'Approved by',
              width: proportional(2, {minWidth: 160}),
              renderCell: (row: ReportSnapshot) => (row.approvedByName && row.approvedAt ? `${row.approvedByName}, ${formatDate(row.approvedAt.slice(0, 10))}` : 'Not approved'),
            },
            {
              key: 'actions',
              header: '',
              width: proportional(3, {minWidth: 260}),
              renderCell: (row: ReportSnapshot) => (
                <HStack gap={2} wrap="wrap">
                  <Link href={cimaReportPreviewRoute(entity.id, summaries.reports[0].kind, row.id)}>{REPORTS_COPY.preview}</Link>
                  <Button label="ZIP" variant="secondary" size="sm" onClick={() => download(entity.id, {format: REPORT_FORMAT.zip, snapshotId: row.id})} />
                  <Button label="Redacted ZIP" variant="secondary" size="sm" onClick={() => download(entity.id, {format: REPORT_FORMAT.zip, snapshotId: row.id, isRedacted: true})} />
                  {mayApprove && row.status === REPORT_STATUS.draft && row.generatedByUserId !== userId && (
                    <Button label={REPORTS_COPY.approve} variant="secondary" size="sm" isDisabled={step.isPending} onClick={() => step.run(() => approveSnapshotAction(keys.approve[row.id], entity.id, row.id))} />
                  )}
                  {mayApprove && row.status === REPORT_STATUS.draft && row.generatedByUserId === userId && (
                    <Text type="supporting" color="secondary">
                      {REPORTS_COPY.ownApproval}
                    </Text>
                  )}
                </HStack>
              ),
            },
          ]}
        />
      </PanelCard>
      {preview && <PreviewDrawer entityId={entity.id} preview={preview} summaries={summaries} onClose={() => router.replace(tabRoute)} />}
    </VStack>
  );
}

function Block({block}: {block: ReportBlock}) {
  const table = block.table;
  return (
    <VStack gap={2}>
      {block.heading && <Heading level={3}>{block.heading}</Heading>}
      {(block.lines ?? []).map((line) => (
        <Text key={line} display="block">
          {line}
        </Text>
      ))}
      {table && table.rows.length > 0 ? (
        <Table
          aria-label={block.heading ?? 'Report table'}
          data={table.rows.map((cells, index) => ({id: String(index), cells}))}
          idKey="id"
          columns={table.columns.map((header, index) => ({key: String(index), header, renderCell: (row: {cells: string[]}) => row.cells[index]}))}
        />
      ) : (
        block.empty && (
          <Text color="secondary" display="block">
            {block.empty}
          </Text>
        )
      )}
      {table && table.more > 0 && <Text type="supporting" color="secondary">{`And ${table.more} more: ${PDF_MORE_NOTE}.`}</Text>}
    </VStack>
  );
}

/** AC4: a report as it will download, beside the tab: its cover first, then the register, gaps, evidence, clauses and exclusions. */
function PreviewDrawer({entityId, preview, summaries, onClose}: {entityId: string; preview: ReportPreview & {snapshotId: string | null}; summaries: ReportSummaries; onClose: () => void}) {
  const {report, kind, snapshotId} = preview;
  const link = {kind, ...(snapshotId ? {snapshotId} : {})};
  return (
    <Drawer isOpen onOpenChange={(next) => !next && onClose()} label={report.title} width={880} padding={5}>
      <VStack gap={5}>
        <VStack gap={1}>
          <Heading level={2}>{report.title}</Heading>
          <Text color="secondary">{snapshotId ? `Snapshot · ${REPORT_STATUS_LABEL[preview.status]}` : `Current state · ${REPORT_STATUS_LABEL[REPORT_STATUS.draft]}`}</Text>
        </VStack>
        <HStack gap={2} wrap="wrap">
          <Button label="Download PDF" variant="primary" onClick={() => download(entityId, {format: REPORT_FORMAT.pdf, ...link})} />
          <Button label="Download CSV" variant="secondary" onClick={() => download(entityId, {format: REPORT_FORMAT.csv, ...link})} />
          <Button label="Redacted PDF" variant="secondary" onClick={() => download(entityId, {format: REPORT_FORMAT.pdf, ...link, isRedacted: true})} />
        </HStack>
        {snapshotId && (
          <HStack gap={2} wrap="wrap">
            {summaries.reports.map((summary) => (
              <Link key={summary.kind} href={cimaReportPreviewRoute(entityId, summary.kind, snapshotId)}>
                {REPORT_DEFINITION[summary.kind].title}
              </Link>
            ))}
          </HStack>
        )}
        <MetadataList>
          {report.cover.map((line) => (
            <MetadataListItem key={line.label} label={line.label}>
              {line.value}
            </MetadataListItem>
          ))}
        </MetadataList>
        {report.sections.map((section) => (
          <VStack key={section.title} gap={2}>
            <Heading level={3}>{section.title}</Heading>
            {section.blocks.map((block, index) => (
              <Block key={index} block={block} />
            ))}
          </VStack>
        ))}
        <HStack gap={2}>
          <Button label={REPORTS_COPY.closePreview} variant="secondary" onClick={onClose} />
        </HStack>
      </VStack>
    </Drawer>
  );
}
