import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {appRoute} from '@/lib/constants';
import type {App} from '@/lib/ui/api-client';
import {NOT_SET} from '@/lib/ui/copy';
import {appIconColor, appInitials} from '@/lib/ui/register-view';

const ICON_SIZE = {
  sm: {box: 32, radius: 'var(--radius-element)', text: 'base'},
  lg: {box: 64, radius: 'var(--radius-container)', text: '2xl'},
} as const;

/** The coloured initials square for an application (prototype `.app-icon`). */
export function AppIcon({name, size = 'sm'}: {name: string; size?: keyof typeof ICON_SIZE}) {
  const color = appIconColor(name);
  const {box, radius, text} = ICON_SIZE[size];
  return (
    <HStack
      width={box}
      height={box}
      hAlign="center"
      vAlign="center"
      style={{
        flex: 'none',
        borderRadius: radius,
        background: `var(--color-background-${color})`,
        color: `var(--color-text-${color})`,
      }}>
      <Text weight="bold" color="inherit" size={text}>
        {appInitials(name)}
      </Text>
    </HStack>
  );
}

/** Icon, linked name and category, as the first cell of an applications table. */
export function AppCell({app, meta}: {app: App; meta?: string}) {
  return (
    <HStack gap={2} vAlign="center">
      <AppIcon name={app.name} />
      <VStack gap={0} style={{minWidth: 0}}>
        {/* Long names wrap to two lines, then truncate; the full name shows on hover and stays the link's name. */}
        <Link href={appRoute(app.id)} color="primary" weight="bold" size="sm" maxLines={2}>
          {app.name}
        </Link>
        <Text type="supporting" color="secondary">
          {meta ?? app.category ?? NOT_SET}
        </Text>
      </VStack>
    </HStack>
  );
}

