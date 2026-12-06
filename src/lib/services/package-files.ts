import {and, asc, eq} from 'drizzle-orm';
import {PACKAGE_FILE_SKIP, type Lockfile, type ManifestFile} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appPackageFileSkips, appPackageFiles} from '@/lib/db/schema';

/**
 * [132] Which package file an app's dependencies were last read from (an import or a repository read) and when, with
 * what the read left aside: other lockfiles the repository has, and the projects of a pnpm workspace that were not read.
 */

export type PackageFileView = {file: ManifestFile; readAt: Date; otherLockfiles: string[]; unreadImporters: string[]; binaryLockfiles: string[]};

/** [134] `binaryLockfiles`: lockfiles found that cannot be read (bun.lockb), for the tab's advice. */
export type PackageFileRecord = {file: ManifestFile; otherLockfiles: readonly Lockfile[]; unreadImporters: readonly string[]; binaryLockfiles?: readonly string[]};

/** Records one read, replacing the last: the app's row is held by the caller (`lockActiveApp`). */
export async function recordPackageFile(tx: AppDatabase, workspaceId: string, appId: string, read: PackageFileRecord, readAt: Date): Promise<void> {
  await tx
    .insert(appPackageFiles)
    .values({workspaceId, appId, fileName: read.file, readAt})
    .onConflictDoUpdate({target: appPackageFiles.appId, set: {fileName: read.file, readAt}});
  await tx.delete(appPackageFileSkips).where(and(eq(appPackageFileSkips.workspaceId, workspaceId), eq(appPackageFileSkips.appId, appId)));
  const skips = [
    ...read.otherLockfiles.map((name, position) => ({workspaceId, appId, kind: PACKAGE_FILE_SKIP.otherLockfile, name, position})),
    ...read.unreadImporters.map((name, position) => ({workspaceId, appId, kind: PACKAGE_FILE_SKIP.unreadImporter, name, position})),
    ...(read.binaryLockfiles ?? []).map((name, position) => ({workspaceId, appId, kind: PACKAGE_FILE_SKIP.binaryLockfile, name, position})),
  ];
  if (skips.length > 0) {
    await tx.insert(appPackageFileSkips).values(skips);
  }
}

/** The app's last package file read, or null before any. */
export async function getPackageFile(db: AppDatabase, workspaceId: string, appId: string): Promise<PackageFileView | null> {
  const [row] = await db
    .select()
    .from(appPackageFiles)
    .where(and(eq(appPackageFiles.workspaceId, workspaceId), eq(appPackageFiles.appId, appId)));
  if (!row) {
    return null;
  }
  const skips = await db
    .select({kind: appPackageFileSkips.kind, name: appPackageFileSkips.name})
    .from(appPackageFileSkips)
    .where(and(eq(appPackageFileSkips.workspaceId, workspaceId), eq(appPackageFileSkips.appId, appId)))
    .orderBy(asc(appPackageFileSkips.position));
  const named = (kind: string) => skips.filter((skip) => skip.kind === kind).map((skip) => skip.name);
  return {
    file: row.fileName as ManifestFile,
    readAt: row.readAt,
    otherLockfiles: named(PACKAGE_FILE_SKIP.otherLockfile),
    unreadImporters: named(PACKAGE_FILE_SKIP.unreadImporter),
    binaryLockfiles: named(PACKAGE_FILE_SKIP.binaryLockfile),
  };
}
