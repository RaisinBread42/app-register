import {and, eq} from 'drizzle-orm';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {appRepositoryPackages} from '@/lib/db/schema';
import type {PackageFileRead} from './dependency-import';
import {chunks} from './indirect-packages';
import {packageKey} from './lockfile-tree';
import {isExactVersion} from './package-versions';

/**
 * [150] The exact versions the linked repository's lockfile lists, kept apart from the app's packages: while production
 * deploys say what runs, the app's packages are production's, and these say what the repository already has.
 */

type RepositoryPackage = {name: string; version: string};

/** What a read gives: every exact version a lockfile lists, direct and indirect, each once; none from a package.json. */
export function repositoryPackagesOf(read: Pick<PackageFileRead, 'packages' | 'indirect'>): RepositoryPackage[] {
  if (read.indirect === null) {
    return [];
  }
  const listed = [...read.packages.map(({name, currentVersion}) => ({name, version: currentVersion})), ...read.indirect.map(({name, version}) => ({name, version}))];
  const byKey = new Map(listed.filter(({version}) => isExactVersion(version)).map((item) => [packageKey(item.name, item.version), item]));
  return [...byKey.values()];
}

/** Replaces the app's repository versions with `packages`. Call it inside the transaction that holds the app's row. */
export async function replaceRepositoryPackages(tx: AppDatabase, workspaceId: string, appId: string, packages: RepositoryPackage[]): Promise<void> {
  await clearRepositoryPackages(tx, workspaceId, appId);
  for (const part of chunks(packages)) {
    await tx.insert(appRepositoryPackages).values(part.map(({name, version}) => ({id: newId(), workspaceId, appId, name, version})));
  }
}

/** Forgets the app's repository versions: they were about a repository it no longer reads. */
export async function clearRepositoryPackages(db: AppDatabase, workspaceId: string, appId: string): Promise<void> {
  await db.delete(appRepositoryPackages).where(and(eq(appRepositoryPackages.workspaceId, workspaceId), eq(appRepositoryPackages.appId, appId)));
}
