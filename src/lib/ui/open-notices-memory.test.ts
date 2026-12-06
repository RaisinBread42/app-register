import {afterEach, describe, expect, it, vi} from 'vitest';
import {SECTION_STATE, UI_STORAGE_KEY} from '@/lib/constants';
import {isOpenNoticesCollapsed, rememberOpenNoticesCollapsed} from './open-notices-memory';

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
    expect(isOpenNoticesCollapsed()).toBe(false);
  });

  it('AC3: collapsing is remembered in this browser for every application and after a reload, and so is expanding again', () => {
    const entries = browserStorage();
    rememberOpenNoticesCollapsed(true);
    // One key for the browser, not one per application: FutureMe's choice holds on every application's page.
    expect([...entries.keys()]).toEqual([UI_STORAGE_KEY.openNoticesCollapsed]);
    expect(isOpenNoticesCollapsed()).toBe(true);
    rememberOpenNoticesCollapsed(false);
    expect(entries.get(UI_STORAGE_KEY.openNoticesCollapsed)).toBe(SECTION_STATE.expanded);
    expect(isOpenNoticesCollapsed()).toBe(false);
  });

  it('a stored value it does not know (an older format, or edited by hand) reads as expanded', () => {
    const entries = browserStorage();
    for (const value of ['true', '1', 'Collapsed', '']) {
      entries.set(UI_STORAGE_KEY.openNoticesCollapsed, value);
      expect(isOpenNoticesCollapsed(), value).toBe(false);
    }
  });

  it('with storage blocked (a private window), it starts expanded and remembering a choice never throws', () => {
    browserStorage({isBlocked: true});
    expect(isOpenNoticesCollapsed()).toBe(false);
    expect(() => rememberOpenNoticesCollapsed(true)).not.toThrow();
  });

  it('on the server, where there is no window, it reads as expanded', () => {
    expect(typeof window).toBe('undefined');
    expect(isOpenNoticesCollapsed()).toBe(false);
    expect(() => rememberOpenNoticesCollapsed(true)).not.toThrow();
  });
});
