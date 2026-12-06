'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {BreadcrumbItem, Breadcrumbs} from '@astryxdesign/core/Breadcrumbs';
import {HStack} from '@astryxdesign/core/HStack';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ROUTES, UI_QUERY} from '@/lib/constants';
import {LIVE_DATA_NOTE} from '@/lib/ui/copy';
import {InfoIcon} from '@/lib/ui/icons';
import {AccountMenu} from './AccountMenu';
import {DemoBadge} from './DemoBanner';
import {WorkspaceSwitcher} from './WorkspaceSwitcher';

export type Crumb = {label: string; href?: string};

/** [115] The redesign's 28px page gutter (Figma 30:2598). */
const GUTTER = 'var(--spacing-7)';

/**
 * The top bar ([81] the workspace and its switcher, breadcrumb, [115] the Demo badge, search, help, account) above a
 * page's content column (Figma 30:2598 light, 32:4382 dark).
 */
export function PageFrame({crumbs, children}: {crumbs: Crumb[]; children: React.ReactNode}) {
  return (
    <VStack gap={0} minHeight="100%">
      <Topbar crumbs={crumbs} />
      <VStack gap={6} paddingBlockStart={6} paddingBlockEnd={10} maxWidth={1570} width="100%" style={{marginInline: 'auto', paddingInline: GUTTER}}>
        {children}
      </VStack>
    </VStack>
  );
}

function Topbar({crumbs}: {crumbs: Crumb[]}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const search = () => router.push(`${ROUTES.applications}?${new URLSearchParams({[UI_QUERY.search]: query})}`);
  return (
    // On a phone the search moves under the breadcrumbs and shrinks to fit, instead of running off the screen.
    <HStack
      minHeight={52}
      gap={3}
      vAlign="center"
      hAlign="between"
      wrap="wrap"
      paddingBlock={2}
      style={{
        flex: 'none',
        paddingInline: GUTTER,
        background: 'var(--color-background-body)',
        borderBottom: 'var(--border-width) solid var(--color-border)',
      }}>
      <HStack gap={1} vAlign="center" wrap="wrap">
        <WorkspaceSwitcher />
        <Text type="supporting" color="secondary" aria-hidden>
          /
        </Text>
        <Breadcrumbs variant="supporting">
          {crumbs.map((crumb, index) => (
            <BreadcrumbItem key={`${index}-${crumb.label}`} href={crumb.href}>
              {crumb.label}
            </BreadcrumbItem>
          ))}
        </Breadcrumbs>
      </HStack>
      <HStack gap={2} vAlign="center" hAlign="end" style={{flex: '1 1 calc(var(--spacing-10) * 6)', minWidth: 0}}>
        <DemoBadge />
        <HStack maxWidth={315} style={{flex: 1, minWidth: 0}}>
          <TextInput
            label="Search applications"
            isLabelHidden
            type="search"
            startIcon="search"
            placeholder="Search applications or sources…"
            value={query}
            onChange={setQuery}
            onEnter={search}
            width="100%"
          />
        </HStack>
        <IconButton label="About this data" tooltip={LIVE_DATA_NOTE} icon={<InfoIcon />} variant="secondary" />
        <AccountMenu />
      </HStack>
    </HStack>
  );
}
