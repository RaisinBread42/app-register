import {useState, useSyncExternalStore} from 'react';
import {SECTION_STATE, UI_STORAGE_KEY} from '@/lib/constants';

/**
 * [144] Whether an application page's "Open notices" section is collapsed, kept per browser so the choice holds on
 * every application and after a reload. Storage can be blocked (private windows), so every access is guarded and
 * expanded is the fallback.
 */
const KEY = UI_STORAGE_KEY.openNoticesCollapsed;

export function rememberOpenNoticesCollapsed(isCollapsed: boolean): void {
  try {
    window.localStorage.setItem(KEY, isCollapsed ? SECTION_STATE.collapsed : SECTION_STATE.expanded);
  } catch {
    // Storage blocked: the choice holds on this page only.
  }
}

/** True only when this browser remembers the section collapsed; nothing stored, any other value or no storage is expanded. */
export function isOpenNoticesCollapsed(): boolean {
  try {
    return window.localStorage.getItem(KEY) === SECTION_STATE.collapsed;
  } catch {
    return false;
  }
}

const noSubscription = () => () => {};
const expandedOnServer = () => false;

/**
 * The section's state and how to change it. The server and the first paint show it expanded (so hydration matches),
 * then the remembered choice applies. A choice made on the page holds there even when storage refuses it.
 */
export function useOpenNoticesCollapsed(): [boolean, (isCollapsed: boolean) => void] {
  const remembered = useSyncExternalStore(noSubscription, isOpenNoticesCollapsed, expandedOnServer);
  const [chosen, setChosen] = useState<boolean | null>(null);
  function choose(isCollapsed: boolean) {
    setChosen(isCollapsed);
    rememberOpenNoticesCollapsed(isCollapsed);
  }
  return [chosen ?? remembered, choose];
}
