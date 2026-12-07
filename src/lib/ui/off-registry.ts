import type {Advisory} from './api-client';
import {isNotAffected} from './register-view';

/**
 * [157] What App Register says of an advisory on a package installed from outside the npm registry (`sourceHost`, a
 * plain host name the API validated). Text only: the host is never made a link.
 */

/** The sentence beside such an advisory: why the advisory database cannot tell, and what a person can do. Null for a package from the npm registry. */
export function offRegistryLine(sourceHost: string | null | undefined): string | null {
  return sourceHost
    ? `Installed from ${sourceHost}, not the npm registry. The advisory database tracks npm versions only, so it cannot tell whether this version is fixed. If the vendor's notes say it is, mark it Not affected.`
    : null;
}

/** The reason the Not affected form starts with: a suggestion the person edits or replaces. Empty for a package from the npm registry. */
export function suggestedNotAffectedReason(sourceHost: string | null | undefined): string {
  return sourceHost ? `Installed from ${sourceHost}, outside the npm registry; the vendor's version includes the fix` : '';
}

/** Just enough of a package to say why it is flagged: where it came from and its advisories. */
type FlaggedPackage = {sourceHost?: string | null; advisories: (Advisory & {fixedVersion?: string | null})[]};

/** Whether an advisory that counts has no fixed version listed (OSV lists none above the version in use). */
const hasNoFixListed = (item: FlaggedPackage) => item.advisories.some((advisory) => !isNotAffected(advisory) && advisory.fixedVersion === null);

/**
 * [157] Beside the severity badges of a package from outside the npm registry with an advisory that counts: where it came
 * from and why the advisory database cannot tell. Null otherwise.
 */
export function offRegistryStatus(item: FlaggedPackage): string | null {
  if (!item.sourceHost || !item.advisories.some((advisory) => !isNotAffected(advisory))) {
    return null;
  }
  const why = hasNoFixListed(item) ? 'the advisory database lists no fixed npm version' : 'the advisory database tracks npm versions only';
  return `Installed from ${item.sourceHost} · ${why}: check the vendor's notes`;
}

/** [157] Why a direct package is flagged, beside its severity badges: from outside the registry, or no fixed version listed; null when neither. */
export function flaggedReason(item: FlaggedPackage): string | null {
  return offRegistryStatus(item) ?? (hasNoFixListed(item) ? 'No fixed version listed' : null);
}
