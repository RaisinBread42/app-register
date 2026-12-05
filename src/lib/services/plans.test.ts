import {cp, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {migrate} from 'drizzle-orm/pglite/migrator';
import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, FREE_PLAN_LIMIT, IMPORT_ROW_ACTION, ON_DUPLICATE, PLAN, PLAN_LIMIT_ERROR, SOURCE_PROVIDER} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {auditEvents, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {upgradeContactEmail} from '@/lib/upgrade-contact';
import {OPERATOR_ACTOR, SYSTEM_ACTOR, operatorActor} from './actor';
import {commitAppImport, planAppImport} from './app-csv';
import {archiveApp, createApp, getApp, listActiveApps, unarchiveApp, updateApp} from './apps';
import {addDependency} from './dependencies';
import {PlanLimitError} from './errors';
import {createPerson} from './people';
import {getPlanUsage, setWorkspacePlan} from './plans';
import {addCredential} from './source-sync';
import {createWorkspace} from './workspaces';

/** [83] The free plan and its limits, in the services (so the API, the UI and agents obey them). Fictional data only. */

const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const IMPORT_HEADER = 'name,kind,supplier,owner_name,owner_email';

describe('[83] plans and limits', () => {
  let t: TestDb;
  let ownerId: string;

  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    t = await createTestDb();
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);
    ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const addApp = (name: string, db: AppDatabase = t.db, workspaceId = t.workspaceId, owner = ownerId) =>
    createApp(db, workspaceId, {name, kind: APP_KIND.saas, ownerId: owner});
  const addApps = async (count: number, prefix = 'Fictional App') => {
    const ids: string[] = [];
    for (let n = 1; n <= count; n += 1) {
      ids.push((await addApp(`${prefix} ${n}`)).id);
    }
    return ids;
  };
  const refusal = async (write: Promise<unknown>) => {
    const error = await write.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(PlanLimitError);
    return error as PlanLimitError;
  };

  it('AC1: a new workspace starts free, and a workspace from before plans is never limited, its row left as it was', async () => {
    const userId = newId();
    await t.db.insert(schema.users).values({id: userId, name: 'Morgan Admin', email: 'morgan@example.test', passwordHash: 'scrypt$not-used'});
    const created = await createWorkspace(t.db, userId, 'Fabrikam Client');
    expect((await getPlanUsage(t.db, created.id)).plan).toBe(PLAN.free);

    // The migration on a database that already holds a workspace with more than 10 apps: no plan is written to it.
    const folder = await mkdtemp(join(tmpdir(), 'plans-migration-'));
    try {
      await cp(MIGRATIONS_FOLDER, folder, {recursive: true});
      const journalPath = join(folder, 'meta', '_journal.json');
      const journal = JSON.parse(await readFile(journalPath, 'utf8')) as {entries: {tag: string}[]};
      // Cut the journal before this migration: the migrator skips any migration older than the newest one applied.
      const plansAt = journal.entries.findIndex((entry) => entry.tag.endsWith('free_plan_limits'));
      expect(plansAt).toBeGreaterThan(0);
      const before = {...journal, entries: journal.entries.slice(0, plansAt)};
      await writeFile(journalPath, JSON.stringify(before));
      const client = new PGlite();
      const db = drizzle(client, {schema});
      await migrate(db, {migrationsFolder: folder});
      const legacyId = newId();
      await client.query(`insert into workspaces (id, name, slug) values ('${legacyId}', 'Legacy Workspace', 'legacy-workspace')`);
      await writeFile(journalPath, JSON.stringify(journal));
      await migrate(db, {migrationsFolder: folder});

      const [row] = await db.select({plan: workspaces.plan}).from(workspaces).where(eq(workspaces.id, legacyId));
      expect(row.plan).toBeNull();
      expect(await getPlanUsage(db, legacyId)).toEqual({plan: PLAN.paid, apps: {used: 0, limit: null}, sources: {used: 0, limit: null}});
      const owner = (await createPerson(db, legacyId, {name: 'Blake Legacy', email: 'blake@example.test'})).id;
      for (let n = 1; n <= FREE_PLAN_LIMIT.apps + 1; n += 1) {
        await addApp(`Legacy App ${n}`, db, legacyId, owner);
      }
      expect((await getPlanUsage(db, legacyId)).apps.used).toBe(FREE_PLAN_LIMIT.apps + 1);
      await client.close();
    } finally {
      await rm(folder, {recursive: true, force: true});
    }
    // Two migration runs: slower than the others under a busy machine.
  }, 60_000);

  it('AC2: the free plan holds 10 active applications and 1 connected source; monitoring at the limit is not limited', async () => {
    const [first] = await addApps(FREE_PLAN_LIMIT.apps);
    await addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.github, label: 'Code host', token: TOKEN}, SYSTEM_ACTOR);
    expect(await getPlanUsage(t.db, t.workspaceId)).toEqual({plan: PLAN.free, apps: {used: 10, limit: 10}, sources: {used: 1, limit: 1}});

    const source = await refusal(addCredential(t.db, t.workspaceId, {provider: SOURCE_PROVIDER.azureDevOps, label: 'Second host', token: TOKEN}, SYSTEM_ACTOR));
    expect(source.code).toBe(PLAN_LIMIT_ERROR.sources);
    // Watching what is there goes on: a dependency added at the limit is checked as before.
    await expect(addDependency(t.db, t.workspaceId, first, {name: 'left-pad', currentVersion: '1.3.0'})).resolves.toMatchObject({name: 'left-pad'});
  });

  it('AC3: at the limit, adding is refused in words with the apps code, and an import says how many would fit', async () => {
    await addApps(FREE_PLAN_LIMIT.apps - 2);
    const file = [IMPORT_HEADER, 'Alpha Fictional,saas,Contoso,,avery@example.test', 'Beta Fictional,saas,Contoso,,avery@example.test', 'Gamma Fictional,saas,Contoso,,avery@example.test'].join('\n');
    const plan = await planAppImport(t.db, t.workspaceId, file, ON_DUPLICATE.skip);
    expect(plan.counts[IMPORT_ROW_ACTION.create]).toBe(3);
    expect(plan.appsRoom).toBe(2);

    const error = await refusal(t.db.transaction((tx) => commitAppImport(tx, t.workspaceId, file, ON_DUPLICATE.skip, plan.planHash, SYSTEM_ACTOR)));
    expect(error.code).toBe(PLAN_LIMIT_ERROR.apps);
    expect(error.message).toBe('This adds 3 applications, and the free plan has room for 2 more (8 of 10 used). Add at most 2, or see the paid plan.');
    // All or nothing: no row of the import was written.
    expect(await listActiveApps(t.db, t.workspaceId)).toHaveLength(8);

    await addApps(2, 'Later App');
    const single = await refusal(addApp('One Too Many'));
    expect(single.code).toBe(PLAN_LIMIT_ERROR.apps);
    expect(single.message).toMatch(/^The free plan holds 10 active applications, and this workspace has 10\./);
  });

  it('AC4: the upgrade contact comes from UPGRADE_CONTACT_EMAIL, and is left out when unset or not an email', () => {
    expect(upgradeContactEmail({UPGRADE_CONTACT_EMAIL: 'sales@example.test'})).toBe('sales@example.test');
    expect(upgradeContactEmail({})).toBeNull();
    expect(upgradeContactEmail({UPGRADE_CONTACT_EMAIL: 'not an address'})).toBeNull();
  });

  it('AC5: an operator switches the plan with an audit event, and the paid plan has no limit', async () => {
    await addApps(FREE_PLAN_LIMIT.apps);
    expect(await setWorkspacePlan(t.db, t.workspaceId, PLAN.paid, operatorActor('Sales ticket 1234'))).toBe(PLAN.paid);
    await addApp('Eleventh Fictional');
    // Setting the same plan again records nothing more; an unknown plan is refused.
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.paid, OPERATOR_ACTOR);
    await expect(setWorkspacePlan(t.db, t.workspaceId, 'gold', OPERATOR_ACTOR)).rejects.toThrow('plan must be one of: free, paid');
    // The script's --by label is required.
    expect(() => operatorActor('  ')).toThrow('By is required');

    const events = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.workspacePlanChanged));
    // The first event is the switch to free in beforeEach, from a workspace with no plan stored.
    expect(events.map((event) => [event.actor, event.fromValue, event.toValue])).toEqual([
      ['Operator', null, PLAN.free],
      ['Operator (Sales ticket 1234)', PLAN.free, PLAN.paid],
    ]);
  });

  it('edge: exactly 10 active applications fit; the 11th is refused', async () => {
    await addApps(FREE_PLAN_LIMIT.apps);
    expect(await listActiveApps(t.db, t.workspaceId)).toHaveLength(10);
    await refusal(addApp('Eleventh Fictional'));
  });

  it('edge: an archived application does not count, and bringing one back past the limit is refused', async () => {
    const ids = await addApps(FREE_PLAN_LIMIT.apps);
    await archiveApp(t.db, t.workspaceId, ids[0], SYSTEM_ACTOR);
    const replacement = await addApp('Replacement Fictional');
    expect(replacement.id).toBeDefined();
    const error = await refusal(unarchiveApp(t.db, t.workspaceId, ids[0], SYSTEM_ACTOR));
    expect(error.code).toBe(PLAN_LIMIT_ERROR.apps);
    expect((await getApp(t.db, t.workspaceId, ids[0])).archivedAt).not.toBeNull();
  });

  it('edge: a paid workspace moved back to free with more than 10 apps keeps reading and editing them all', async () => {
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.paid, OPERATOR_ACTOR);
    const ids = await addApps(FREE_PLAN_LIMIT.apps + 2);
    await setWorkspacePlan(t.db, t.workspaceId, PLAN.free, OPERATOR_ACTOR);

    expect(await listActiveApps(t.db, t.workspaceId)).toHaveLength(12);
    await expect(updateApp(t.db, t.workspaceId, ids[11], {category: 'Finance'})).resolves.toMatchObject({category: 'Finance'});
    await refusal(addApp('Thirteenth Fictional'));
    expect((await getPlanUsage(t.db, t.workspaceId)).apps).toEqual({used: 12, limit: 10});
  });
});
