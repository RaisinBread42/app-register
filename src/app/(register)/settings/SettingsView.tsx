'use client';

import {useRouter} from 'next/navigation';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {SETTINGS_SECTION, settingsRoute, type SettingsSection} from '@/lib/constants';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';

const SECTION_LABEL: Record<SettingsSection, string> = {
  [SETTINGS_SECTION.sources]: 'Sources and syncing',
  [SETTINGS_SECTION.people]: 'People',
  [SETTINGS_SECTION.apiKeys]: 'API keys',
  [SETTINGS_SECTION.agents]: 'AI agents',
  [SETTINGS_SECTION.scoring]: 'Health scoring',
  [SETTINGS_SECTION.notifications]: 'Notifications',
  [SETTINGS_SECTION.users]: 'Users',
  [SETTINGS_SECTION.data]: 'Data',
  [SETTINGS_SECTION.workspace]: 'Workspace',
  [SETTINGS_SECTION.sharing]: 'Sharing',
};

const SECTION_DESCRIPTION: Record<SettingsSection, string> = {
  [SETTINGS_SECTION.sources]: 'Where the register’s data comes from, when each source last answered, and how it stays up to date.',
  [SETTINGS_SECTION.people]: 'Everyone who can own an application in this workspace.',
  [SETTINGS_SECTION.apiKeys]: 'Scoped keys that let agents and scripts read and write the register.',
  [SETTINGS_SECTION.agents]: 'AI agents connected to an account for up to an hour, after the person approved them in the browser. Disconnect one to stop it at once.',
  [SETTINGS_SECTION.scoring]: 'How health scores are worked out, and what switching to the weighted scoring would change.',
  [SETTINGS_SECTION.notifications]: 'Who gets the 90, 60 and 30-day deadline reminders and the weekly digest, whether they are sent, and what was sent.',
  [SETTINGS_SECTION.users]: 'Who can sign in to this workspace, and whether they are an Admin or a Member.',
  [SETTINGS_SECTION.data]: 'Export every record of this workspace, and how long records are kept.',
  [SETTINGS_SECTION.workspace]: 'This workspace’s name, who is a member, and who is invited to join.',
  [SETTINGS_SECTION.sharing]: 'Read-only links to this workspace’s summary, for a manager or an auditor who has no account. Owners show as initials and no email is shared.',
};

/** Settings frame: one tab per section the user may open ([37]: Members see fewer); the section in the URL, so it can be linked to and survives Back. */
export function SettingsView({section, sections, children}: {section: SettingsSection; sections: readonly SettingsSection[]; children: React.ReactNode}) {
  const router = useRouter();
  return (
    <PageFrame crumbs={[{label: 'Settings', href: settingsRoute(SETTINGS_SECTION.sources)}, {label: SECTION_LABEL[section]}]}>
      <PageHeader title="Settings" description={SECTION_DESCRIPTION[section]} />
      <TabList
        value={section}
        onChange={(value) => router.push(settingsRoute(value as SettingsSection), {scroll: false})}
        role="tablist"
        hasDivider>
        {sections.map((value) => (
          <Tab key={value} value={value} label={SECTION_LABEL[value]} />
        ))}
      </TabList>
      {children}
    </PageFrame>
  );
}
