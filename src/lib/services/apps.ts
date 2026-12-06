import {and, asc, between, eq, gte, inArray, isNotNull, sql} from 'drizzle-orm';
import {alias} from 'drizzle-orm/pg-core';
import {
  APP_CRITICALITIES,
  APP_ENVIRONMENTS,
  APP_KINDS,
  APP_SORT,
  APP_SORTS,
  AUDIT_ACTION,
  NOTICE_WINDOW_MAX_DAYS,
  PERSON_STATUS,
  REPOSITORY_URL_MAX_LENGTH,
  SCORING_VERSION,
  WEBSITE_URL_MAX_LENGTH,
  SCORE_CAUSE,
  type AppCriticality,
  type AppEnvironment,
  type AppKind,
  type HealthStatus,
  type IconFailure,
  type ScoringVersion,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appDependencies, appEnvironments, appHosting, appIcons, appNoticeMatches, apps, people} from '@/lib/db/schema';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import {activeAppsIn} from './app-scope';
import {listDependencies, type DependencyView} from './dependencies';
import {getPackageFile, type PackageFileView} from './package-files';
import {countedIndirectPackages, indirectReadingsByApp, indirectSummary, type IndirectSummary} from './indirect-packages';
import {loadDependencies, type DependencyRecord} from './dependency-advisories';
import {enteredNoticesByApp} from './entered-notices';
import {isUniqueViolation, NotFoundError, ValidationError} from './errors';
import {contractAfterAppEdit, contractHistory, contractSummaries, currentContractFields, deadlineFacts, insertVersion, type ContractSummary, type ContractVersionView, type DecisionView} from './contracts';
import {cancellationDeadline} from '@/lib/contract-dates';
import {appHealth, type AppHealth, type Coverage, type HealthFacts} from './health';
import {listHosting, type HostingView} from './hosting';
import {loadHosting, type HostingRecord} from './hosting-incidents';
import {
  listAlertsForApp,
  removeScheduledAlerts,
  scheduleAlerts,
  type NoticeAlertView,
} from './notice-alerts';
import {SYSTEM_ACTOR, type Actor} from './actor';
import {recordAppEvent} from './notice-actions';
import {syncAppNoticesSafely} from './notices';
import {recordDriftBeforeEdit} from './score-history';
import {assertActivePeople} from './people';
import {getScoringVersion} from './scoring-settings';
import {assertRoomForApps} from './plans';
import {assertNoDemoData} from './workspaces';
import {optionalDate, optionalHttpsUrl, optionalText, optionalWebUrl} from './validation';
import {NO_ICON, type IconFacts} from './app-icons';

/** Largest value the `cost_cents integer` column holds. */
const MAX_COST_CENTS = 2_147_483_647;

export type CreateAppInput = {
  name: string;
  kind: string;
  ownerId: string;
  /** Optional (decision D6); null clears it. */
  backupOwnerId?: string | null;
  criticality?: string | null;
  repositoryUrl?: string | null;
  /** [80] The application's own website (http or https); its icon is fetched from there. */
  websiteUrl?: string | null;
  /** The environments it runs in. On an edit, leave it out to keep them. */
  environments?: string[];
  category?: string | null;
  vendor?: string | null;
  description?: string | null;
  renewalDate?: string | null;
  noticeDeadline?: string | null;
  billingCycle?: string | null;
  costCents?: number | null;
  runtimeLocation?: string | null;
  dataAndKeys?: string | null;
  whatBreaksIfStopped?: string | null;
};

export type UpdateAppInput = Partial<CreateAppInput>;

export type ValidAppInput = ReturnType<typeof validateCreateAppInput>;

export type AppListQuery = {
  kind?: string | null;
  sort?: string | null;
  noticeDeadlineWithinDays?: string | null;
};

