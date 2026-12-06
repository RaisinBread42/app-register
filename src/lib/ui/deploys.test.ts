import {describe, expect, it} from 'vitest';
import {SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import {noDeploysWords} from './deploys';

/** [128] The words of the Deploys tab. */

describe('[128] the Deploys tab', () => {
  it('AC6: an app with no reports shows an empty state that points to Settings › Sync on every deploy: an Admin gets the way there, a Member (who cannot open that section) is told to ask an Admin, and an archived app, which takes no reports, sends no one there', () => {
    const admin = noDeploysWords(false, true);
    expect(admin.title).toBe('No deploys reported');
    expect(admin.description).toContain('Settings › Sources and syncing › Sync on every deploy');
    expect(admin.settingsHref).toBe(settingsRoute(SETTINGS_SECTION.sources));

    const member = noDeploysWords(false, false);
    expect(member.description).toMatch(/^Ask an Admin to add a deploy step: Settings › Sources and syncing › Sync on every deploy\./);
    expect(member.settingsHref).toBeNull();

    const archived = noDeploysWords(true, true);
    expect(archived.settingsHref).toBeNull();
    expect(archived.description).not.toContain('Sync on every deploy');
  });
});
