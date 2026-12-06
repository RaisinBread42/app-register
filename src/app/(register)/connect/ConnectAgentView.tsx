'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {
  AGENT_DECISION,
  AGENT_PICKUP_STATUS,
  AGENT_REQUEST_MINUTES,
  AGENT_SESSION_MINUTES,
  ROUTES,
  SETTINGS_SECTION,
  UI_QUERY,
  settingsRoute,
  type AgentDecision,
} from '@/lib/constants';
import type {AgentRequest, MyWorkspace} from '@/lib/ui/api-client';
import {formatDateTime} from '@/lib/ui/register-view';
import {decideAgentRequestAction} from '../actions';
import {PanelCard} from '../_components/Cards';
import {FormError} from '../_components/FormError';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';
import {useAction} from '../_components/use-action';

const TITLE = 'Connect an AI agent';
const agentsLink = <Link href={settingsRoute(SETTINGS_SECTION.agents)}>Settings › AI agents</Link>;

type Props = {code: string; request: AgentRequest | null; userName: string; workspaces: MyWorkspace[]; currentWorkspaceId: string};
type RequestProps = Omit<Props, 'code' | 'request'> & {request: AgentRequest};

/** [59] The approval page: the user checks the code their agent shows, [81] chooses the workspace it works in, then approves or denies it. */
export function ConnectAgentView({code, request, ...rest}: Props) {
  return (
    <PageFrame crumbs={[{label: TITLE}]}>
      <PageHeader title={TITLE} description="Let an AI agent help you fill in the register, as you, without giving it a password or a key." />
      {request ? <RequestPanel request={request} {...rest} /> : <CodeForm code={code} />}
    </PageFrame>
  );
}

function RequestPanel({request, userName, workspaces, currentWorkspaceId}: RequestProps) {
  const decide = useAction();
  const [workspaceId, setWorkspaceId] = useState(currentWorkspaceId);
  const answer = (decision: AgentDecision) => decide.run(() => decideAgentRequestAction(request.userCode, decision, workspaceId));
  const workspaceName = workspaces.find((workspace) => workspace.id === workspaceId)?.name ?? '';

  const isApproved = request.status === AGENT_PICKUP_STATUS.approved || request.status === AGENT_PICKUP_STATUS.delivered;
  if (isApproved && !request.isAnsweredByYou) {
    return (
      <Banner
        status="warning"
        title="Someone else already approved this request"
        description="If your agent says it is connected, tell it to stop: it may be saving into someone else's account. Then ask it to start again, and keep the new link to yourself."
        collapsible={false}
      />
    );
  }
  if (isApproved) {
    return (
      <Banner
        status="success"
        title={`${request.agentName} is connected to ${request.workspaceName}`}
        description={
          <Text>
            Go back to your agent: it carries on by itself, in {request.workspaceName} only. It stays connected for {AGENT_SESSION_MINUTES} minutes; disconnect it
            sooner in {agentsLink}. To work in another workspace, ask it to connect again.
          </Text>
        }
        collapsible={false}
      />
    );
  }
  if (request.status === AGENT_PICKUP_STATUS.denied) {
    return <Banner status="info" title="Denied" description="The agent gets no access. If that was a mistake, ask it to start again." collapsible={false} />;
  }
  if (request.status === AGENT_PICKUP_STATUS.expired) {
    return <Banner status="warning" title="This request has expired" description={`Requests last ${AGENT_REQUEST_MINUTES} minutes. Ask your agent to start again.`} collapsible={false} />;
  }
  return (
    <PanelCard title={`${request.agentName} asks to connect`} subtitle={`Answer before ${formatDateTime(request.expiresAt)}`}>
      <VStack gap={4} hAlign="start">
        <VStack gap={1} hAlign="start">
          <Text type="supporting">Code</Text>
          <Text type="code" size="2xl" weight="bold">
            {request.userCode}
          </Text>
        </VStack>
        <Text>
          Approve only if you asked your AI agent to connect just now and it shows this same code. Never approve a code someone else sent you.
        </Text>
        <VStack gap={1} hAlign="start">
          <Text weight="bold">This agent will work in: {workspaceName}</Text>
          <Selector
            label="Workspace"
            isLabelHidden
            options={workspaces.map((workspace) => ({value: workspace.id, label: workspace.name}))}
            value={workspaceId}
            onChange={(value) => setWorkspaceId(value ?? currentWorkspaceId)}
            description="It can save only in this workspace. To work in another one, connect it again."
          />
        </VStack>
        <Text>
          It will act as you, {userName}, for {AGENT_SESSION_MINUTES} minutes. It can add and update applications, owners, dependencies, hosting, contracts and
          relationships, and everything it saves is recorded as made by you via the agent. It cannot delete or archive anything, or change settings, users or keys. You can
          disconnect it at any time in {agentsLink}.
        </Text>
        <FormError error={decide.error} />
        <HStack gap={2} wrap="wrap">
          <Button label="Approve" variant="primary" isLoading={decide.isPending} onClick={() => answer(AGENT_DECISION.approve)} />
          <Button label="Deny" variant="secondary" isDisabled={decide.isPending} onClick={() => answer(AGENT_DECISION.deny)} />
        </HStack>
      </VStack>
    </PanelCard>
  );
}

/** No code in the link, or one no request has: the user types the code their agent shows. */
function CodeForm({code}: {code: string}) {
  const router = useRouter();
  const [typed, setTyped] = useState(code);
  const open = () => router.push(`${ROUTES.connectAgent}?${new URLSearchParams({[UI_QUERY.code]: typed.trim()})}`);
  return (
    <VStack gap={4}>
      {code && (
        <VStack role="alert">
          <Banner status="error" title="No agent request has that code" description="Check the code your agent shows, or ask it to start again." collapsible={false} />
        </VStack>
      )}
      <PanelCard title="Enter the code your agent shows" subtitle="Two groups of four letters and digits, for example BCDF-2345.">
        <HStack gap={2} vAlign="end" wrap="wrap">
          <TextInput label="Code" value={typed} onChange={(value) => setTyped(value ?? '')} />
          <Button label="Continue" variant="primary" isDisabled={typed.trim() === ''} onClick={open} />
        </HStack>
      </PanelCard>
      <BeforeYouConnect />
    </VStack>
  );
}

const GUIDANCE: {title: string; body: React.ReactNode}[] = [
  {title: 'Verify the code', body: 'Only enter a code shown by your own agent. Never approve a code sent by someone else.'},
  {title: 'Review its permissions', body: 'Next you see what the agent can add and change, then approve or deny it.'},
  {
    title: 'Time-limited access',
    body: (
      <>
        It stays connected for {AGENT_SESSION_MINUTES} minutes. Disconnect it sooner at any time in {agentsLink}.
      </>
    ),
  },
];

/** Figma 30:3716: what to check before connecting, three steps side by side (stacked on a phone), then the reassurance. */
function BeforeYouConnect() {
  return (
    <Card padding={4}>
      <VStack gap={3}>
        <Heading level={2}>Before you connect</Heading>
        <Divider />
        <Grid columns={{minWidth: 220}} gap={5}>
          {GUIDANCE.map((step) => (
            <VStack key={step.title} gap={1}>
              <Text weight="semibold" size="sm">
                {step.title}
              </Text>
              <Text type="supporting" color="secondary">
                {step.body}
              </Text>
            </VStack>
          ))}
        </Grid>
        <Divider />
        <Text type="supporting" color="secondary">
          No account password or API key needs to be shared with the agent.
        </Text>
      </VStack>
    </Card>
  );
}
