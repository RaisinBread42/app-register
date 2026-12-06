import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, ONBOARDING_STEP} from '@/lib/constants';
import {apps, notices, people, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {DEMO_APPS, DEMO_PEOPLE} from '@/lib/seed/demo-seed';
import {planAppImport} from './app-csv';
import {createApp} from './apps';
import {addDependency} from './dependencies';
import {governanceHistory} from './governance-history';
import {listAuditEvents} from './notice-actions';
import {dismissChecklist, getOnboarding, loadDemoData, removeDemoData} from './onboarding';
import {createPerson} from './people';
import {DEMO_DATA_ONLY} from './workspaces';

/** [38] First run: the three-step checklist, and demo data that is labelled, never mixed with real data, and removed in one action. Fictional data only. */

const TODAY = '2026-11-29';
const doneSteps = async (t: TestDb) => (await getOnboarding(t.db, t.workspaceId)).steps.filter((step) => step.isDone).map((step) => step.step);

describe('[38] first run and demo data', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
  });

  it('AC2: the checklist marks each step done as the workspace does it (add apps, connect sources, configure notices) and can be dismissed', async () => {
    expect(await getOnboarding(t.db, t.workspaceId)).toEqual({
      steps: [
        {step: ONBOARDING_STEP.addApps, isDone: false},
        {step: ONBOARDING_STEP.connectSources, isDone: false},
        {step: ONBOARDING_STEP.configureNotices, isDone: false},
      ],
      isDismissed: false,
      demoLoadedAt: null,
    });
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const app = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: avery.id});
    expect(await doneSteps(t)).toEqual([ONBOARDING_STEP.addApps]);
    await addDependency(t.db, t.workspaceId, app.id, {name: 'left-pad', currentVersion: '1.3.0'});
    // Deadline alerts are turned on in Settings › Notifications after a dry run ([35]); here the stored setting is set directly.
    await t.db.update(workspaces).set({alertsSendingEnabled: true}).where(eq(workspaces.id, t.workspaceId));
    expect(await doneSteps(t)).toEqual([ONBOARDING_STEP.addApps, ONBOARDING_STEP.connectSources, ONBOARDING_STEP.configureNotices]);
    const first = await dismissChecklist(t.db, t.workspaceId);
    const [{dismissedAt}] = await t.db.select({dismissedAt: workspaces.checklistDismissedAt}).from(workspaces).where(eq(workspaces.id, t.workspaceId));
    await dismissChecklist(t.db, t.workspaceId);
    const [{dismissedAt: again}] = await t.db.select({dismissedAt: workspaces.checklistDismissedAt}).from(workspaces).where(eq(workspaces.id, t.workspaceId));
    expect([first.isDismissed, again]).toEqual([true, dismissedAt]);
  });

  it('AC3: demo data loads only into an empty workspace; while it is there no real application or person can be added', async () => {
    const loaded = await loadDemoData(t.db, t.workspaceId, TODAY);
    expect(loaded.demoLoadedAt).toBeInstanceOf(Date);
    expect(await t.db.select().from(apps)).toHaveLength(DEMO_APPS.length);
    await expect(createPerson(t.db, t.workspaceId, {name: 'Real Person', email: 'real@example.test'})).rejects.toThrow(DEMO_DATA_ONLY);
    const [owner] = await t.db.select().from(people);
    await expect(createApp(t.db, t.workspaceId, {name: 'Real App', kind: APP_KIND.saas, ownerId: owner.id})).rejects.toThrow(DEMO_DATA_ONLY);
    // A repeat changes nothing.
    expect((await loadDemoData(t.db, t.workspaceId, TODAY)).demoLoadedAt).toEqual(loaded.demoLoadedAt);
    expect(await t.db.select().from(apps)).toHaveLength(DEMO_APPS.length);

    const other = await createTestDb();
    await createPerson(other.db, other.workspaceId, {name: 'Real Person', email: 'real@example.test'});
    await expect(loadDemoData(other.db, other.workspaceId, TODAY)).rejects.toThrow(/no applications and no people/);
    expect(await other.db.select().from(apps)).toHaveLength(0);
  }, 60_000);

  it('AC3: removing demo data deletes every demo application, person and notice in one action, and its events leave every list', async () => {
    await loadDemoData(t.db, t.workspaceId, TODAY);
    expect((await listAuditEvents(t.db, t.workspaceId)).length).toBeGreaterThan(0);
    const {onboarding, removed} = await removeDemoData(t.db, t.workspaceId);
    expect(removed).toMatchObject({apps: DEMO_APPS.length, people: DEMO_PEOPLE.length});
    expect(removed.notices).toBeGreaterThan(0);
    expect(onboarding.demoLoadedAt).toBeNull();
    expect([await t.db.select().from(apps), await t.db.select().from(people), await t.db.select().from(notices)]).toEqual([[], [], []]);
    expect(await listAuditEvents(t.db, t.workspaceId)).toEqual([]);
    expect((await governanceHistory(t.db, t.workspaceId, {}, TODAY)).total).toBe(0);
    // The workspace is empty again: real data can be added.
    await createPerson(t.db, t.workspaceId, {name: 'Real Person', email: 'real@example.test'});
  }, 60_000);

  it('removing demo data when the workspace holds none removes nothing, so real data is never touched', async () => {
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: avery.id});
    expect((await removeDemoData(t.db, t.workspaceId)).removed).toEqual({apps: 0, people: 0, notices: 0, legalEntities: 0});
    expect(await t.db.select().from(apps)).toHaveLength(1);
  });

  it('while demo data is loaded, a CSV import is refused at the dry run already, not only at the commit', async () => {
    await loadDemoData(t.db, t.workspaceId, TODAY);
    const file = ['name,kind,owner_name,owner_email', 'Real App,saas,Real Person,real@example.test'].join('\n');
    await expect(planAppImport(t.db, t.workspaceId, file, null)).rejects.toThrow(DEMO_DATA_ONLY);
  }, 60_000);
});
