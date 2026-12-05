'use client';

import {useEffect, type ComponentType, type SVGProps} from 'react';
import {usePathname} from 'next/navigation';
import {AppShell} from '@astryxdesign/core/AppShell';
import {Badge} from '@astryxdesign/core/Badge';
import {SideNav, SideNavHeading, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {MEMBER_ROLE, PRODUCT_NAME, ROUTES, WORKSPACE_CHANNEL} from '@/lib/constants';
import type {SignedInUser} from '@/lib/ui/api-client';
import {AppsIcon, GovernanceIcon, NoticesIcon, OverviewIcon, SettingsIcon} from '@/lib/ui/icons';
import {BrandMark, SidebarRule, WorkspaceCard} from './Brand';
import {CurrentUserProvider, CurrentWorkspaceProvider, PasswordSignInProvider, type CurrentWorkspace} from './current-user';
import {DemoState} from './DemoBanner';

type SvgIcon = ComponentType<SVGProps<SVGSVGElement>>;

const isUnder = (pathname: string, route: string) =>
  route === ROUTES.home ? pathname === route : pathname === route || pathname.startsWith(`${route}/`);

/**
 * The frame of every register page: the prototype's dark sidebar; each page draws its own topbar.
 * Primary destinations follow spec §4 and ADR 0003: Overview, Applications, Notices; Settings below.
 * [38] While the workspace holds demo data, every page opens with the Demo banner (checked again on each page change).
 */
/** [77] The counts beside the nav items; null when unknown, and then no count shows. */
export type NavCounts = {today: number | null; apps: number | null; notices: number | null};

/** A count beside a nav item, as text in a badge (a count, never colour alone); what needs you today is red. */
const navCount = (count: number | null, isUrgent = false) => (count ? <Badge label={String(count)} variant={isUrgent ? 'error' : 'neutral'} /> : undefined);

export function RegisterShell({
  children,
  counts,
  user,
  workspaces,
  hasDemoData,
  hasPasswordSignIn,
}: {
  children: React.ReactNode;
  counts: NavCounts;
  user: SignedInUser;
  workspaces: CurrentWorkspace;
  hasDemoData: boolean | null;
  /** [82] False with AWS Cognito sign-in: no password to change here. */
  hasPasswordSignIn: boolean;
}) {
  const pathname = usePathname();
  useWorkspaceTabsInStep(workspaces.current.id);
  const item = (label: string, route: string, icon: SvgIcon, endContent?: React.ReactNode) => (
    <SideNavItem label={label} href={route} icon={icon} isSelected={isUnder(pathname, route)} endContent={endContent} />
  );
  return (
    <AppShell
      height="auto"
      variant="wash"
      sideNav={
        <SideNav
          header={<SideNavHeading heading={PRODUCT_NAME} subheading="by Obsidian Software" headingHref={ROUTES.home} icon={<BrandMark />} />}
          topContent={<SidebarRule />}
          footer={<WorkspaceCard name={workspaces.current.name} subtitle={`${user.name} · ${user.role === MEMBER_ROLE.admin ? 'Admin' : 'Member'}`} />}>
          <SideNavSection title="Workspace" isHeaderHidden>
            {item('Overview', ROUTES.home, OverviewIcon, navCount(counts.today, true))}
            {item('Applications', ROUTES.applications, AppsIcon, navCount(counts.apps))}
            {item('Notices', ROUTES.notices, NoticesIcon, navCount(counts.notices))}
            {/* [93] Governance › CIMA sits under Governance; Governance stays selected only for its own pages. */}
            <SideNavItem label="Governance" href={ROUTES.governance} icon={GovernanceIcon} isSelected={isUnder(pathname, ROUTES.governance) && !isUnder(pathname, ROUTES.governanceCima)}>
              <SideNavItem label="CIMA" href={ROUTES.governanceCima} isSelected={isUnder(pathname, ROUTES.governanceCima)} />
            </SideNavItem>
          </SideNavSection>
          <SidebarRule />
          <SideNavSection title="Admin" isHeaderHidden>
            {item('Settings', ROUTES.settings, SettingsIcon)}
          </SideNavSection>
        </SideNav>
      }>
      <CurrentUserProvider value={user}>
        <CurrentWorkspaceProvider value={workspaces}>
          <PasswordSignInProvider value={hasPasswordSignIn}>
            {/* A new answer from the layout (after demo data is loaded or removed here) starts the banner afresh. */}
            <DemoState key={String(hasDemoData)} initial={hasDemoData} />
            {children}
          </PasswordSignInProvider>
        </CurrentWorkspaceProvider>
      </CurrentUserProvider>
    </AppShell>
  );
}

/**
 * [81] Every tab of the register shares one session, so one workspace. A tab that shows a workspace tells the others;
 * one still showing another workspace (switched in another tab) reloads, so it shows the new name and never saves into
 * a workspace its person no longer sees.
 */
function useWorkspaceTabsInStep(workspaceId: string) {
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') {
      return;
    }
    const channel = new BroadcastChannel(WORKSPACE_CHANNEL);
    channel.onmessage = (event: MessageEvent<string>) => {
      if (event.data !== workspaceId) {
        window.location.reload();
      }
    };
    channel.postMessage(workspaceId);
    return () => channel.close();
  }, [workspaceId]);
}
