'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {DISCOVERY_SOURCE, ROUTES, SETTINGS_SECTION, settingsRoute, SYNC_SOURCE_LABEL, type DiscoverySource} from '@/lib/constants';
import type {AppImportCounts, DiscoveryOutcome, DiscoverySourceView} from '@/lib/ui/api-client';
import {findApplicationsAction} from '../actions';
import {AppIcon} from '../_components/AppIdentity';
import {FormError} from '../_components/FormError';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';
import {useAction} from '../_components/use-action';
import {ImportApplicationsDialog} from '../applications/ImportApplicationsDialog';

/** What each source is called and reads, in one line (AC1: read-only). */
const SOURCE_COPY: Record<DiscoverySource, {name: string; icon: string; reads: string}> = {
  [DISCOVERY_SOURCE.github]: {name: 'GitHub organisation', icon: 'Git Hub', reads: 'Reads repositories, their package files and latest commit. Read-only.'},
  [DISCOVERY_SOURCE.azureDevOps]: {name: 'Azure DevOps', icon: 'Azure DevOps', reads: 'Reads a project’s repositories, their package files and latest push. Read-only.'},
  [DISCOVERY_SOURCE.azure]: {name: 'Azure subscriptions', icon: 'Azure', reads: 'Reads the App Services, Function Apps, Container Apps and databases your subscriptions run. Read-only.'},
  [DISCOVERY_SOURCE.entraId]: {name: 'Microsoft Entra ID', icon: 'Entra ID', reads: 'Reads the SaaS apps your staff sign in to, and how many people use each. Read-only.'},
  [DISCOVERY_SOURCE.csv]: {name: 'Spreadsheet (CSV)', icon: 'Spreadsheet', reads: 'Reads the applications you already keep in a spreadsheet. Nothing is sent back.'},
  [DISCOVERY_SOURCE.aiAgent]: {name: 'Ask your AI assistant', icon: 'AI', reads: 'Your assistant connects after you approve it, and adds what it knows about with you.'},
};

/** Where an Admin connects each source that needs one: its Settings section. */
const CONNECTABLE: readonly DiscoverySource[] = [DISCOVERY_SOURCE.github, DISCOVERY_SOURCE.azureDevOps, DISCOVERY_SOURCE.azure, DISCOVERY_SOURCE.entraId];

/** "harbour-digital · 41 repositories", "23 SaaS apps", "12 resources", "… · first 100 of 150 repositories" at the cap, or just the name before the first read. */
function connectedLine(source: DiscoverySource, {name, found, isCapped, total}: {name: string | null; found: number | null; isCapped: boolean; total: number | null}): string {
  const what = CONNECTED_WHAT[source] ?? 'repositories';
  const count = found === null ? null : isCapped ? `first ${found} of ${total ?? `more than ${found}`} ${what}` : `${found} ${what}`;
  return [name, count].filter(Boolean).join(' · ') || 'Connected';
}

/** What a connection counts, when it is not repositories. */
const CONNECTED_WHAT: Partial<Record<DiscoverySource, string>> = {[DISCOVERY_SOURCE.entraId]: 'SaaS apps', [DISCOVERY_SOURCE.azure]: 'resources'};

type Props = {sources: DiscoverySourceView[]; isAdmin: boolean; importKey: string};

