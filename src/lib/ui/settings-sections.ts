import {MEMBER_ROLE, MEMBER_SETTINGS_SECTIONS, SETTINGS_SECTION, SETTINGS_SECTIONS, type MemberRole, type SettingsSection} from '@/lib/constants';

/** [121] Each Settings section's name: its nav item, its breadcrumb and its page title. */
export const SETTINGS_SECTION_LABEL: Record<SettingsSection, string> = {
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

/** [121] The Settings navigation's groups, in the side nav under Settings (Figma 34:4855 dark, 34:5079 light). */
export const SETTINGS_SECTION_GROUPS: readonly {title: string; sections: readonly SettingsSection[]}[] = [
  {title: 'Monitoring', sections: [SETTINGS_SECTION.sources, SETTINGS_SECTION.scoring, SETTINGS_SECTION.notifications]},
  {title: 'People & access', sections: [SETTINGS_SECTION.people, SETTINGS_SECTION.users, SETTINGS_SECTION.apiKeys, SETTINGS_SECTION.agents]},
  {title: 'Administration', sections: [SETTINGS_SECTION.workspace, SETTINGS_SECTION.data, SETTINGS_SECTION.sharing]},
];

/** [37] The Settings sections a person may open: an Admin sees them all, a Member fewer. */
export function settingsSectionsFor(role: MemberRole | undefined): readonly SettingsSection[] {
  return role === MEMBER_ROLE.admin ? SETTINGS_SECTIONS : MEMBER_SETTINGS_SECTIONS;
}

/** [37] The section Settings shows: the one asked for when the person may open it, else their first. */
export function openSettingsSection(asked: SettingsSection, sections: readonly SettingsSection[]): SettingsSection {
  return sections.includes(asked) ? asked : sections[0];
}
