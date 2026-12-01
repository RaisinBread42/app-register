import {HTTP_STATUS, UI_QUERY} from '@/lib/constants';
import {ApiError, apiClient, type AgentRequest} from '@/lib/ui/api-client';
import type {SearchParams} from '@/lib/ui/list-filters';
import {ConnectAgentView} from './ConnectAgentView';

/** [59] Where a signed-in user approves or denies an AI agent's request, from the link the agent gave them. */
export default async function ConnectAgentPage({searchParams}: {searchParams: Promise<SearchParams>}) {
  const value = (await searchParams)[UI_QUERY.code];
  const code = typeof value === 'string' ? value.trim() : '';
  const [request, {user, workspace}, workspaces] = await Promise.all([code ? loadRequest(code) : null, apiClient().currentSession(), apiClient().listMyWorkspaces()]);
  return <ConnectAgentView code={code} request={request} userName={user?.name ?? ''} workspaces={workspaces} currentWorkspaceId={workspace.id} />;
}

/** The request for a code, or null when no request has it. */
async function loadRequest(code: string): Promise<AgentRequest | null> {
  try {
    return await apiClient().getAgentRequest(code);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      return null;
    }
    throw error;
  }
}
