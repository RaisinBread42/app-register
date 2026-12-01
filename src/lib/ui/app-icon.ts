/** [80] Which icon an application shows: its fetched icon when one is stored, else its initials. */

type IconState = {id: string; hasIcon: boolean; iconFetchedAt: string | null};

/** The version that goes in the icon's URL, or null when the app shows its initials. */
export function iconVersion(app: Pick<IconState, 'hasIcon' | 'iconFetchedAt'>): string | null {
  return app.hasIcon && app.iconFetchedAt ? app.iconFetchedAt : null;
}

/** Each app's icon version by id, for the views that only know an app's id and name (notices, history, dates). */
export function iconVersions(apps: readonly IconState[] | null): Record<string, string> {
  return Object.fromEntries((apps ?? []).flatMap((app) => {
    const version = iconVersion(app);
    return version ? [[app.id, version]] : [];
  }));
}
