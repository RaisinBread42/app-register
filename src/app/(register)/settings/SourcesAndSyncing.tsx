'use client';

import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CONNECT_A_SOURCE_ANCHOR, CONNECTED_SOURCE_KIND, PLAN_ALLOWANCE, SOURCE_PROVIDERS, type ConnectedSourceKind, type SourceProvider} from '@/lib/constants';
import type {AzureConnection, ConnectedSource, EntraConnection, MonitoringSource, SourceCredential} from '@/lib/ui/api-client';
import {isFixable} from '@/lib/ui/connected-sources';
import {UpgradeCard} from '../_components/UpgradeCard';
import {AssistantsCard} from './AssistantsCard';
import {AzureSection} from './AzureSection';
import {ConnectedSourcesSection, FailingSources} from './ConnectedSourcesSection';
import {EntraSection, isUncheckedSecret} from './EntraSection';
import {MonitoringSourcesSection} from './MonitoringSourcesSection';
import {SourceTokensSection} from './SourceTokensSection';
import {SyncOnDeployCard} from './SyncOnDeployCard';

type Props = {
  connected: ConnectedSource[];
  credentials: SourceCredential[];
  /** The server can encrypt tokens and secrets (CREDENTIALS_KEY). */
  isKeySet: boolean;
  azure: AzureConnection | null;
  entra: {connection: EntraConnection | null; isKeySet: boolean};
  /** The active applications an Azure resource can be linked to. */
  apps: {id: string; name: string}[];
  publicSources: MonitoringSource[];
  /** [83] The free plan's connected sources are all used, or null. */
  fullSources: {used: number; limit: number} | null;
  /** This App Register's own address, for the deploy step and the MCP server. */
  origin: string;
  now: string;
  /**
   * Idempotency-Keys, made by the page on the server for each render, so a retry sends the same key. A source's fix in
   * the failing banner and its card share one key: both send the same rotate or connect.
   */
  keys: SourcesKeys;
};

export type SourcesKeys = {
  add: Record<SourceProvider, string>;
  rotate: Record<string, string>;
  revoke: Record<string, string>;
  connect: {azure: string; entra: string};
  disconnectEntra: string;
};

/**
 * [88] Settings › Sources and syncing for an Admin: a failing source first with its fix, then every connected source,
 * how to sync on every deploy and how to connect an AI assistant, then the connector cards ([42], [43], [86], [87]) and
 * the public sources. One primary action: the first failing source's fix (a revoked token has none: its applications are
 * relinked one by one), else Entra ID's Check now once its secret was replaced, else the upgrade card's ([83]), else
 * Connect a source.
 */
export function SourcesAndSyncing({connected, credentials, isKeySet, azure, entra, apps, publicSources, fullSources, origin, now, keys}: Props) {
  const isFixFirst = connected.some(isFixable);
  const isCheckFirst = !isFixFirst && entra.connection !== null && entra.connection.isConnected && isUncheckedSecret(entra.connection);
  const ofKind = (kind: ConnectedSourceKind) => connected.find((source) => source.kind === kind);
  return (
    <VStack gap={6}>
      <FailingSources
        sources={connected}
        isKeySet={isKeySet}
        rotateKeys={keys.rotate}
        azure={azure}
        entra={entra.connection?.isConnected ? entra.connection : null}
        connectKeys={keys.connect}
      />
      {fullSources && <UpgradeCard kind={PLAN_ALLOWANCE.sources} used={fullSources.used} limit={fullSources.limit} isPrimary={!isFixFirst && !isCheckFirst} />}
      <ConnectedSourcesSection sources={connected} now={now} isConnectPrimary={!isFixFirst && !isCheckFirst && !fullSources} />
      <HStack gap={6} wrap="wrap" vAlign="start">
        <VStack style={{flex: '3 1 26rem', minWidth: 0}}>
          <SyncOnDeployCard origin={origin} reportingApps={ofKind(CONNECTED_SOURCE_KIND.deployReports)?.appsFed ?? 0} />
        </VStack>
        <VStack style={{flex: '2 1 20rem', minWidth: 0}}>
          <AssistantsCard origin={origin} connectedNow={ofKind(CONNECTED_SOURCE_KIND.mcp)?.connectedNow ?? 0} />
        </VStack>
      </HStack>
      <VStack gap={1}>
        <Heading level={2} id={CONNECT_A_SOURCE_ANCHOR}>
          Connect a source
        </Heading>
        <Text color="secondary">Each source is read-only. Its card says exactly what is read before you connect it.</Text>
      </VStack>
      {SOURCE_PROVIDERS.map((provider) => (
        <SourceTokensSection
          key={provider}
          provider={provider}
          credentials={credentials.filter((credential) => credential.provider === provider)}
          isKeySet={isKeySet}
          isFull={fullSources !== null}
          addKey={keys.add[provider]}
          rotateKeys={keys.rotate}
          revokeKeys={keys.revoke}
        />
      ))}
      <AzureSection azure={azure} isKeySet={isKeySet} isFull={fullSources !== null} connectKey={keys.connect.azure} apps={apps} />
      <EntraSection connection={entra.connection} isKeySet={entra.isKeySet} isFull={fullSources !== null} keys={{connect: keys.connect.entra, disconnect: keys.disconnectEntra}} isCheckPrimary={isCheckFirst} />
      <VStack gap={1}>
        <Heading level={2}>Public sources</Heading>
        <Text color="secondary">The public feeds every workspace is checked against. Nothing to connect: they need no token.</Text>
      </VStack>
      <MonitoringSourcesSection sources={publicSources} />
    </VStack>
  );
}
