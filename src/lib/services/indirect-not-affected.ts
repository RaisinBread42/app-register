import {and, eq, isNull} from 'drizzle-orm';
import {AUDIT_ACTION} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appIndirectPackages, indirectNotAffected} from '@/lib/db/schema';
import type {Actor} from './actor';
import {lockActiveApp} from './app-scope';
import {findAdvisory, isNotAffected} from './dependency-advisories';
import {isCheckViolation, isUniqueViolation, NotFoundError, ValidationError} from './errors';
import {loadIndirectPackages, type IndirectAdvisory, type IndirectPackageRecord} from './indirect-packages';
import {NOT_ON_PACKAGE, notAffectedReason, REASON_LENGTH, type NotAffectedInput} from './not-affected';
import {indirectNotAffectedNote} from './not-affected-notes';
import {recordAppEvent} from './notice-actions';
import {requiredText} from './validation';

/**
 * [130] AC8: [129]'s Not affected on an indirect package's advisory, with the same rules. A person records that an
 * advisory OSV found does not affect the version of an indirect package an app has installed, or withdraws that record.
 * While it applies the advisory counts nowhere: status, at-risk counts, score and notices. Only an active app's package,
 * only an advisory the OSV check found, and only by a person (the route refuses API keys and AI agents). Each is an
 * audit event that names the package, version and advisory; the reason is free text, so the event names its field,
 * never its words. The record covers the package name and version, so it stops applying when the version installed
 * changes.
 */


/** Marks the advisory Not affected on the indirect package's version, with the person's reason. */
export async function markIndirectNotAffected(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  packageId: string,
  input: NotAffectedInput,
  actor: Actor,
  userId: string,
): Promise<void> {
  const reason = notAffectedReason(input.reason);
  const advisoryId = requiredText(input.advisoryId, 'advisoryId');
  try {
    await db.transaction(async (tx) => {
      const row = await lockedIndirectPackage(tx, workspaceId, appId, packageId);
      const advisory = foundAdvisory(row, advisoryId);
      if (isNotAffected(advisory)) {
        throw new ValidationError(`${advisory.id} is already marked Not affected on ${row.name} ${row.version}`);
      }
      await tx.insert(indirectNotAffected).values({
        id: newId(),
        workspaceId,
        appId: row.appId,
        advisoryId: advisory.id,
        packageName: row.name,
        version: row.version,
        reason,
        decidedByUserId: userId,
        decidedByName: actor.name,
        decidedAt: new Date(),
      });
      await recordAppEvent(tx, workspaceId, row.appId, {
        action: AUDIT_ACTION.notAffectedMarked,
        actor,
        fromValue: null,
        toValue: advisory.id,
        note: indirectNotAffectedNote(row.name, row.version),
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

/** Withdraws the record that applies to the advisory on the indirect package now: it counts again at once. */
export async function withdrawIndirectNotAffected(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  packageId: string,
  input: NotAffectedInput,
  actor: Actor,
  userId: string,
): Promise<void> {
  const advisoryId = requiredText(input.advisoryId, 'advisoryId');
  await db.transaction(async (tx) => {
    const row = await lockedIndirectPackage(tx, workspaceId, appId, packageId);
    const advisory = foundAdvisory(row, advisoryId);
    const record = advisory.notAffected;
    if (!record?.isApplying) {
      throw new ValidationError(`${advisory.id} has no Not affected record in force on ${row.name} ${row.version}`);
    }
    await tx
      .update(indirectNotAffected)
      .set({withdrawnAt: new Date(), withdrawnByUserId: userId})
      .where(and(eq(indirectNotAffected.id, record.id), isNull(indirectNotAffected.withdrawnAt)));
    await recordAppEvent(tx, workspaceId, row.appId, {
      action: AUDIT_ACTION.notAffectedWithdrawn,
      actor,
      fromValue: advisory.id,
      toValue: null,
      note: `${row.name} ${row.version}, indirect`,
    });
  });
}

/**
 * The indirect package of an active app, with its advisories. The app's row is held until the change commits, so an
 * import, a repository read or a deploy report (which hold it too) cannot change the version in between. An archived
 * app's package, or one that is also a direct dependency at that version (it counts as direct), is a 404.
 */
async function lockedIndirectPackage(tx: AppDatabase, workspaceId: string, appId: string, packageId: string): Promise<IndirectPackageRecord> {
  await lockActiveApp(tx, workspaceId, appId);
  const [row] = isUuid(packageId)
    ? await loadIndirectPackages(tx, and(eq(appIndirectPackages.workspaceId, workspaceId), eq(appIndirectPackages.appId, appId), eq(appIndirectPackages.id, packageId)))
    : [];
  if (!row) {
    throw new NotFoundError('Indirect package not found');
  }
  return row;
}

/** The advisory the OSV check found on the package (by its id or an alias, any case); any other id is a 404. */
function foundAdvisory(row: IndirectPackageRecord, advisoryId: string): IndirectAdvisory {
  const advisory = findAdvisory({vulnerabilities: [], advisories: row.advisories}, advisoryId);
  if (!advisory) {
    throw new NotFoundError(NOT_ON_PACKAGE);
  }
  return advisory as IndirectAdvisory;
}