/** JSON shape of an app in the API. */
export type AppView = Omit<ValidAppInput, 'ownerId' | 'backupOwnerId'> & IconFacts & {
  id: string;
  owner: {id: string; name: string};
  backupOwner: {id: string; name: string} | null;
  environments: AppEnvironment[];
  health: AppHealth;
  /** [34] The contract now: renewal, notice period, time zone, cancellation deadline and its decision; null until one is recorded. */
  contract: ContractSummary | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AppDetailView = AppView & {
  alerts: NoticeAlertView[];
  dependencies: DependencyView[];
  /** [130] The indirect runtime packages a lockfile gave: when, how many, how many at risk, and every one with an advisory. */
  indirectPackages: IndirectSummary;
  /** [132] The package file the dependencies were last read from, when, and what that read left aside; null before any. */
  packageFile: PackageFileView | null;
  hosting: HostingView[];
  /** [34] Every contract version and every decision, newest first. */
  contractHistory: ContractVersionView[];
  contractDecisions: DecisionView[];
};

const owner = alias(people, 'owner');
const backupOwner = alias(people, 'backup_owner');

export async function createApp(
  db: AppDatabase,
  workspaceId: string,
  input: CreateAppInput,
  today = todayIso(),
  actor: Actor = SYSTEM_ACTOR,
): Promise<AppDetailView> {
  // [34] Dates typed with the app start its contract; the deadline the app holds is the contract's.
  const contract = contractAfterAppEdit(null, {renewalDate: null, noticeDeadline: null}, {renewalDate: input.renewalDate ?? null, noticeDeadline: input.noticeDeadline ?? null});
  const values = validateCreateAppInput(input);
  const environments = validateEnvironments(input.environments ?? []);
  const id = newId();

  await withNameCheck(() =>
    db.transaction(async (tx) => {
      // [83] First: it holds the workspace row, so two adds cannot both take the free plan's last place.
      await assertRoomForApps(tx, workspaceId);
      await assertNoDemoData(tx, workspaceId);
      await assertActivePeople(tx, workspaceId, assignedPeople(values));
      await tx.insert(apps).values({id, workspaceId, ...values});
      await replaceEnvironments(tx, workspaceId, id, environments);
      if (contract) {
        await insertVersion(tx, workspaceId, id, contract, null, actor);
      }
      if (values.noticeDeadline) {
        await scheduleAlerts(tx, workspaceId, id, values.noticeDeadline, today);
      }
    }),
  );
  return getApp(db, workspaceId, id);
}

export async function listActiveApps(
  db: AppDatabase,
  workspaceId: string,
  query: AppListQuery = {},
  today = todayIso(),
): Promise<AppView[]> {
  const filters = [activeAppsIn(workspaceId)];

  if (query.kind) {
    if (!isAppKind(query.kind)) {
      throw new ValidationError(`Unknown app kind: ${query.kind}`);
    }
    filters.push(eq(apps.kind, query.kind));
  }

  if (query.noticeDeadlineWithinDays) {
    const days = Number(query.noticeDeadlineWithinDays);
    if (!Number.isInteger(days) || days < 0 || days > NOTICE_WINDOW_MAX_DAYS) {
      throw new ValidationError(
        `noticeDeadlineWithinDays must be a whole number of days from 0 to ${NOTICE_WINDOW_MAX_DAYS}`,
      );
    }
    filters.push(between(apps.noticeDeadline, today, addDaysIso(today, days)));
  }

  const sort = query.sort ?? APP_SORT.name;
  if (!(APP_SORTS as readonly string[]).includes(sort)) {
    throw new ValidationError(`Unknown sort: ${sort}`);
  }
  const order =
    sort === APP_SORT.noticeDeadline
      ? [sql`${apps.noticeDeadline} asc nulls last`, asc(apps.name)]
      : [asc(apps.name)];

  const rows = await selectAppViews(db)
    .where(and(...filters))
    .orderBy(...order);
  return withFacts(db, workspaceId, rows, today);
}

/** Archived apps, by name, for the catalog's Archived list (each can be unarchived). */
export async function listArchivedApps(db: AppDatabase, workspaceId: string, today = todayIso()): Promise<AppView[]> {
  const rows = await selectAppViews(db)
    .where(and(eq(apps.workspaceId, workspaceId), isNotNull(apps.archivedAt)))
    .orderBy(asc(apps.name));
  return withFacts(db, workspaceId, rows, today);
}

type AppViewRow = Awaited<ReturnType<ReturnType<typeof selectAppViews>['where']>>[number];

/** App rows with their dependencies, hosting and environments loaded in one query each, scored as the workspace scores. */
async function withFacts(db: AppDatabase, workspaceId: string, rows: AppViewRow[], today: string): Promise<AppView[]> {
  const contracts = await contractSummaries(db, workspaceId, rows.map((row) => row.app.id));
  const facts = await factsByApp(db, workspaceId, rows, today, contracts);
  const version = await getScoringVersion(db, workspaceId);
  return rows.map((row) => toAppView(row, facts.get(row.app.id)!, version, contracts.get(row.app.id) ?? null));
}

/** What scoring reads about each app: its dependencies, hosting, criticality, environments, entered notices and contract deadline. */
async function factsByApp(
  db: AppDatabase,
  workspaceId: string,
  rows: AppViewRow[],
  today: string,
  contracts: Map<string, ContractSummary>,
  now = new Date(),
): Promise<Map<string, HealthFacts>> {
  const appIds = rows.map((row) => row.app.id);
  const dependencies = await dependenciesByApp(db, workspaceId, appIds);
  const indirect = await countedIndirectPackages(db, workspaceId, appIds);
  const indirectReadings = await indirectReadingsByApp(db, workspaceId, appIds);
  const hosting = await hostingByApp(db, workspaceId, appIds);
  const environments = await environmentsByApp(db, workspaceId, appIds);
  const entered = await enteredNoticesByApp(db, workspaceId, appIds);
  return new Map(
    rows.map((row) => [
      row.app.id,
      {
        dependencies: dependencies.get(row.app.id) ?? [],
        indirect: indirect.get(row.app.id) ?? [],
        indirectReadings: indirectReadings.get(row.app.id),
        hosting: hosting.get(row.app.id) ?? [],
        today,
        app: {criticality: row.app.criticality as AppCriticality | null, environments: environments.get(row.app.id) ?? []},
        entered: entered.get(row.app.id) ?? [],
        deadline: deadlineFacts(contracts.get(row.app.id) ?? null, now),
      },
    ]),
  );
}

/** One app's health under each scoring version, for the dry run. */
export type ScoringComparison = {
  appId: string;
  name: string;
  v1: {score: number | null; status: HealthStatus};
  v2: {score: number | null; status: HealthStatus; coverage: Coverage};
};

/**
 * [32] The dry run: every active app scored by v1 and by v2 from the same facts, so the
 * switch can be judged (and approved) before it is made. Changes nothing.
 */
export async function compareScoringVersions(db: AppDatabase, workspaceId: string, today = todayIso()): Promise<ScoringComparison[]> {
  const rows = await selectAppViews(db).where(activeAppsIn(workspaceId)).orderBy(asc(apps.name));
  const facts = await factsByApp(db, workspaceId, rows, today, await contractSummaries(db, workspaceId, rows.map((row) => row.app.id)));
  return rows.map((row) => {
    const v1 = appHealth(facts.get(row.app.id)!, SCORING_VERSION.v1);
    const v2 = appHealth(facts.get(row.app.id)!, SCORING_VERSION.v2);
    return {appId: row.app.id, name: row.app.name, v1: {score: v1.score, status: v1.status}, v2: {score: v2.score, status: v2.status, coverage: v2.coverage}};
  });
}

/** The environments of several apps in one query, in the order APP_ENVIRONMENTS lists them. */
async function environmentsByApp(
  db: AppDatabase,
  workspaceId: string,
  appIds: string[],
): Promise<Map<string, AppEnvironment[]>> {
  const rows = appIds.length
    ? await db
        .select({appId: appEnvironments.appId, environment: appEnvironments.environment})
        .from(appEnvironments)
        .where(and(eq(appEnvironments.workspaceId, workspaceId), inArray(appEnvironments.appId, appIds)))
    : [];
  const byApp = new Map<string, AppEnvironment[]>();
  for (const row of rows) {
    byApp.set(row.appId, [...(byApp.get(row.appId) ?? []), row.environment as AppEnvironment]);
  }
  for (const [appId, list] of byApp) {
    byApp.set(appId, APP_ENVIRONMENTS.filter((environment) => list.includes(environment)));
  }
  return byApp;
}

/** Makes an app's environments exactly `environments`. Call it inside the app's write transaction. */
async function replaceEnvironments(
  tx: AppDatabase,
  workspaceId: string,
  appId: string,
  environments: AppEnvironment[],
): Promise<void> {
  await tx.delete(appEnvironments).where(and(eq(appEnvironments.workspaceId, workspaceId), eq(appEnvironments.appId, appId)));
  if (environments.length > 0) {
    await tx.insert(appEnvironments).values(environments.map((environment) => ({workspaceId, appId, environment})));
  }
}

/** The dependencies of several apps in one query, for their health scores. */
async function dependenciesByApp(
  db: AppDatabase,
  workspaceId: string,
  appIds: string[],
): Promise<Map<string, DependencyRecord[]>> {
  const rows = appIds.length
    ? await loadDependencies(db, and(eq(appDependencies.workspaceId, workspaceId), inArray(appDependencies.appId, appIds)))
    : [];
  const byApp = new Map<string, DependencyRecord[]>();
  for (const row of rows) {
    byApp.set(row.appId, [...(byApp.get(row.appId) ?? []), row]);
  }
  return byApp;
}

/** The hosting rows of several apps in one query, for their health scores. */
async function hostingByApp(
  db: AppDatabase,
  workspaceId: string,
  appIds: string[],
): Promise<Map<string, HostingRecord[]>> {
  const rows = appIds.length
    ? await loadHosting(db, and(eq(appHosting.workspaceId, workspaceId), inArray(appHosting.appId, appIds)))
    : [];
  const byApp = new Map<string, HostingRecord[]>();
  for (const row of rows) {
    byApp.set(row.appId, [...(byApp.get(row.appId) ?? []), row]);
  }
  return byApp;
}

/**
 * [33] Just an app's health as the workspace scores it, and whether it is archived: what the
 * score history needs after every check or edit, without the alerts and contract history.
 * Null when the app is not in the workspace.
 */
export async function getAppHealth(db: AppDatabase, workspaceId: string, id: string, today = todayIso()): Promise<{health: AppHealth; isArchived: boolean} | null> {
  const [row] = isUuid(id) ? await selectAppViews(db).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, id))) : [];
  if (!row) {
    return null;
  }
  const [view] = await withFacts(db, workspaceId, [row], today);
  return {health: view.health, isArchived: view.archivedAt !== null};
}

