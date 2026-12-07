import {and, eq, isNull} from 'drizzle-orm';
import {AUDIT_ACTION, NOT_AFFECTED_REASON_MAX_LENGTH, NOT_AFFECTED_REASON_MIN_LENGTH} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appDependencies, dependencyNotAffected} from '@/lib/db/schema';
import type {Actor} from './actor';
import {lockActiveApp} from './app-scope';
import {findAdvisory, isNotAffected, loadDependencies, type DependencyRecord, type FoundAdvisory} from './dependency-advisories';
import {isCheckViolation, isUniqueViolation, NotFoundError, ValidationError} from './errors';
import {notAffectedNote} from './not-affected-notes';
import {recordAppEvent} from './notice-actions';
import {requiredText} from './validation';

/**
 * [129] A person records that one advisory monitoring found does not affect the version of a package an app uses (OSV
 * cannot always see a fix shipped outside the registry), or withdraws that record. While it applies the advisory counts
 * nowhere: status, score and notices all read `affectingAdvisories`. Only an active app's package, only an advisory the
 * OSV check found, and only by a person (the route refuses API keys and AI agents). Each is an audit event that names
 * the package, version and advisory; the reason is free text, so the event names its field, never its words.
 */

export type NotAffectedInput = {advisoryId?: unknown; reason?: unknown};

export const NOT_ON_PACKAGE = 'That advisory is not on this package';
const REASON_FIELD = 'reason';
export const REASON_LENGTH = `The reason must be ${NOT_AFFECTED_REASON_MIN_LENGTH} to ${NOT_AFFECTED_REASON_MAX_LENGTH} characters: say why this version is not affected`;

/** Marks the advisory Not affected for the version in use now, with the person's reason. */
export async function markNotAffected(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  dependencyId: string,
  input: NotAffectedInput,
  actor: Actor,
  userId: string,
): Promise<void> {
  const reason = notAffectedReason(input.reason);
  const advisoryId = requiredText(input.advisoryId, 'advisoryId');
  try {
    await db.transaction(async (tx) => {
      const dependency = await lockedDependency(tx, workspaceId, appId, dependencyId);
      const advisory = foundAdvisory(dependency, advisoryId);
      if (isNotAffected(advisory)) {
        throw new ValidationError(`${advisory.id} is already marked Not affected on ${dependency.name} ${dependency.currentVersion}`);
      }
      await tx.insert(dependencyNotAffected).values({
        id: newId(),
        workspaceId,
        appId: dependency.appId,
        dependencyId: dependency.id,
        advisoryId: advisory.id,
        packageName: dependency.name,
        version: dependency.currentVersion,
        reason,
        decidedByUserId: userId,
        decidedByName: actor.name,
        decidedAt: new Date(),
      });
      await recordAppEvent(tx, workspaceId, dependency.appId, {
        action: AUDIT_ACTION.notAffectedMarked,
        actor,
        fromValue: null,
        toValue: advisory.id,
        note: notAffectedNote(dependency.name, dependency.currentVersion),
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError('That advisory is already marked Not affected on this version');
    }
    if (isCheckViolation(error)) {
      throw new ValidationError(REASON_LENGTH);
    }
    throw error;
  }
}

/** Withdraws the record that applies to the advisory now: it counts again at once. */
export async function withdrawNotAffected(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  dependencyId: string,
  input: NotAffectedInput,
  actor: Actor,
  userId: string,
): Promise<void> {
  const advisoryId = requiredText(input.advisoryId, 'advisoryId');
  await db.transaction(async (tx) => {
    const dependency = await lockedDependency(tx, workspaceId, appId, dependencyId);
    const advisory = foundAdvisory(dependency, advisoryId);
    const record = advisory.notAffected;
    if (!record?.isApplying) {
      throw new ValidationError(`${advisory.id} has no Not affected record in force on ${dependency.name} ${dependency.currentVersion}`);
    }
    await tx
      .update(dependencyNotAffected)
      .set({withdrawnAt: new Date(), withdrawnByUserId: userId})
      .where(and(eq(dependencyNotAffected.id, record.id), isNull(dependencyNotAffected.withdrawnAt)));
    await recordAppEvent(tx, workspaceId, dependency.appId, {
      action: AUDIT_ACTION.notAffectedWithdrawn,
      actor,
      fromValue: advisory.id,
      toValue: null,
      note: `${dependency.name} ${dependency.currentVersion}`,
    });
  });
}

/**
 * The reason, trimmed: required, and long enough to say why. Counted in whole characters (an emoji is one), as the
 * database's check counts them, never in UTF-16 units.
 */
export function notAffectedReason(value: unknown): string {
  const reason = requiredText(value, REASON_FIELD);
  const characters = [...reason].length;
  if (characters < NOT_AFFECTED_REASON_MIN_LENGTH || characters > NOT_AFFECTED_REASON_MAX_LENGTH) {
    throw new ValidationError(REASON_LENGTH);
  }
  return reason;
}

/**
 * The dependency of an active app, with its advisories. The app's row is held until the change commits, so an import or
 * a deploy report (which hold it too) cannot change the version in between. An archived app's package is a 404.
 */
async function lockedDependency(tx: AppDatabase, workspaceId: string, appId: string, dependencyId: string): Promise<DependencyRecord> {
  await lockActiveApp(tx, workspaceId, appId);
  const [dependency] = isUuid(dependencyId)
    ? await loadDependencies(tx, and(eq(appDependencies.workspaceId, workspaceId), eq(appDependencies.appId, appId), eq(appDependencies.id, dependencyId)))
    : [];
  if (!dependency) {
    throw new NotFoundError('Dependency not found');
  }
  return dependency;
}

/** The advisory the OSV check found on the package; an id only recorded by hand is a 400, any other id a 404. */
function foundAdvisory(dependency: DependencyRecord, advisoryId: string): FoundAdvisory {
  const advisory = findAdvisory(dependency, advisoryId);
  if (advisory) {
    return advisory;
  }
  if (dependency.vulnerabilities.some((id) => id.toUpperCase() === advisoryId.toUpperCase())) {
    throw new ValidationError('Only an advisory monitoring found can be marked Not affected: remove an id recorded by hand from the package instead');
  }
  throw new NotFoundError(NOT_ON_PACKAGE);
}
