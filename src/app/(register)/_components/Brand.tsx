'use client';

// [37] A client component: the sign-in and setup pages render BrandMark from a server component, and an
// icon (a function) can only be handed to Astryx's client Icon from the client side.
import {Avatar} from '@astryxdesign/core/Avatar';
import {HStack} from '@astryxdesign/core/HStack';
import {Icon} from '@astryxdesign/core/Icon';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {DiamondIcon} from '@/lib/ui/icons';

/** [115] The brand tile: flat brand colour, white mark (Figma 30:2469 and 30:2598). */
const TILE_STYLE = {borderRadius: 'var(--radius-element)', color: 'var(--color-on-accent)', background: 'var(--color-accent)'};

/** The mark on the sign-in, setup and public pages: the white diamond on the brand tile. */
export function BrandMark() {
  return (
    <HStack width={42} height={42} hAlign="center" vAlign="center" style={TILE_STYLE}>
      <Icon icon={DiamondIcon} size="md" />
    </HStack>
  );
}

/** [115] The sidebar's mark: the product's initials on the brand tile; hidden from screen readers, which read the product name beside it. */
export function ShellMark() {
  return (
    <HStack width={30} height={30} hAlign="center" vAlign="center" style={TILE_STYLE}>
      <Text type="supporting" weight="bold" color="inherit" aria-hidden>
        AR
      </Text>
    </HStack>
  );
}

/** The foot of the sidebar: the workspace ([81] the one this session works in), and who is signed in with their role ([37]). */
export function WorkspaceCard({name, subtitle}: {name: string; subtitle: string}) {
  return (
    <HStack gap={2} paddingInline={2} paddingBlock={2} vAlign="center">
      <Avatar name={name} size={32} tooltip={false} />
      <VStack gap={0}>
        <Text weight="medium">{name}</Text>
        <Text type="supporting" color="secondary">
          {subtitle}
        </Text>
      </VStack>
    </HStack>
  );
}