/** One app (archived ones too, as history) with its alerts, dependencies and hosting. 404 outside the workspace. */
export async function getApp(
  db: AppDatabase,
  workspaceId: string,
  id: string,
  today = todayIso(),
): Promise<AppDetailView> {
  const [row] = isUuid(id)
    ? await selectAppViews(db).where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, id)))
    : [];
  if (!row) {
    throw new NotFoundError('App not found');
  }
  const dependencies = await listDependencies(db, workspaceId, id);
  const hosting = await listHosting(db, workspaceId, id);
  const environments = (await environmentsByApp(db, workspaceId, [id])).get(id) ?? [];
  const app = {criticality: row.app.criticality as AppCriticality | null, environments};
  const contract = (await contractSummaries(db, workspaceId, [id])).get(id) ?? null;
  const history = await contractHistory(db, workspaceId, id);
  const entered = (await enteredNoticesByApp(db, workspaceId, [id])).get(id) ?? [];
  const indirect = (await countedIndirectPackages(db, workspaceId, [id])).get(id) ?? [];
  const indirectReadings = (await indirectReadingsByApp(db, workspaceId, [id])).get(id);
  const facts: HealthFacts = {dependencies, indirect, indirectReadings, hosting, today, app, entered, deadline: deadlineFacts(contract, new Date())};
  return {
    ...toAppView(row, facts, await getScoringVersion(db, workspaceId), contract),
    alerts: await listAlertsForApp(db, workspaceId, id),
    dependencies,
    indirectPackages: await indirectSummary(db, workspaceId, id),
    packageFile: await getPackageFile(db, workspaceId, id),
    hosting,
    contractHistory: history.versions,
    contractDecisions: history.decisions,
  };
}

