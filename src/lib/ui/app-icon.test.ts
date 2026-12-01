import {describe, expect, it} from 'vitest';
import {appIconRoute} from '@/lib/constants';
import {iconVersion, iconVersions} from './app-icon';

const FETCHED = '2026-12-01T09:30:00.000Z';

describe('which icon an application shows [80]', () => {
  it('AC3: an app with a stored icon shows it (its URL changes with each fetch); with none, its initials stay', () => {
    expect(iconVersion({hasIcon: true, iconFetchedAt: FETCHED})).toBe(FETCHED);
    expect(iconVersion({hasIcon: false, iconFetchedAt: FETCHED})).toBeNull();
    expect(iconVersion({hasIcon: false, iconFetchedAt: null})).toBeNull();
    expect(iconVersions([{id: 'a', hasIcon: true, iconFetchedAt: FETCHED}, {id: 'b', hasIcon: false, iconFetchedAt: null}])).toEqual({a: FETCHED});
    expect(iconVersions(null)).toEqual({});
    expect(appIconRoute('a/../b', FETCHED)).toBe(`/applications/a%2F..%2Fb/icon?v=${encodeURIComponent(FETCHED)}`);
  });
});
