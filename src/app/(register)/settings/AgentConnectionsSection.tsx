'use client';

import {useState} from 'react';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Table, proportional} from '@astryxdesign/core/Table';
import {VStack} from '@astryxdesign/core/VStack';
import type {AgentSession} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {revokeAgentSessionAction} from '../actions';
import {PanelCard} from '../_components/Cards';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

const column = (share: number) => proportional(share, {minWidth: 72});
const DISCONNECT = 'Disconnect';

type Props = {sessions: AgentSession[]; isAdmin: boolean};

/** [59] The AI agents connected right now: a Member sees their own, an Admin everyone's. Disconnecting one stops it at once. */
export function AgentConnectionsSection({sessions, isAdmin}: Props) {
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const revoke = useAction();
  const target = sessions.find((session) => session.id === revokeId);

  return (
    <VStack gap={5}>
      <PanelCard
        title="AI agents"
        subtitle={isAdmin ? 'Agents connected to anyone’s account in this workspace' : 'Agents connected to your account'}
        isFlush>
        <Table
          aria-label="AI agents"
          data={sessions}
          idKey="id"
          hasHover
          emptyState={
            <EmptyState
              title="No AI agents connected"
              description="To connect one, download the AI agent guide from Applications and give the file to your agent. You approve it in the browser; no key goes in the chat."
              isCompact
            />
          }
          columns={[
            {key: 'agentName', header: 'Agent', width: column(1.2)},
            {key: 'userName', header: 'Acts as', width: column(1.2)},
            {key: 'startedAt', header: 'Connected', width: column(1), renderCell: (session: AgentSession) => formatDateTime(session.startedAt)},
            {key: 'expiresAt', header: 'Ends', width: column(1), renderCell: (session: AgentSession) => formatDateTime(session.expiresAt)},
            {
              key: 'id',
              header: '',
              width: column(0.8),
              renderCell: (session: AgentSession) => <Button label={DISCONNECT} variant="ghost" size="sm" onClick={() => setRevokeId(session.id)} />,
            },
          ]}
        />
      </PanelCard>
      <FormError error={revoke.error} />
      <AlertDialog
        isOpen={revokeId !== null}
        onOpenChange={(open) => !open && setRevokeId(null)}
        title="Disconnect AI agent?"
        description={target ? `Disconnect “${target.agentName}”, acting as ${target.userName}? It gets 401 on its next request.` : 'Disconnect this AI agent?'}
        actionLabel={DISCONNECT}
        isActionLoading={revoke.isPending}
        onAction={() => {
          if (revokeId) {
            revoke.run(() => revokeAgentSessionAction(revokeId), () => setRevokeId(null));
          }
        }}
      />
    </VStack>
  );
}
