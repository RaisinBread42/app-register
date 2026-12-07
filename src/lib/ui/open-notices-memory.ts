import {useState, useSyncExternalStore} from 'react';
import {SECTION_STATE, type UiStorageKey} from '@/lib/constants';

/**
 * [144] Whether a collapsible section of an application page ("Open notices", [160] "Score history") is collapsed, kept
 * per browser under the section's own key so the choice holds on every application and after a reload. Storage can be
 * blocked (private windows), so every access is guarded and expanded is the fallback.
 */
export function rememberSectionCollapsed(key: UiStorageKey, isCollapsed: boolean): void {
  try {
    window.localStorage.setItem(key, isCollapsed ? SECTION_STATE.collapsed : SECTION_STATE.expanded);
  } catch {
    // Storage blocked: the choice holds on this page only.
  }
}

/** True only when this browser remembers the section collapsed; nothing stored, any other value or no storage is expanded. */
export function isSectionCollapsed(key: UiStorageKey): boolean {
  try {
    return window.localStorage.getItem(key) === SECTION_STATE.collapsed;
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
export function useSectionCollapsed(key: UiStorageKey): [boolean, (isCollapsed: boolean) => void] {
  const remembered = useSyncExternalStore(noSubscription, () => isSectionCollapsed(key), expandedOnServer);
  const [chosen, setChosen] = useState<boolean | null>(null);
  function choose(isCollapsed: boolean) {
    setChosen(isCollapsed);
    rememberSectionCollapsed(key, isCollapsed);
  }
  return [chosen ?? remembered, choose];
}
