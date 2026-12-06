'use client';

import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {List, ListItem} from '@astryxdesign/core/List';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {FREE_PLAN_LIMIT, PLAN, type Plan} from '@/lib/constants';
import type {PlanUsage} from '@/lib/ui/api-client';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';

const NO_LIMIT = 'Monitoring, notices, weekly digests and share links, with no limit';
const PLAN_COPY: Record<Plan, {title: string; price: string; includes: string[]}> = {
  [PLAN.free]: {
    title: 'Free',
    price: 'No cost',
    includes: [`Up to ${FREE_PLAN_LIMIT.apps} active applications`, `${FREE_PLAN_LIMIT.sources} connected source: GitHub, Azure DevOps, Azure or Entra`, NO_LIMIT],
  },
  [PLAN.paid]: {
    title: 'Paid',
    price: 'One flat price for the whole team · cancel any time',
    includes: ['As many applications as you run', 'Every source you use: GitHub, Azure DevOps, Azure and Entra', NO_LIMIT],
  },
};
const PLAN_ORDER: Plan[] = [PLAN.free, PLAN.paid];

/** [83] What each plan includes, which one the workspace is on, and the one primary action: contact us to upgrade. */
export function PricingView({plan, contactHref}: {plan: PlanUsage; contactHref: string | null}) {
  const isFree = plan.plan === PLAN.free;
  return (
    <PageFrame crumbs={[{label: 'Plans'}]}>
      <PageHeader
        title="Plans"
        description={
          isFree
            ? `This workspace is on the free plan: ${plan.apps.used} of ${plan.apps.limit} applications and ${plan.sources.used} of ${plan.sources.limit} connected source used.`
            : 'This workspace is on the paid plan: no limits.'
        }
      />
      <CurrentPlan plan={plan} />
      <Grid columns={{minWidth: 280}} gap={4}>
        {PLAN_ORDER.map((name) => (
          <PlanCard key={name} name={name} isCurrent={plan.plan === name} />
        ))}
      </Grid>
      {isFree && (
        <Card padding={5}>
          <HStack gap={6} hAlign="between" vAlign="center" wrap="wrap">
            <VStack gap={1} style={{flex: '1 1 24rem', minWidth: 0}}>
              <Text weight="semibold" size="lg">
                Move to the paid plan
              </Text>
              <Text color="secondary">
                {contactHref
                  ? 'Write to us and we switch this workspace over. Everything you have stays as it is.'
                  : 'Ask whoever runs App Register for your team to move this workspace to the paid plan. Everything you have stays as it is.'}
              </Text>
            </VStack>
            {contactHref && <Button label="Contact us to upgrade" variant="primary" size="lg" href={contactHref} />}
          </HStack>
        </Card>
      )}
    </PageFrame>
  );
}

/** Figma 30:3775: the plan this workspace is on and its applications as a figure, before what each plan includes. */
function CurrentPlan({plan}: {plan: PlanUsage}) {
  const isFree = plan.plan === PLAN.free;
  return (
    <Card padding={4}>
      <HStack gap={6} hAlign="between" vAlign="center" wrap="wrap">
        <VStack gap={1} style={{flex: '1 1 20rem', minWidth: 0}}>
          <Heading level={2}>{`${PLAN_COPY[plan.plan].title} plan`}</Heading>
          <Text type="supporting" color="secondary">
            {isFree
              ? `Your current workspace · limited to ${FREE_PLAN_LIMIT.apps} applications and ${FREE_PLAN_LIMIT.sources} connected source`
              : 'Your current workspace · no application or connected-source limits'}
          </Text>
        </VStack>
        <VStack gap={0.5}>
          <Text weight="semibold" size="2xl" hasTabularNumbers>
            {isFree ? `${plan.apps.used} of ${plan.apps.limit}` : plan.apps.used}
          </Text>
          <Text type="supporting" color="secondary">
            Active applications
          </Text>
        </VStack>
      </HStack>
    </Card>
  );
}

function PlanCard({name, isCurrent}: {name: Plan; isCurrent: boolean}) {
  const copy = PLAN_COPY[name];
  return (
    <Card padding={5}>
      <VStack gap={2}>
        <HStack gap={2} hAlign="between" vAlign="center">
          <Text weight="semibold" size="lg">
            {copy.title}
          </Text>
          {isCurrent && (
            <Text type="supporting" color="secondary">
              Your plan
            </Text>
          )}
        </HStack>
        <Text color="secondary">{copy.price}</Text>
        <List listStyle="disc" density="compact" edge="flush">
          {copy.includes.map((line) => (
            <ListItem key={line} label={<Text>{line}</Text>} />
          ))}
        </List>
      </VStack>
    </Card>
  );
}