/**
 * Updates an active app. Newly assigned owners must be active people.
 * If the notice deadline changes, its `scheduled` alerts
 * are replaced; `sent` and `acknowledged` alerts stay as history.
 */
export async function updateApp(
  db: AppDatabase,
  workspaceId: string,
  id: string,
  patch: UpdateAppInput,
  today = todayIso(),
  actor: Actor = SYSTEM_ACTOR,
): Promise<AppDetailView> {
  if (!isUuid(id)) {
    throw new NotFoundError('App not found');
  }
  await recordDriftBeforeEdit(db, workspaceId, id);
  await withNameCheck(() =>
    db.transaction(async (tx) => {
      // Lock the row so two edits at once cannot undo each other or orphan alerts.
      const [current] = await tx
        .select()
        .from(apps)
        .where(and(activeAppsIn(workspaceId), eq(apps.id, id)))
        .for('update');
      if (!current) {
        throw new NotFoundError('App not found');
      }
      // A key sent as undefined means "leave it": only null clears a value.
      const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
      const merged = {...current, ...defined};
      // [34] A new renewal date or notice deadline is a new contract version, and the deadline the app holds is
      // worked out from it before the dates are checked (an earlier renewal date moves a worked-out deadline too).
      const contractNow = await currentContractFields(tx, workspaceId, id);
      const contract = contractAfterAppEdit(contractNow, current, merged);
      const values = validateCreateAppInput(contract ? {...merged, noticeDeadline: cancellationDeadline(contract)} : merged);
      // Only newly assigned people must be active; an edit to an app whose owner has
      // left still works (reassignment belongs to the leaver flow).
      const newlyAssigned = assignedPeople(values).filter(
        (personId) => personId !== current.ownerId && personId !== current.backupOwnerId,
      );
      if (newlyAssigned.length > 0) {
        await assertActivePeople(tx, workspaceId, newlyAssigned);
      }
      await tx.update(apps).set(values).where(eq(apps.id, id));
      await recordOwnerChanges(tx, workspaceId, id, current, values, actor);
      if (contract) {
        await insertVersion(tx, workspaceId, id, contract, contractNow, actor);
      }
      if (patch.environments !== undefined) {
        await replaceEnvironments(tx, workspaceId, id, validateEnvironments(patch.environments));
      }
      if (values.noticeDeadline !== current.noticeDeadline) {
        await removeScheduledAlerts(tx, workspaceId, id);
        if (values.noticeDeadline) {
          await scheduleAlerts(tx, workspaceId, id, values.noticeDeadline, today);
        }
      }
    }),
  );
  return getApp(db, workspaceId, id);
}

