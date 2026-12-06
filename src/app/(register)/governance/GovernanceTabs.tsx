'use client';

import {Tab, TabList} from '@astryxdesign/core/TabList';
import {ROUTES} from '@/lib/constants';

/** [120] Governance's link tabs (Figma 51:5445): the board, its history and CIMA, in that order. */
const TABS = [
  {href: ROUTES.governance, label: 'Portfolio'},
  {href: ROUTES.governanceHistory, label: 'History'},
  {href: ROUTES.governanceCima, label: 'CIMA readiness'},
] as const;

/** Link tabs under the page header: each tab is an address, so the address picks the tab and Back works. */
export function GovernanceTabs({current}: {current: string}) {
  return (
    <TabList value={current} onChange={() => undefined} hasDivider>
      {TABS.map((tab) => (
        <Tab key={tab.href} value={tab.href} label={tab.label} href={tab.href} />
      ))}
    </TabList>
  );
}
