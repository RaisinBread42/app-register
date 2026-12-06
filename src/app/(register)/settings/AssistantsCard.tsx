'use client';

import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ROUTES, SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import {mcpServerUrl} from '@/lib/ui/connected-sources';
import {PanelCard} from '../_components/Cards';
import {CopyButton} from '../_components/CopyButton';

/**
 * [88] AC4 "AI assistants (MCP)": the MCP server's address ([89]), built from this App Register's own address, and which
 * token to give a client (docs/api.md "Which token"): an assistant that connects itself gets an hour-long session its
 * person approves; a client set up by hand holds an API key.
 */
export function AssistantsCard({origin, connectedNow}: {origin: string; connectedNow: number}) {
  const url = mcpServerUrl(origin);
  return (
    <PanelCard title="AI assistants (MCP)" subtitle="Let Claude, Copilot or another assistant read the register and propose changes. You approve each assistant in the browser.">
      <VStack gap={3}>
        <TextInput label="Server URL" value={url} isReadOnly width="100%" />
        <Text size="sm" weight="semibold">
          Which token
        </Text>
        <Text size="sm">
          An assistant that connects itself, with the AI agent guide, needs no token from you: you approve it in the browser, and it works as you for 60 minutes. Its changes are recorded as yours, via the assistant.
        </Text>
        <Text size="sm">A client you set up by hand holds an API key instead: its changes are recorded under the key&apos;s name, with the key&apos;s rights.</Text>
        <VStack gap={0.5}>
          <Text size="sm" weight="semibold">
            {`${connectedNow} ${connectedNow === 1 ? 'assistant' : 'assistants'} connected now`}
          </Text>
          <Text type="supporting" color="secondary">
            Each ends after an hour. See or disconnect them in <Link href={settingsRoute(SETTINGS_SECTION.agents)}>AI agents</Link>.
          </Text>
        </VStack>
        <HStack gap={2} wrap="wrap" vAlign="center">
          <Button label="Download the AI agent guide" variant="secondary" onClick={() => window.location.assign(ROUTES.agentGuide)} />
          <CopyButton label="Copy URL" text={() => url} what="server URL" variant="ghost" />
        </HStack>
      </VStack>
    </PanelCard>
  );
}
