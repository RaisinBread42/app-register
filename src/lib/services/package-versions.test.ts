import {describe, expect, it} from 'vitest';
import {isNewerThanLatest} from './package-versions';

/** [129] A registry latest older than the version in use is no upgrade target. */
describe('[129] the version in use is newer than the registry latest', () => {
  it('a release outranks its own prerelease: 1.0.0 in use is newer than a 1.0.0-rc.1 latest', () => {
    expect(isNewerThanLatest('1.0.0', '1.0.0-rc.1')).toBe(true);
    expect(isNewerThanLatest('1.0.0-rc.1', '1.0.0')).toBe(false);
  });

  it('a higher version is newer even as a prerelease: 2.0.0-beta.1 over 1.9.0, and 0.20.3 over 0.18.5', () => {
    expect(isNewerThanLatest('2.0.0-beta.1', '1.9.0')).toBe(true);
    expect(isNewerThanLatest('0.20.3', '0.18.5')).toBe(true);
  });

  it('the same version, two prereleases of one version, a lower version, a range or no latest is never newer', () => {
    expect(isNewerThanLatest('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerThanLatest('1.0.0-rc.2', '1.0.0-rc.1')).toBe(false);
    expect(isNewerThanLatest('1.9.0', '2.0.0')).toBe(false);
    expect(isNewerThanLatest('^2.0.0', '1.0.0')).toBe(false);
    expect(isNewerThanLatest('2.0.0', null)).toBe(false);
  });
});
