'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Code} from '@astryxdesign/core/Code';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Table, proportional, useTableRowExpansion} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import type {DeployHistory, DeployReport} from '@/lib/ui/api-client';
import {changesSummary, deployFactWords, deploysHref, differenceWords, differencesLine, noDeploysWords, shortCommit, unlistedFactCount} from '@/lib/ui/deploys';
import {formatDateTime, timeAgo} from '@/lib/ui/register-view';
import {FootNote, PanelCard} from '../../_components/Cards';
import {CopyButton} from '../../_components/CopyButton';

const column = (share: number, minWidth = 96) => proportional(share, {minWidth});

type Props = {
  appId: string;
  /** One page of the app's deploy reports (null when it could not be read). */
  deploys: DeployHistory | null;
  /** An older page, opened from "Older deploys". */
  isOlderPage: boolean;
  isArchived: boolean;
  /** An Admin sets up the deploy step in Settings; a Member is told to ask one. */
  isAdmin: boolean;
  now: Date;
};

/**
 * [128] Deploys: the app's deploy reports, newest first, as rows (when, environment, build, component, commit and what it
 * changed); each row opens to its changes, or to what another environment ran differently from production (every row
 * opens, so the columns line up). Read-only, so no primary action of its own. The latest 20, then "Older deploys" a page
 * at a time.
 */
export function DeploysTab({appId, deploys, isOlderPage, isArchived, isAdmin, now}: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const expansion = useTableRowExpansion<DeployReport>({
    expandedKeys: expanded,
    onToggle: (key) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        return next;
      }),
    getRowKey: (report) => report.id,
    getRowLabel: (report) => `build ${report.buildId} to ${report.environment}`,
    renderExpanded: (report) => <DeployChanges report={report} />,
  });

  if (!deploys) {
    return <EmptyState title="Deploys could not be loaded" description="Reload the page to try again; the rest of this page is current." isCompact />;
  }
  if (deploys.reports.length === 0 && !isOlderPage) {
    const words = noDeploysWords(isArchived, isAdmin);
    const action = words.settingsHref ? <Button label="Set up deploy reports" variant="secondary" size="sm" href={words.settingsHref} /> : undefined;
    return <EmptyState title={words.title} description={words.description} actions={action} isCompact />;
  }
  return (
    <PanelCard title="Deploys" subtitle="What each pipeline reported, newest first. Only a production deploy changes the packages; another environment's lists what it runs differently." isFlush>
      <Table
        aria-label="Deploys of this application"
        data={deploys.reports}
        idKey="id"
        plugins={{expansion}}
        verticalAlign="top"
        columns={[
          {
            key: 'receivedAt',
            header: 'Received',
            width: column(1.3),
            renderCell: (report: DeployReport) => (
              <VStack gap={0.5}>
                <Text size="sm">{timeAgo(report.receivedAt, now)}</Text>
                <Text type="supporting" color="secondary">
                  {formatDateTime(report.receivedAt)}
                </Text>
              </VStack>
            ),
          },
          {key: 'environment', header: 'Environment', width: column(1, 128), renderCell: (report: DeployReport) => report.environment},
          {key: 'buildId', header: 'Build', width: column(0.9), renderCell: (report: DeployReport) => report.buildId},
          {key: 'component', header: 'Component', width: column(0.9), renderCell: (report: DeployReport) => report.component},
          {
            key: 'commit',
            header: 'Commit',
            width: column(1.1),
            renderCell: (report: DeployReport) => (
              <HStack gap={1} vAlign="center">
                <Code>{shortCommit(report.commit)}</Code>
                <CopyButton label={`Copy commit ${shortCommit(report.commit)}`} text={() => report.commit} what="commit" variant="ghost" size="sm" isIconOnly />
              </HStack>
            ),
          },
          {
            key: 'changes',
            header: 'What it changed',
            width: column(1.6),
            renderCell: (report: DeployReport) => {
              const differences = differencesLine(report.differencesFromProduction.count);
              return (
                <VStack gap={0.5}>
                  <Text size="sm">{changesSummary(report.changes)}</Text>
                  {differences && (
                    <Text type="supporting" color="secondary">
                      {differences}
                    </Text>
                  )}
                </VStack>
              );
            },
          },
        ]}
      />
      {(deploys.nextCursor || isOlderPage) && (
        <HStack gap={4} paddingInline={5} paddingBlock={4} wrap="wrap">
          {isOlderPage && <Link href={deploysHref(appId)}>Back to the newest</Link>}
          {deploys.nextCursor && <Link href={deploysHref(appId, deploys.nextCursor)}>Older deploys</Link>}
        </HStack>
      )}
    </PanelCard>
  );
}

/**
 * What one deploy changed, from its facts: packages added, removed or moved, and the notices it resolved. Another
 * environment's deploy changed nothing: it lists what it ran differently from production instead.
 */
function DeployChanges({report}: {report: DeployReport}) {
  const more = unlistedFactCount(report);
  const differences = report.differencesFromProduction.packages;
  return (
    <VStack gap={1} paddingBlock={2}>
      {report.facts.length === 0 && differences.length === 0 && (
        <Text size="sm" color="secondary">
          {changesSummary(report.changes)}
        </Text>
      )}
      {report.facts.map((fact) => {
        const {verb, code} = deployFactWords(fact);
        return (
          <Text key={fact.id} size="sm">
            {verb && `${verb} `}
            <Code>{code}</Code>
          </Text>
        );
      })}
      {differences.map((difference) => {
        const {lead, code, tail} = differenceWords(difference);
        return (
          <Text key={difference.id} size="sm">
            {`${lead} `}
            <Code>{code}</Code>
            {tail && ` ${tail}`}
          </Text>
        );
      })}
      {more > 0 && <FootNote>{`and ${more} more`}</FootNote>}
    </VStack>
  );
}
