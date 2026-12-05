'use client';

import {Divider} from '@astryxdesign/core/Divider';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {PRODUCT_NAME, ROUTES} from '@/lib/constants';
import {BrandMark} from '../(register)/_components/Brand';

const GUTTER = 'calc(var(--spacing-8) + var(--spacing-1))';

/**
 * [90] The frame of a page a signed-out visitor sees (the approved mockup): an optional banner, the brand bar, the
 * content, and the "Made with App Register" footer that invites them to track their own apps.
 */
export function PublicFrame({banner, endContent, children}: {banner?: React.ReactNode; endContent?: React.ReactNode; children: React.ReactNode}) {
  return (
    <VStack gap={0} minHeight="100dvh" style={{background: 'var(--color-background-body)'}}>
      {banner}
      <HStack
        minHeight={70}
        gap={4}
        vAlign="center"
        hAlign="between"
        paddingBlock={3}
        style={{paddingInline: GUTTER, background: 'var(--color-background-surface)', borderBottom: 'var(--border-width) solid var(--color-border)'}}>
        <HStack gap={3} vAlign="center">
          <BrandMark />
          <VStack gap={0}>
            <Text weight="bold" size="lg">
              {PRODUCT_NAME}
            </Text>
            <Text type="supporting" color="secondary">
              by Obsidian Software
            </Text>
          </VStack>
        </HStack>
        {endContent}
      </HStack>
      <VStack as="main" gap={6} paddingBlockStart={8} paddingBlockEnd={10} maxWidth={1180} width="100%" style={{marginInline: 'auto', paddingInline: GUTTER, flex: 1}}>
        {children}
      </VStack>
      <Divider />
      <HStack gap={3} hAlign="center" vAlign="center" paddingBlock={5} wrap="wrap" style={{paddingInline: GUTTER}}>
        <Text type="supporting" color="secondary">
          {`Made with ${PRODUCT_NAME}`}
        </Text>
        <Text type="supporting" color="secondary">
          ·
        </Text>
        <Link href={ROUTES.signIn} size="sm" weight="bold">
          Track your own apps free →
        </Link>
      </HStack>
    </VStack>
  );
}
