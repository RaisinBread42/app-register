import {Card} from '@astryxdesign/core/Card';
import {Center} from '@astryxdesign/core/Center';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {PRODUCT_NAME} from '@/lib/constants';
import {BrandMark} from '../(register)/_components/Brand';

/**
 * [37] The frame of the sign-in, setup and create-a-workspace pages, outside the app shell: the brand, then one card with
 * the form (from the login-card template). [123] Built to Figma 30:2438, 30:3814 and 30:5476 (dark) / 30:2469, 30:3832 and
 * 30:5496 (light): a 420 wide column centred on the page background, large fields and button.
 */
export function AuthCard({title, subtitle, children}: {title: string; subtitle: string; children: React.ReactNode}) {
  return (
    <Center role="main" axis="both" padding={6} style={{minHeight: '100dvh', backgroundColor: 'var(--color-background-body)'}}>
      <VStack gap={4} hAlign="center" style={{width: '100%', maxWidth: 420}}>
        <VStack gap={2} hAlign="center">
          <BrandMark />
          <Text weight="bold" size="lg">
            {PRODUCT_NAME}
          </Text>
        </VStack>
        <Card padding={8} width="100%">
          <VStack gap={4} hAlign="stretch">
            <VStack gap={1} hAlign="center">
              <Heading level={1}>{title}</Heading>
              <Text color="secondary" size="sm">
                {subtitle}
              </Text>
            </VStack>
            {children}
          </VStack>
        </Card>
      </VStack>
    </Center>
  );
}
