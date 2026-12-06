import {and, count, eq, isNull, or, sql} from 'drizzle-orm';
import {ONBOARDING_STEP, ONBOARDING_STEPS, type OnboardingStep} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {appDependencies, appHosting, apps, legalEntities, notices, people, workspaces} from '@/lib/db/schema';
import {todayIso} from '@/lib/notice-alerts';
import {seedDemoData} from '@/lib/seed/demo-seed';
import {ValidationError} from './errors';

/**
 * [38] First run (spec Journey E): a three-step checklist, and demo data that is never mixed with real data
 * (decision D14). Demo data can be loaded only into a workspace with no applications and no people. While it is
 * there, no new application or person can be added and nothing is exported or emailed (see assertNoDemoData and
 * hasDemoData), and every page says so. What people add to the demo records or change in them is part of the demo:
 * removing it deletes every application, person and notice in one transaction. [107] The demo includes CIMA legal
 * entities, each marked as demo. Loading it also needs a workspace with no legal entity, and no new entity can be added
 * while it is there. Removing it deletes the demo's entities, with everything recorded on them, and never an entity
 * someone added: one added beside the demo before [107] refused that stays. The audit trail is append-only, so
 * events about removed applications and notices stay stored, hidden wherever events are listed; workspace events
 * (settings changed, a dry run) are what real people did, and stay.
 */

export type Onboarding = {
  /** Each checklist step and whether the workspace has done it, in order. */
  steps: {step: OnboardingStep; isDone: boolean}[];
  isDismissed: boolean;
  /** When demo data was loaded, or null when the workspace holds none. */
  demoLoadedAt: Date | null;
};

export type DemoRemoval = {apps: number; people: number; notices: number; legalEntities: number};

const NOT_EMPTY = 'Demo data can only be loaded into a workspace with no applications and no people (and no legal entities).';

async function countOf(db: AppDatabase, query: Promise<{n: number}[]>): Promise<number> {
  return (await query)[0]?.n ?? 0;
}

/** The checklist's steps, done or not, whether it was dismissed, and whether the workspace holds demo data. */
export async function getOnboarding(db: AppDatabase, workspaceId: string): Promise<Onboarding> {
  const [workspace] = await db
    .select({demoLoadedAt: workspaces.demoLoadedAt, checklistDismissedAt: workspaces.checklistDismissedAt, alertsSendingEnabled: workspaces.alertsSendingEnabled})
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const isActive = and(eq(apps.workspaceId, workspaceId), isNull(apps.archivedAt));
  const activeApps = await countOf(db, db.select({n: count()}).from(apps).where(isActive));
  // A source watches an application once it has dependencies or hosting to check.
  const watched = await countOf(
    db,
    db
      .select({n: count()})
      .from(apps)
      .where(
        and(
          isActive,
          or(
            sql`exists (select 1 from ${appDependencies} where ${appDependencies.appId} = ${apps.id})`,
            sql`exists (select 1 from ${appHosting} where ${appHosting.appId} = ${apps.id})`,
          ),
        ),
      ),
  );
  const isDone: Record<OnboardingStep, boolean> = {
    [ONBOARDING_STEP.addApps]: activeApps > 0,
    [ONBOARDING_STEP.connectSources]: watched > 0,
    [ONBOARDING_STEP.configureNotices]: workspace?.alertsSendingEnabled ?? false,
  };
  return {
    steps: ONBOARDING_STEPS.map((step) => ({step, isDone: isDone[step]})),
    isDismissed: workspace?.checklistDismissedAt !== null && workspace?.checklistDismissedAt !== undefined,
    demoLoadedAt: workspace?.demoLoadedAt ?? null,
  };
}

/** Hides the checklist for the workspace. Safe to repeat: the first dismissal's time is kept. */
export async function dismissChecklist(db: AppDatabase, workspaceId: string): Promise<Onboarding> {
  await db.update(workspaces).set({checklistDismissedAt: new Date()}).where(and(eq(workspaces.id, workspaceId), isNull(workspaces.checklistDismissedAt)));
  return getOnboarding(db, workspaceId);
}

/** Locks the workspace row for the whole transaction, so no application or person is added while demo data comes or goes. */
async function lockWorkspace(tx: AppDatabase, workspaceId: string): Promise<Date | null> {
  const [row] = await tx.select({demoLoadedAt: workspaces.demoLoadedAt}).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
  return row?.demoLoadedAt ?? null;
}

/**
 * Loads the fictional demo data. Refused unless the workspace has no applications (archived ones included), no
 * people and no legal entities. Safe to repeat: when demo data is already loaded it changes nothing.
 */
export async function loadDemoData(db: AppDatabase, workspaceId: string, today = todayIso()): Promise<Onboarding> {
  await db.transaction(async (tx) => {
    if (await lockWorkspace(tx, workspaceId)) {
      return;
    }
    const appCount = await countOf(tx, tx.select({n: count()}).from(apps).where(eq(apps.workspaceId, workspaceId)));
    const peopleCount = await countOf(tx, tx.select({n: count()}).from(people).where(eq(people.workspaceId, workspaceId)));
    const entityCount = await countOf(tx, tx.select({n: count()}).from(legalEntities).where(eq(legalEntities.workspaceId, workspaceId)));
    if (appCount > 0 || peopleCount > 0 || entityCount > 0) {
      throw new ValidationError(NOT_EMPTY);
    }
    await seedDemoData(tx, workspaceId, today);
    await tx.update(workspaces).set({demoLoadedAt: new Date()}).where(eq(workspaces.id, workspaceId));
  });
  return getOnboarding(db, workspaceId);
}

/**
 * Removes the demo data in one transaction: the demo's legal entities (marked as demo), and every notice, application
 * (each with everything recorded on it) and person in the workspace, which while demo data is loaded are all demo. Does
 * nothing when the workspace holds no demo data, so it can never remove real data. A legal entity someone added stays,
 * with its records. Settings, users and API keys stay.
 */
export async function removeDemoData(db: AppDatabase, workspaceId: string): Promise<{onboarding: Onboarding; removed: DemoRemoval}> {
  const removed = await db.transaction(async (tx): Promise<DemoRemoval> => {
    if (!(await lockWorkspace(tx, workspaceId))) {
      return {apps: 0, people: 0, notices: 0, legalEntities: 0};
    }
    // The demo's entities first: their records name demo apps and people.
    const deletedEntities = await tx
      .delete(legalEntities)
      .where(and(eq(legalEntities.workspaceId, workspaceId), eq(legalEntities.isDemo, true)))
      .returning({id: legalEntities.id});
    const deletedNotices = await tx.delete(notices).where(eq(notices.workspaceId, workspaceId)).returning({id: notices.id});
    const deletedApps = await tx.delete(apps).where(eq(apps.workspaceId, workspaceId)).returning({id: apps.id});
    const deletedPeople = await tx.delete(people).where(eq(people.workspaceId, workspaceId)).returning({id: people.id});
    await tx.update(workspaces).set({demoLoadedAt: null}).where(eq(workspaces.id, workspaceId));
    return {apps: deletedApps.length, people: deletedPeople.length, notices: deletedNotices.length, legalEntities: deletedEntities.length};
  });
  return {onboarding: await getOnboarding(db, workspaceId), removed};
}