/** [50] Each change of owner or backup owner is an audit event holding the person ids (names are read when shown). */
async function recordOwnerChanges(
  tx: AppDatabase,
  workspaceId: string,
  appId: string,
  before: {ownerId: string; backupOwnerId: string | null},
  after: {ownerId: string; backupOwnerId: string | null},
  actor: Actor,
): Promise<void> {
  const changes = [
    {action: AUDIT_ACTION.appOwnerChanged, fromValue: before.ownerId, toValue: after.ownerId},
    {action: AUDIT_ACTION.appBackupOwnerChanged, fromValue: before.backupOwnerId, toValue: after.backupOwnerId},
  ];
  for (const change of changes.filter(({fromValue, toValue}) => fromValue !== toValue)) {
    await recordAppEvent(tx, workspaceId, appId, {...change, actor, note: null});
  }
}

/** Soft delete: hides the app, frees its name and drops alerts not yet sent. */
export async function archiveApp(
  db: AppDatabase,
  workspaceId: string,
  id: string,
  actor: Actor = SYSTEM_ACTOR,
): Promise<void> {
  await getApp(db, workspaceId, id);
  await db.transaction(async (tx) => {
    const archived = await tx
      .update(apps)
      .set({archivedAt: new Date()})
      .where(and(activeAppsIn(workspaceId), eq(apps.id, id)))
      .returning({id: apps.id});
    await removeScheduledAlerts(tx, workspaceId, id);
    if (archived.length > 0) {
      await recordAppEvent(tx, workspaceId, id, {action: AUDIT_ACTION.appArchived, actor, fromValue: null, toValue: null, note: null});
    }
  });
  // An archived app is no longer affected by anything: its notice matches resolve.
  await syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.appEdit);
}

/**
 * Brings an archived app back: active again (its name must be free), notice alerts
 * scheduled again, notices checked again, and an `app.unarchived` audit event.
 * Unarchiving an active app does nothing. [52] The owner must still be active (same
 * assertActivePeople lock as createApp); otherwise refuse with a clear reason and leave
 * the app archived. An inactive backup is cleared so restore does not need a new screen.
 */