/** [84] "Where are your apps?" (mockup 1): one card per source, then one primary: find the applications in them. */
export function GetStartedView({sources, isAdmin, importKey}: Props) {
  const router = useRouter();
  const find = useAction();
  const [isImporting, setIsImporting] = useState(false);
  // A source that could not be read says so here, never as "nothing found" on the review.
  const [failed, setFailed] = useState<DiscoveryOutcome[]>([]);
  const afterFind = ({outcomes = []}: {outcomes?: DiscoveryOutcome[]}) => {
    const notRead = outcomes.filter((outcome) => !outcome.isOk);
    setFailed(notRead);
    if (notRead.length === 0) {
      router.push(ROUTES.getStartedReview);
    }
  };
  const connected = sources.filter((source) => source.connections.length > 0).length;
  const connectedSources = `${connected} ${connected === 1 ? 'source' : 'sources'}`;
  const imported = (counts: AppImportCounts) => {
    if (counts.added > 0) {
      router.push(ROUTES.applications);
    }
  };
  return (
    <PageFrame crumbs={[{label: 'Get started'}, {label: 'Where are your apps?'}]}>
      <PageHeader title="Where are your apps?" description="Connect the places you already keep them. We only read: nothing is changed, and you choose what is added." />
      {failed.length > 0 && (
        <Banner
          status="warning"
          title={`Could not read ${failed.length === 1 ? 'one source' : `${failed.length} sources`}`}
          description={failed.map((outcome) => `${SYNC_SOURCE_LABEL[outcome.source]}${outcome.name ? ` (${outcome.name})` : ''}: ${outcome.error}`).join(' · ')}
          collapsible={false}
          endContent={<Button label="Review what was found" variant="secondary" size="sm" onClick={() => router.push(ROUTES.getStartedReview)} />}
        />
      )}
      <Card elevation="med" padding={0} style={{overflow: 'hidden'}}>
        <VStack gap={0}>
          <VStack padding={6}>
            <Grid columns={{minWidth: 300, max: 3}} gap={4}>
              {sources.map((source) => (
                <SourceCard key={source.source} source={source} onUpload={() => setIsImporting(true)} />
              ))}
            </Grid>
          </VStack>
          <Divider />
          <HStack gap={4} paddingInline={6} paddingBlock={5} hAlign="between" vAlign="center" wrap="wrap" style={{background: 'var(--color-background-muted)'}}>
            <VStack gap={0.5}>
              <Text weight="semibold">{`${connectedSources} connected`}</Text>
              <Text type="supporting" color="secondary">
                {isAdmin
                  ? 'Next, you see everything we found and tick what to add. You can connect more sources later in Settings.'
                  : 'An Admin connects sources and adds what they find. You can see what was found.'}
              </Text>
              <FormError error={find.error} />
            </VStack>
            {isAdmin ? (
              <Button
                label={`Find my applications in ${connectedSources}`}
                variant="primary"
                size="lg"
                isDisabled={connected === 0}
                isLoading={find.isPending}
                onClick={() => find.run(() => findApplicationsAction(), afterFind)}
              />
            ) : (
              <Button label="See what was found" variant="primary" size="lg" onClick={() => router.push(ROUTES.getStartedReview)} />
            )}
          </HStack>
        </VStack>
      </Card>
      <Text type="supporting" color="secondary">
        Prefer to start small? Add one application by hand from Applications. Nothing is watched until an application is added.
      </Text>
      <ImportApplicationsDialog isOpen={isImporting} onClose={() => setIsImporting(false)} idempotencyKey={importKey} onImported={imported} />
    </PageFrame>
  );
}

function SourceCard({source, onUpload}: {source: DiscoverySourceView; onUpload: () => void}) {
  const router = useRouter();
  const copy = SOURCE_COPY[source.source];
  const isConnected = source.connections.length > 0;
  const settings = settingsRoute(SETTINGS_SECTION.sources);
  const connect = () => {
    if (source.source === DISCOVERY_SOURCE.csv) {
      onUpload();
    } else if (source.source === DISCOVERY_SOURCE.aiAgent) {
      // [59] The existing agent connection: the guide the agent follows to ask, and the person approves in the browser.
      window.location.assign(ROUTES.agentGuide);
    } else {
      router.push(settings);
    }
  };
  return (
    <Card padding={5} height="100%" style={isConnected ? {borderColor: 'var(--color-accent)', background: 'var(--color-accent-muted)'} : undefined}>
      <VStack gap={4} vAlign="between" height="100%">
        <VStack gap={3}>
          <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
            <HStack gap={3} vAlign="center">
              <AppIcon appId={source.source} name={copy.icon} version={null} />
              <Heading level={3}>{copy.name}</Heading>
            </HStack>
            {isConnected && <Badge label="Connected" variant="success" />}
          </HStack>
          <Text color="secondary">{copy.reads}</Text>
        </VStack>
        {isConnected ? (
          <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
            <VStack gap={0}>
              {source.connections.map((connection, index) => (
                <Text key={index} size="sm" weight="semibold">
                  {connectedLine(source.source, connection)}
                </Text>
              ))}
            </VStack>
            <Button label="Change" variant="ghost" size="sm" onClick={() => router.push(settings)} />
          </HStack>
        ) : (
          <HStack>
            <Button
              label={source.source === DISCOVERY_SOURCE.csv ? 'Upload a CSV file' : 'Connect'}
              variant="secondary"
              size="sm"
              tooltip={CONNECTABLE.includes(source.source) ? 'In Settings › Sources and syncing (an Admin)' : undefined}
              onClick={connect}
            />
          </HStack>
        )}
      </VStack>
    </Card>
  );
}
