'use client';

import {usePathname, useSearchParams} from 'next/navigation';
import {SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {ROUTES, SETTINGS_SECTION, settingsRoute, UI_QUERY, type MemberRole, type SettingsSection} from '@/lib/constants';
import {settingsSection} from '@/lib/ui/list-filters';
import {openSettingsSection, SETTINGS_SECTION_GROUPS, SETTINGS_SECTION_LABEL, settingsSectionsFor} from '@/lib/ui/settings-sections';

/**
 * The Settings section open now: on Settings itself, the one the page shows; a person's own page sits under People.
 * Any other page under Settings (a page that does not exist) marks none.
 */
function currentSection(pathname: string, asked: string | null, sections: readonly SettingsSection[]): SettingsSection | null {
  if (pathname.startsWith(`${ROUTES.settings}/${SETTINGS_SECTION.people}/`)) {
    return SETTINGS_SECTION.people;
  }
  return pathname === ROUTES.settings ? openSettingsSection(settingsSection(asked ?? undefined), sections) : null;
}

/**
 * [121] The Settings navigation, under Settings in the side nav while a Settings page is open (Figma 34:4855 dark,
 * 34:5079 light): the sections in their groups, only those the person may open ([37]), the open one marked.
 */
export function SettingsNav({role}: {role: MemberRole}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sections = settingsSectionsFor(role);
  const current = currentSection(pathname, searchParams.get(UI_QUERY.section), sections);
  return SETTINGS_SECTION_GROUPS.map(({title, sections: grouped}) => {
    const visible = grouped.filter((section) => sections.includes(section));
    return (
      visible.length > 0 && (
        <SideNavSection key={title} title={title}>
          {visible.map((section) => (
            <SideNavItem key={section} label={SETTINGS_SECTION_LABEL[section]} href={settingsRoute(section)} size="sm" isSelected={section === current} />
          ))}
        </SideNavSection>
      )
    );
  });
}
