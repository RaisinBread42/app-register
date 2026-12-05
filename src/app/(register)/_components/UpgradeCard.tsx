'use client';

import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack} from '@astryxdesign/core/HStack';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {ROUTES} from '@/lib/constants';

/**
 * [83] The calm upgrade card (mockup 7): the free plan's applications are all used. It says so, shows the count, and
 * has the screen's one primary action, "See the paid plan". Nothing is hidden or locked: the apps stay watched.
 */
export function UpgradeCard({used, limit}: {used: number; limit: number}) {
  return (
    <Card padding={5}>
      <HStack gap={6} hAlign="between" vAlign="center" wrap="wrap">
        <VStack gap={2} style={{flex: '1 1 24rem', minWidth: 0}}>
          <Text weight="semibold" size="lg">
            {`You are using all ${limit} applications of the free plan`}
          </Text>
          <Text color="secondary">{`Add more than ${limit} applications on the paid plan, one flat price. Everything you have stays as it is, and the free plan keeps watching these ${limit}.`}</Text>
          <ProgressBar
            label="Applications used"
            value={Math.min(used, limit)}
            max={limit}
            hasValueLabel
            formatValueLabel={() => `${used} of ${limit} applications`}
            variant="accent"
          />
        </VStack>
        <VStack gap={1} hAlign="end">
          <Button label="See the paid plan" variant="primary" size="lg" href={ROUTES.pricing} />
          <Text type="supporting" color="secondary">
            One price for the whole team · cancel any time
          </Text>
        </VStack>
      </HStack>
    </Card>
  );
}
