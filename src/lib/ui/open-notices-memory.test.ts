import {afterEach, describe, expect, it, vi} from 'vitest';
import {SECTION_STATE, UI_STORAGE_KEY} from '@/lib/constants';
import {isSectionCollapsed, rememberSectionCollapsed} from './open-notices-memory';

const KEY = UI_STORAGE_KEY.openNoticesCollapsed;

/** A browser's localStorage, kept in a Map; `isBlocked` makes every access throw as a private window can. */
function browserStorage({isBlocked = false} = {}) {
  const entries = new Map<string, string>();
  const refuse = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  const localStorage = {
    getItem: (key: string) => (isBlocked ? refuse() : (entries.get(key) ?? null)),
    setItem: (key: string, value: string) => (isBlocked ? refuse() : void entries.set(key, value)),
  };
  vi.stubGlobal('window', {localStorage});
  return entries;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('[144] Open notices collapse, remembered per browser', () => {
  it('AC2: Open notices start expanded in a browser that has remembered nothing', () => {
    browserStorage();
    expect(isSectionCollapsed(KEY)).toBe(false);
  });

  it('AC3: collapsing is remembered in this browser for every application and after a reload, and so is expanding again', () => {
    const entries = browserStorage();
    rememberSectionCollapsed(KEY, true);
    // One key for the browser, not one per application: FutureMe's choice holds on every application's page.
    expect([...entries.keys()]).toEqual([UI_STORAGE_KEY.openNoticesCollapsed]);
    expect(isSectionCollapsed(KEY)).toBe(true);
    rememberSectionCollapsed(KEY, false);
    expect(entries.get(UI_STORAGE_KEY.openNoticesCollapsed)).toBe(SECTION_STATE.expanded);
    expect(isSectionCollapsed(KEY)).toBe(false);
  });

  it('a stored value it does not know (an older format, or edited by hand) reads as expanded', () => {
    const entries = browserStorage();
    for (const value of ['true', '1', 'Collapsed', '']) {
      entries.set(UI_STORAGE_KEY.openNoticesCollapsed, value);
      expect(isSectionCollapsed(KEY), value).toBe(false);
    }
  });

  it('with storage blocked (a private window), it starts expanded and remembering a choice never throws', () => {
    browserStorage({isBlocked: true});
    expect(isSectionCollapsed(KEY)).toBe(false);
    expect(() => rememberSectionCollapsed(KEY, true)).not.toThrow();
  });

  it('on the server, where there is no window, it reads as expanded', () => {
    expect(typeof window).toBe('undefined');
    expect(isSectionCollapsed(KEY)).toBe(false);
    expect(() => rememberSectionCollapsed(KEY, true)).not.toThrow();
  });

  it('[160] Score history is remembered under its own key: collapsing it leaves Open notices as they were', () => {
    const entries = browserStorage();
    rememberSectionCollapsed(UI_STORAGE_KEY.scoreHistoryCollapsed, true);
    expect(isSectionCollapsed(UI_STORAGE_KEY.scoreHistoryCollapsed)).toBe(true);
    expect(isSectionCollapsed(KEY)).toBe(false);
    expect([...entries.keys()]).toEqual([UI_STORAGE_KEY.scoreHistoryCollapsed]);
  });
});
