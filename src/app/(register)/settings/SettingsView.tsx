'use client';

import {ROUTES, SETTINGS_SECTION, type SettingsSection} from '@/lib/constants';
import {SETTINGS_SECTION_LABEL} from '@/lib/ui/settings-sections';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';

const SECTION_DESCRIPTION: Record<SettingsSection, string> = {
  [SETTINGS_SECTION.sources]: 'Where the register’s data comes from, when each source last answered, and how it stays up to date.',
  [SETTINGS_SECTION.people]: 'Everyone who can own an application in this workspace.',
  [SETTINGS_SECTION.apiKeys]: 'Scoped keys that let agents and scripts read and write the register.',
  [SETTINGS_SECTION.agents]: 'AI agents connected to an account for up to an hour, after the person approved them in the browser. Disconnect one to stop it at once.',
  [SETTINGS_SECTION.scoring]: 'How health scores are worked out, and what switching to the weighted scoring would change.',
  [SETTINGS_SECTION.notifications]: 'Deadline reminders, weekly digest and delivery history.',
  [SETTINGS_SECTION.users]: 'Who can sign in to this workspace, and whether they are an Admin or a Member.',
  [SETTINGS_SECTION.data]: 'Export every record of this workspace, and how long records are kept.',
  [SETTINGS_SECTION.workspace]: 'This workspace’s name, who is a member, and who is invited to join.',
  [SETTINGS_SECTION.sharing]: 'Read-only links to this workspace’s summary, for a manager or an auditor who has no account. Owners show as initials and no email is shared.',
};

/**
 * [121] The Settings frame (Figma 32:4668, 30:3850, 32:4785): the section's name as the page title with what it holds
 * below it, then the section. The sections are listed under Settings in the side nav (SettingsNav); the open one is
 * in the URL, so it can be linked to and survives Back.
 */
export function SettingsView({section, children}: {section: SettingsSection; children: React.ReactNode}) {
  return (
    <PageFrame crumbs={[{label: 'Settings', href: ROUTES.settings}, {label: SETTINGS_SECTION_LABEL[section]}]}>
      <PageHeader title={SETTINGS_SECTION_LABEL[section]} description={SECTION_DESCRIPTION[section]} />
      {children}
    </PageFrame>
  );
}
