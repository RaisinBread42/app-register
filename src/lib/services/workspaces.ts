import {asc, eq} from 'drizzle-orm';
import {DEFAULT_WORKSPACE_NAME, DEFAULT_WORKSPACE_SLUG, type MemberRole} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import {memberships, workspaces} from '@/lib/db/schema';
import {ValidationError} from './errors';

/** Creates the default workspace if missing and returns its id. Safe to run repeatedly. */
export async function ensureDefaultWorkspace(db: AppDatabase): Promise<string> {
  await db
    .insert(workspaces)
    .values({id: newId(), name: DEFAULT_WORKSPACE_NAME, slug: DEFAULT_WORKSPACE_SLUG})
    .onConflictDoNothing({target: workspaces.slug});
  return (await findDefaultWorkspaceId(db)) as string;
}

async function findDefaultWorkspaceId(db: AppDatabase): Promise<string | undefined> {
  const [row] = await db
    .select({id: workspaces.id})
    .from(workspaces)
    .where(eq(workspaces.slug, DEFAULT_WORKSPACE_SLUG));
  return row?.id;
}

/** [37] The workspace's id and name, as the signed-in shell shows it. */
export async function getWorkspace(db: AppDatabase, workspaceId: string): Promise<{id: string; name: string}> {
  const [row] = await db.select({id: workspaces.id, name: workspaces.name}).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row;
}

/** Why a new application or person is refused while demo data is loaded. */
export const DEMO_DATA_ONLY = 'This workspace holds demo data: remove it first (on the Overview), so your own applications never mix with it.';

/**
 * [38] Refuses new applications and people while the workspace holds demo data (D14), so real data never mixes
 * with it. Call it inside the transaction that writes: it shares the workspace row's lock, so loading demo data
 * at the same moment waits for that write, or the write waits for it.
 */
export async function assertNoDemoData(tx: AppDatabase, workspaceId: string, reason = DEMO_DATA_ONLY): Promise<void> {
  const [row] = await tx.select({demoLoadedAt: workspaces.demoLoadedAt}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('share');
  if (row?.demoLoadedAt) {
    throw new ValidationError(reason);
  }
}

/** Why the CSV export is refused while demo data is loaded: a file of it would pass for the real inventory. */
export const DEMO_DATA_NOT_EXPORTED = 'Demo data is fictional, so it is not exported: remove it and add your own applications first.';

/** [38] Whether the workspace holds demo data now (no lock: for reads and runs that only skip work). */
export async function hasDemoData(db: AppDatabase, workspaceId: string): Promise<boolean> {
  const [row] = await db.select({demoLoadedAt: workspaces.demoLoadedAt}).from(workspaces).where(eq(workspaces.id, workspaceId));
  return Boolean(row?.demoLoadedAt);
}

/** [81] A workspace as its member sees it in the switcher. */
export type MyWorkspace = {id: string; name: string; role: MemberRole};

/*
 * [81] Stubs on this branch, with [81]'s names and signatures ([82] calls them after a Cognito sign-in); [81] brings
 * the real ones (invitations, the last-used workspace).
 */

/** [81] Turns the pending invitations for this email into memberships the first time the person signs in; the workspaces joined. */
export async function acceptPendingInvitations(db: AppDatabase, userId: string, email: string, now = new Date()): Promise<string[]> {
  void db;
  void userId;
  void email;
  void now;
  return [];
}

/** [81] The workspace a session starts in: the one used last, else the first the person joined; null with none. */
export async function startingWorkspace(db: AppDatabase, userId: string): Promise<MyWorkspace | null> {
  const [row] = await db
    .select({id: workspaces.id, name: workspaces.name, role: memberships.role})
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  return row ?? null;
}