export async function unarchiveApp(
  db: AppDatabase,
  workspaceId: string,
  id: string,
  actor: Actor = SYSTEM_ACTOR,
  today = todayIso(),
): Promise<void> {
  await getApp(db, workspaceId, id);
  await withNameCheck(
    () =>
      db.transaction(async (tx) => {
        const [current] = await tx
          .select({
            archivedAt: apps.archivedAt,
            noticeDeadline: apps.noticeDeadline,
            ownerId: apps.ownerId,
            backupOwnerId: apps.backupOwnerId,
          })
          .from(apps)
          .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, id), isNotNull(apps.archivedAt)))
          .for('update');
        if (!current?.archivedAt) {
          return;
        }
        // [83] Coming back is one more active app: decided from the row locked above, never from a read before.
        await assertRoomForApps(tx, workspaceId);
        // [52] Owner must be active; refuse before restore. Inactive backup is cleared (same lock).
        await assertActivePeople(tx, workspaceId, [current.ownerId]);
        let backupOwnerId = current.backupOwnerId;
        if (backupOwnerId) {
          const [activeBackup] = await tx
            .select({id: people.id})
            .from(people)
            .where(
              and(
                eq(people.workspaceId, workspaceId),
                eq(people.status, PERSON_STATUS.active),
                eq(people.id, backupOwnerId),
              ),
            )
            .for('share');
          if (!activeBackup) {
            backupOwnerId = null;
          }
        }
        await tx
          .update(apps)
          .set({archivedAt: null, backupOwnerId})
          .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, id), isNotNull(apps.archivedAt)));
        await recordOwnerChanges(tx, workspaceId, id, current, {ownerId: current.ownerId, backupOwnerId}, actor);
        // Notices the archive closed come back as they were (a handled one stays handled, with its
        // evidence); the check below then closes any the source no longer reports.
        await tx
          .update(appNoticeMatches)
          .set({resolvedAt: null})
          .where(
            and(
              eq(appNoticeMatches.workspaceId, workspaceId),
              eq(appNoticeMatches.appId, id),
              gte(appNoticeMatches.resolvedAt, new Date(current.archivedAt)),
            ),
          );
        if (current.noticeDeadline) {
          await scheduleAlerts(tx, workspaceId, id, current.noticeDeadline, today);
        }
        await recordAppEvent(tx, workspaceId, id, {
          action: AUDIT_ACTION.appUnarchived,
          actor,
          fromValue: null,
          toValue: null,
          note: null,
        });
      }),
    NAME_TAKEN_ON_UNARCHIVE,
  );
  await syncAppNoticesSafely(db, workspaceId, id, SCORE_CAUSE.appEdit);
}

export function validateCreateAppInput(input: CreateAppInput) {
  const name = optionalText(input.name, 'name');
  if (!name) {
    throw new ValidationError('App name is required');
  }

  if (!isAppKind(input.kind)) {
    throw new ValidationError(`Unknown app kind: ${input.kind}`);
  }
  const kind = input.kind;

  // [50] Ids are stored in lower case, as Postgres writes uuids, so the same person never reads as a change.
  const ownerId = optionalText(input.ownerId, 'owner')?.toLowerCase() ?? null;
  const backupOwnerId = optionalText(input.backupOwnerId, 'backup owner')?.toLowerCase() ?? null;
  if (!ownerId) {
    throw new ValidationError('Owner is required');
  }
  if (!isUuid(ownerId) || (backupOwnerId !== null && !isUuid(backupOwnerId))) {
    throw new ValidationError('Owner and backup owner must be person ids');
  }
  if (ownerId === backupOwnerId) {
    throw new ValidationError('Owner and backup owner must be different people');
  }

  const renewalDate = optionalDate(input.renewalDate, 'renewal date');
  const noticeDeadline = optionalDate(input.noticeDeadline, 'notice deadline');
  if (renewalDate && noticeDeadline && noticeDeadline > renewalDate) {
    throw new ValidationError('Notice deadline must be on or before the renewal date');
  }

  // Optional for every kind since spec v1.0 (Journey B, decision D6): add them now or later.
  const runtimeLocation = optionalText(input.runtimeLocation, 'runtime location');
  const dataAndKeys = optionalText(input.dataAndKeys, 'data and keys');
  const whatBreaksIfStopped = optionalText(input.whatBreaksIfStopped, 'what breaks if stopped');

  return {
    name,
    kind,
    category: optionalText(input.category, 'category'),
    vendor: optionalText(input.vendor, 'vendor'),
    description: optionalText(input.description, 'description'),
    ownerId,
    backupOwnerId,
    renewalDate,
    noticeDeadline,
    billingCycle: optionalText(input.billingCycle, 'billing cycle'),
    costCents: optionalCents(input.costCents),
    runtimeLocation,
    dataAndKeys,
    whatBreaksIfStopped,
    criticality: optionalCriticality(input.criticality),
    repositoryUrl: optionalHttpsUrl(input.repositoryUrl, 'repository URL', REPOSITORY_URL_MAX_LENGTH),
    websiteUrl: optionalWebUrl(input.websiteUrl, 'website', WEBSITE_URL_MAX_LENGTH),
  };
}

