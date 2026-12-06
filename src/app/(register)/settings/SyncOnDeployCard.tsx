'use client';

import {Button} from '@astryxdesign/core/Button';
import {Code} from '@astryxdesign/core/Code';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {DEPLOY_ACTION, DEPLOY_KEY_SECRET, SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import {APP_ID_PLACEHOLDER, azurePipelinesStep, deployScriptUrl, githubActionsStep, isHttpsOrigin, snippetUrl} from '@/lib/ui/deploy-snippets';
import {PanelCard} from '../_components/Cards';
import {CopyButton} from '../_components/CopyButton';

/**
 * [88] AC3 "Sync on every deploy": the deploy report step ([85]) to paste into a pipeline, for GitHub Actions (the action
 * pinned to a full commit SHA) and for Azure Pipelines (the same script), with this App Register's own https address and
 * a copy button each ([77]'s pattern). The key is a deploy key, which can only report deploys for its application.
 */
export function SyncOnDeployCard({origin, reportingApps}: {origin: string; reportingApps: number}) {
  const url = snippetUrl(origin);
  const values = {url, appId: APP_ID_PLACEHOLDER};
  const steps = [
    {title: 'GitHub Actions', code: githubActionsStep(values)},
    {title: 'Azure Pipelines', code: azurePipelinesStep(values)},
  ];
  return (
    <PanelCard title="Sync on every deploy" subtitle="Add one step after your deploy. Each deploy then tells the register which packages it shipped, within a minute.">
      <VStack gap={3}>
        <Text size="sm">
          Deploying production through something that records GitHub deployments (Vercel, Netlify, Render, a GitHub Actions environment)? You need no step: with read-only Deployments access, the GitHub token reads what production runs at each repository read. Add the step only when production isn&apos;t deployed through something that records GitHub deployments, or for Azure DevOps.
        </Text>
        {steps.map((step) => (
          <CodeBlock
            key={step.title}
            title={step.title}
            language="yaml"
            code={step.code}
            hasCopyButton={false}
            endContent={<CopyButton label={`Copy the ${step.title} step`} text={() => step.code} what={`${step.title} step`} variant="ghost" size="sm" isIconOnly />}
            isWrapped
            width="100%"
            size="sm"
          />
        ))}
        <Text size="sm" color="secondary">
          Keep a deploy key as the secret <Code>{DEPLOY_KEY_SECRET}</Code>: it can only report deploys for its one application and cannot read the register. Make it a repository secret, or, as an environment secret, give the job that environment (<Code>environment: Production</Code>): a job reads only the secrets of the environment it names. A report that fails shows as an error on the run&apos;s summary, though the run stays green. Put that application&apos;s id in place of {APP_ID_PLACEHOLDER}: it is the last part of the application&apos;s page address. Azure Pipelines runs{' '}
          <Link href={deployScriptUrl()} target="_blank" rel="noopener noreferrer">
            {DEPLOY_ACTION.script}
          </Link>{' '}
          from the same commit: keep a copy of it in your repository.
        </Text>
        <Text size="sm" color="secondary">
          Set the environment to the one that pipeline deploys to: only a production deploy changes the application&apos;s packages, and a uat or staging deploy is listed on its Deploys tab without changing them.
        </Text>
        {!isHttpsOrigin(origin) && (
          <Text size="sm" color="secondary">
            This App Register is not served over https, so the steps show an example address: the step refuses plain http.
          </Text>
        )}
        <Text size="sm">{reportingApps === 0 ? 'No application reports its deploys yet.' : `${reportingApps} ${reportingApps === 1 ? 'application reports its' : 'applications report their'} deploys.`}</Text>
        <HStack>
          <Button label="Create a deploy key" variant="secondary" href={settingsRoute(SETTINGS_SECTION.apiKeys)} />
        </HStack>
      </VStack>
    </PanelCard>
  );
}
