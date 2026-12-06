import {describe, expect, it} from 'vitest';
import {SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import {noDeploysWords} from './deploys';

/** [128] The words of the Deploys tab. */

describe('[128] the Deploys tab', () => {
  it('AC6: an app with no reports shows an empty state that points to Settings › Sync on every deploy; an archived one, which takes no reports, is not sent there', () => {
    const empty = noDeploysWords(false);
    expect(empty.title).toBe('No deploys reported');
    expect(empty.description).toContain('Settings › Sources and syncing › Sync on every deploy');
    expect(empty.settingsHref).toBe(settingsRoute(SETTINGS_SECTION.sources));

    const archived = noDeploysWords(true);
    expect(archived.settingsHref).toBeNull();
    expect(archived.description).not.toContain('Sync on every deploy');
  });
});