/** Allowed environments, each once, in the order APP_ENVIRONMENTS lists them. */
export function validateEnvironments(value: unknown): AppEnvironment[] {
  if (!Array.isArray(value) || value.some((item) => !(APP_ENVIRONMENTS as readonly unknown[]).includes(item))) {
    throw new ValidationError(`environments must be a list of: ${APP_ENVIRONMENTS.join(', ')}`);
  }
  return APP_ENVIRONMENTS.filter((environment) => value.includes(environment));
}

function optionalCriticality(value: unknown): AppCriticality | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (!(APP_CRITICALITIES as readonly unknown[]).includes(value)) {
    throw new ValidationError(`criticality must be one of: ${APP_CRITICALITIES.join(', ')}`);
  }
  return value as AppCriticality;
}

/** The people an app names: its owner, and its backup owner when it has one. */
function assignedPeople(values: {ownerId: string; backupOwnerId: string | null}): string[] {
  return values.backupOwnerId ? [values.ownerId, values.backupOwnerId] : [values.ownerId];
}

function selectAppViews(db: AppDatabase) {
  return db
    .select({
      app: apps,
      owner: {id: owner.id, name: owner.name},
      backupOwner: {id: backupOwner.id, name: backupOwner.name},
      // [80] Whether there is an icon and when it was fetched; never its bytes.
      icon: {fetchedAt: appIcons.fetchedAt, failure: appIcons.failure, hasBytes: sql<boolean>`${appIcons.bytes} is not null`},
    })
    .from(apps)
    .innerJoin(owner, eq(owner.id, apps.ownerId))
    .leftJoin(backupOwner, eq(backupOwner.id, apps.backupOwnerId))
    .leftJoin(appIcons, eq(appIcons.appId, apps.id))
    .$dynamic();
}

function toAppView(
  row: {
    app: typeof apps.$inferSelect;
    owner: {id: string; name: string};
    backupOwner: {id: string; name: string} | null;
    icon: {fetchedAt: Date | null; failure: string | null; hasBytes: boolean} | null;
  },
  facts: HealthFacts,
  version: ScoringVersion,
  contract: ContractSummary | null,
): AppView {
  const {app} = row;
  const environments = facts.app?.environments ?? [];
  return {
    id: app.id,
    name: app.name,
    kind: app.kind as AppKind,
    category: app.category,
    vendor: app.vendor,
    description: app.description,
    owner: row.owner,
    backupOwner: row.backupOwner,
    renewalDate: app.renewalDate,
    noticeDeadline: app.noticeDeadline,
    billingCycle: app.billingCycle,
    costCents: app.costCents,
    runtimeLocation: app.runtimeLocation,
    dataAndKeys: app.dataAndKeys,
    whatBreaksIfStopped: app.whatBreaksIfStopped,
    criticality: app.criticality as AppCriticality | null,
    repositoryUrl: app.repositoryUrl,
    websiteUrl: app.websiteUrl,
    ...iconFacts(row.icon),
    environments,
    health: appHealth(facts, version),
    contract,
    archivedAt: app.archivedAt,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
  };
}

/** [80] No row yet (never fetched) reads as no icon. */
function iconFacts(icon: {fetchedAt: Date | null; failure: string | null; hasBytes: boolean} | null): IconFacts {
  if (!icon?.fetchedAt) {
    return NO_ICON;
  }
  return {hasIcon: Boolean(icon.hasBytes), iconFetchedAt: icon.fetchedAt, iconFailure: icon.failure as IconFailure | null};
}

/** Active app names are unique per workspace (case-insensitive). */
const NAME_TAKEN = 'Application name: an active application already has this name. Choose another name, or rename or archive the other one first.';
const NAME_TAKEN_ON_UNARCHIVE = 'Application name: an active application already has this name. Rename that one first, then unarchive this one.';

async function withNameCheck(write: () => Promise<void>, message = NAME_TAKEN): Promise<void> {
  try {
    await write();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ValidationError(message);
    }
    throw error;
  }
}

function isAppKind(value: unknown): value is AppKind {
  return (APP_KINDS as readonly unknown[]).includes(value);
}

function optionalCents(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_COST_CENTS) {
    throw new ValidationError('Cost must be a whole, non-negative number of cents');
  }
  return value;
}
