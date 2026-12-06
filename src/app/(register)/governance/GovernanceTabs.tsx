'use client';

import {usePathname} from 'next/navigation';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {ROUTES} from '@/lib/constants';
import {PageFrame, type Crumb} from '../_components/PageFrame';

const GOVERNANCE = 'Governance';

/**
 * [120] Governance's link tabs (Figma 51:5445), in order. "CIMA" matches the side nav, the breadcrumb and the page's
 * heading (Figma says "CIMA readiness").
 */
const TABS = [
  {href: ROUTES.governance, label: 'Portfolio'},
  {href: ROUTES.governanceHistory, label: 'History'},
  {href: ROUTES.governanceCima, label: 'CIMA'},
] as const;

/** The board is "Governance"; any other tab is "Governance › <tab>". */
const crumbsOf = (tab: (typeof TABS)[number]): Crumb[] => (tab.href === ROUTES.governance ? [{label: GOVERNANCE}] : [{label: GOVERNANCE, href: ROUTES.governance}, {label: tab.label}]);

/**
 * The frame of Governance's tabbed pages, rendered once by the Governance layout: the top bar, then the link tabs, then
 * the page. Because it lives in the layout, the tabs stay mounted when one is followed, so keyboard focus stays on the
 * tab strip (as on a CIMA entity). The address picks the tab. A CIMA entity's pages have their own frame and tabs, so
 * they pass straight through.
 */
export function GovernanceFrame({children}: {children: React.ReactNode}) {
  const pathname = usePathname();
  const current = TABS.find((tab) => tab.href === pathname);
  if (!current) {
    return children;
  }
  return (
    <PageFrame crumbs={crumbsOf(current)}>
      <TabList value={current.href} onChange={() => undefined} hasDivider>
        {TABS.map((tab) => (
          <Tab key={tab.href} value={tab.href} label={tab.label} href={tab.href} />
        ))}
      </TabList>
      {children}
    </PageFrame>
  );
}
