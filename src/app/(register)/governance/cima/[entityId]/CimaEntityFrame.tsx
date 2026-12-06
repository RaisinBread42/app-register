'use client';

import {usePathname} from 'next/navigation';
import {Banner} from '@astryxdesign/core/Banner';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {CIMA_TAB, CIMA_TABS, MEMBER_ROLE, ROUTES, cimaEntityRoute} from '@/lib/constants';
import type {LegalEntity} from '@/lib/ui/api-client';
import {CIMA_TAB_LABEL, LICENCE_TYPE_LABEL, myStandingLabel} from '@/lib/ui/cima';
import {useCurrentUser} from '../../../_components/current-user';
import {PageFrame} from '../../../_components/PageFrame';
import {PageHeader} from '../../../_components/PageHeader';

/**
 * [93] A legal entity's frame: breadcrumbs, its name with its licence, time zone and your role, then one link tab per
 * area. Each tab is its own address, so it can be linked to and survives Back.
 */
export function CimaEntityFrame({entity, children}: {entity: LegalEntity; children: React.ReactNode}) {
  const pathname = usePathname();
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  // A page under a tab (such as Evidence › technical security) keeps its tab selected.
  const tab = CIMA_TABS.find((value) => value !== CIMA_TAB.overview && (pathname === cimaEntityRoute(entity.id, value) || pathname.startsWith(`${cimaEntityRoute(entity.id, value)}/`))) ?? CIMA_TAB.overview;
  const standing = myStandingLabel(entity, isAdmin);
  return (
    <PageFrame crumbs={[{label: 'Governance', href: ROUTES.governance}, {label: 'CIMA', href: ROUTES.governanceCima}, {label: entity.legalName}]}>
      <PageHeader title={entity.legalName} description={[LICENCE_TYPE_LABEL[entity.licenceType], entity.timeZone, standing && `Your role: ${standing}`].filter(Boolean).join(' · ')} />
      {entity.archivedAt && <Banner status="info" title="Archived" description="This legal entity is archived: its records can be read but no longer changed." collapsible={false} />}
      {/* Link tabs: a navigation landmark, each tab an address (no tablist role). The address picks the tab. */}
      <TabList value={tab} onChange={() => undefined} hasDivider>
        {CIMA_TABS.map((value) => (
          <Tab key={value} value={value} label={CIMA_TAB_LABEL[value]} href={cimaEntityRoute(entity.id, value)} />
        ))}
      </TabList>
      {children}
    </PageFrame>
  );
}
