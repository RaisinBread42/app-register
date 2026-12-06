'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CONNECT_A_SOURCE_ANCHOR, CONNECTED_SOURCE_KIND, ROUTES, SOURCE_SYNC_STATUS} from '@/lib/constants';
import type {ConnectedSource} from '@/lib/ui/api-client';
import {SOURCE_COPY, codeLinkLines, failingDescription, failingTitle, feedsLine, fixLabel, isCodeHost, isFixable, nextRunLine, sourceScope, sourcesSummary, statusBadge, statusLine} from '@/lib/ui/connected-sources';
import {PanelCard} from '../_components/Cards';
import {connectionKey} from '../_components/EditDialog';
import {AzureConnectDialog} from './AzureSection';
import {EntraConnectDialog} from './EntraSection';
import {ReplaceTokenDialog} from './SourceTokensSection';

const column = (share: number) => proportional(share, {minWidth: 112});

type Connection = {tenantId: string; clientId: string};

type FixProps = {
  sources: ConnectedSource[];
  /** The server can encrypt a new token or secret (CREDENTIALS_KEY is set); without it the fix waits, like the cards' buttons. */
  isKeySet: boolean;
  rotateKeys: Record<string, string>;
  azure: Connection | null;
  entra: Connection | null;
  connectKeys: {azure: string; entra: string};
};

/**
 * [88] AC2: each failing source leads Sources and syncing, saying what is wrong (the connector's message, which says how
 * to fix it), how many applications are not being updated, and that what was read before is kept. The first fix (a new
 * token or secret) is the page's one primary action; it opens the same dialog as the source's own card. A revoked token
 * still used has no button: its message says to add a token that can read the Code links ([143]), linked once it is connected.
 */
export function FailingSources({sources, isKeySet, rotateKeys, azure, entra, connectKeys}: FixProps) {
  const [fixing, setFixing] = useState<ConnectedSource | null>(null);
  const failing = sources.filter((source) => source.status === SOURCE_SYNC_STATUS.failing);
  if (failing.length === 0) {
    return null;
  }
  const primary = failing.find(isFixable);
  const close = () => setFixing(null);
  const token = fixing && isCodeHost(fixing.kind) ? {id: fixing.id, label: fixing.scope ?? SOURCE_COPY[fixing.kind].name} : null;
  return (
    <VStack gap={3}>
      {failing.map((source) => (
        <Banner
          key={source.id}
          status="error"
          title={failingTitle(source)}
          description={failingDescription(source)}
          endContent={
            isFixable(source) ? <Button label={fixLabel(source.kind)} variant={source === primary ? 'primary' : 'secondary'} isDisabled={!isKeySet} onClick={() => setFixing(source)} /> : undefined
          }
          collapsible={false}
        />
      ))}
      <ReplaceTokenDialog credential={token} rotateKey={token ? rotateKeys[token.id] : ''} onClose={close} />
      <AzureConnectDialog key={connectionKey(azure)} azure={azure} connectKey={connectKeys.azure} isOpen={fixing?.kind === CONNECTED_SOURCE_KIND.azure} onClose={close} />
      <EntraConnectDialog key={connectionKey(entra)} connection={entra} connectKey={connectKeys.entra} isOpen={fixing?.kind === CONNECTED_SOURCE_KIND.entra} onClose={close} />
    </VStack>
  );
}

/**
 * [88] AC1: every connected source in one table, failing first: what it reads, how its last read went and when, when it
 * runs next, and how many applications it feeds. [143] A code host's row names the applications it cannot read: a Code
 * link no token reads, or none at all; and one line says how deploy reports and repository reads combine. "Connect a
 * source" goes down to the connector cards; it is the page's primary action only when nothing is failing and the plan has room.
 */
export function ConnectedSourcesSection({sources, now, isConnectPrimary}: {sources: ConnectedSource[]; now: string; isConnectPrimary: boolean}) {
  const at = new Date(now);
  return (
    <PanelCard title="Connected sources" subtitle={`${sourcesSummary(sources)}. App Register never changes anything in a source.`} isFlush>
      <Table
        aria-label="Connected sources"
        data={sources}
        idKey="id"
        verticalAlign="top"
        columns={[
          {
            key: 'kind',
            header: 'Source',
            width: column(1.3),
            renderCell: (source: ConnectedSource) => (
              <VStack gap={0.5}>
                <Text size="sm" weight="semibold">
                  {SOURCE_COPY[source.kind].name}
                </Text>
                {sourceScope(source) && (
                  <Text type="supporting" color="secondary">
                    {sourceScope(source)}
                  </Text>
                )}
              </VStack>
            ),
          },
          {key: 'reads', header: 'What it reads', width: column(1.5), renderCell: (source: ConnectedSource) => <Text size="sm">{SOURCE_COPY[source.kind].reads}</Text>},
          {
            key: 'status',
            header: 'Status',
            width: column(1.4),
            renderCell: (source: ConnectedSource) => (
              <VStack gap={1} hAlign="start">
                <Badge label={statusBadge(source).label} variant={statusBadge(source).variant} />
                <Text type="supporting" color="secondary">
                  {statusLine(source, at)}
                </Text>
              </VStack>
            ),
          },
          {key: 'nextRunAt', header: 'Next run', width: column(1.1), renderCell: (source: ConnectedSource) => <Text size="sm">{nextRunLine(source, at)}</Text>},
          {
            key: 'appsFed',
            header: 'Feeds',
            width: column(1.3),
            renderCell: (source: ConnectedSource) => (
              <VStack gap={0.5}>
                <Text size="sm">{feedsLine(source)}</Text>
                {codeLinkLines(source).map((line) => (
                  <Text key={line} type="supporting" color="secondary">
                    {line}
                  </Text>
                ))}
              </VStack>
            ),
          },
        ]}
      />
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" paddingInline={5} paddingBlock={4}>
        <VStack gap={1} style={{flex: '1 1 20rem', minWidth: 0}}>
          <Text type="supporting" color="secondary">
            New applications and services a read finds wait for your OK in <Link href={ROUTES.changes}>New this week</Link>; facts like versions are recorded by themselves.
          </Text>
          <Text type="supporting" color="secondary">
            Deploy reports and repository reads combine: while an application reports production deploys, its versions come from them, and its repository read shows what is coming.
          </Text>
        </VStack>
        <Button label="Connect a source" variant={isConnectPrimary ? 'primary' : 'secondary'} href={`#${CONNECT_A_SOURCE_ANCHOR}`} />
      </HStack>
    </PanelCard>
  );
}
