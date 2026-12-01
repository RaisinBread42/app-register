import {Avatar} from '@astryxdesign/core/Avatar';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {appIconRoute, appRoute} from '@/lib/constants';
import type {App} from '@/lib/ui/api-client';
import {iconVersion} from '@/lib/ui/app-icon';
import {NOT_SET} from '@/lib/ui/copy';
import {appIconColor, appInitials} from '@/lib/ui/register-view';

const ICON_SIZE = {
  xs: {box: 20, radius: 'var(--radius-element)', text: '3xs'},
  sm: {box: 32, radius: 'var(--radius-element)', text: 'base'},
  lg: {box: 64, radius: 'var(--radius-container)', text: '2xl'},
} as const;

type AppIconProps = {
  appId: string;
  name: string;
  /** [80] The stored icon's version (`iconVersion`), or null for the initials. */
  version: string | null;
  size?: keyof typeof ICON_SIZE;
};

/**
 * [80] The application's icon fetched from its website, or the coloured initials square (prototype `.app-icon`). The
 * image is decorative (alt=""): the name always sits beside it. Only ever an <img>, so an SVG icon runs nothing.
 */
export function AppIcon({appId, name, version, size = 'sm'}: AppIconProps) {
  const {box, radius, text} = ICON_SIZE[size];
  if (version) {
    return <Avatar src={appIconRoute(appId, version)} size={box} shape="rounded" tooltip={false} />;
  }
  const color = appIconColor(name);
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

/** [77][80] The icon, linked name and its meta ("In-house · Bookings"), as the first cell of an applications table. */
export function AppCell({app, meta}: {app: App; meta?: string}) {
  return (
    <HStack gap={2} vAlign="center" style={{minWidth: 0}}>
      <AppIcon appId={app.id} name={app.name} version={iconVersion(app)} />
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
