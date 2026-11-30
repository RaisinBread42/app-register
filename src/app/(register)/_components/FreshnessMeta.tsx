import {Link} from '@astryxdesign/core/Link';
import {SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import type {FreshnessLine} from '@/lib/ui/overview';

export const SOURCES_LINK = settingsRoute(SETTINGS_SECTION.sources);

/** "Checked 4 min ago · all 3 sources up to date"; a state that is not up to date links to Settings › Sources. */
export function FreshnessMeta({line}: {line: FreshnessLine}) {
  const state = line.state && (line.isOutOfDate ? <Link href={SOURCES_LINK}>{line.state}</Link> : line.state);
  return (
    <>
      {line.checked}
      {line.checked && state && ' · '}
      {state}
    </>
  );
}
