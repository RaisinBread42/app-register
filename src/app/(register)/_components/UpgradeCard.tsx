'use client';

import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack} from '@astryxdesign/core/HStack';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {PLAN_ALLOWANCE, ROUTES, type PlanAllowance} from '@/lib/constants';

/** What the card says for each limit, given how much of it is used. */
const COPY: Record<PlanAllowance, (used: number, limit: number) => {title: string; body: string; progress: string; value: string}> = {
  [PLAN_ALLOWANCE.apps]: (used, limit) => ({
    title: `You are using all ${limit} applications of the free plan`,
    body: `Add more than ${limit} applications on the paid plan, one flat price. Everything you have stays as it is, and the free plan keeps watching these ${limit}.`,
    progress: 'Applications used',
    value: `${used} of ${limit} applications`,
  }),
  [PLAN_ALLOWANCE.sources]: (used, limit) => ({
    title: `You are using the free plan's ${limit} connected source`,
    body: 'Connect more sources on the paid plan, one flat price. Everything you have stays as it is, and the free plan keeps reading the source you connected.',
    progress: 'Connected sources used',
    value: `${used} of ${limit} connected source`,
  }),
};

/**
 * [83] The calm upgrade card (mockup 7): one of the free plan's limits is all used. It says so, shows the count, and
 * has the screen's one primary action, "See the paid plan" ([88] secondary when a failing source's fix is the primary).
 * Nothing is hidden or locked: what is there stays watched.
 */
export function UpgradeCard({kind, used, limit, isPrimary = true}: {kind: PlanAllowance; used: number; limit: number; isPrimary?: boolean}) {
  const copy = COPY[kind](used, limit);
  return (
    <Card padding={5}>
      <HStack gap={6} hAlign="between" vAlign="center" wrap="wrap">
        <VStack gap={2} style={{flex: '1 1 24rem', minWidth: 0}}>
          <Text weight="semibold" size="lg">
            {copy.title}
          </Text>
          <Text color="secondary">{copy.body}</Text>
          <ProgressBar label={copy.progress} value={Math.min(used, limit)} max={limit} hasValueLabel formatValueLabel={() => copy.value} variant="accent" />
        </VStack>
        <VStack gap={1} hAlign="end">
          <Button label="See the paid plan" variant={isPrimary ? 'primary' : 'secondary'} size="lg" href={ROUTES.pricing} />
          <Text type="supporting" color="secondary">
            One price for the whole team · cancel any time
          </Text>
        </VStack>
      </HStack>
    </Card>
  );
}
