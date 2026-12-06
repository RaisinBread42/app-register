import {and, count, eq} from 'drizzle-orm';
import {describe, expect, it} from 'vitest';
import {
  AGREEMENT_GAP,
  APP_CRITICALITY,
  APP_KIND,
  ARRANGEMENT_GAP,
  ASSESSMENT_CYCLE_STATE,
  ASSET_GAP,
  CIMA_INCIDENT_MATERIALITY,
  DEFAULT_ENTITY_TIME_ZONE,
  EVIDENCE_GAP,
  EVIDENCE_KIND,
  EXERCISE_RESULT,
  LICENCE_TYPE,
  MATERIALITY,
  NOTIFICATION_CLOCK,
  PACK_KEY,
  PROPOSAL_CONTROL_REF_PREFIX,
  PROPOSAL_TITLE_PREFIX,
} from '@/lib/constants';
import {todayIn} from '@/lib/contract-dates';
import {apps, cimaArrangements, cimaProviders, legalEntities, evidenceVersions, workspaces} from '@/lib/db/schema';
import {isLocalDatabaseUrl} from '@/lib/db/local-database';
import {createTestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {DEMO_ACTOR, SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApp} from '@/lib/services/apps';
import {assessmentCycle} from '@/lib/services/cima-assessment-cycle';
import {contractRegister} from '@/lib/services/cima-contracts';
import {continuityRegister} from '@/lib/services/cima-continuity';
import {listEvidence} from '@/lib/services/cima-evidence';
import {listIncidents} from '@/lib/services/cima-incidents';
import {createArrangement, createProvider, providerRegister} from '@/lib/services/cima-providers';
import {listEntityControls, loadControlPack} from '@/lib/services/control-packs';
import {listEntityAssets} from '@/lib/services/entity-assets';
import {createLegalEntity, DEMO_DATA_NO_ENTITY, listLegalEntities} from '@/lib/services/legal-entities';
import {loadDemoData, removeDemoData} from '@/lib/services/onboarding';
import {createPerson} from '@/lib/services/people';
import {DEMO_CIMA_APPS, DEMO_CIMA_ENTITY_NAME, DEMO_CLOUD_PROVIDER_NAME, DEMO_EXPIRED_EVIDENCE_TITLE, DEMO_FILE_EVIDENCE_TITLE, DEMO_MATERIAL_SERVICE, DEMO_PRIVATE_FUND_NAME, DEMO_VASP_NAME} from './cima-demo-seed';
import {ensureDemoSecondTenant, seedDemoData, seedLocalDatabase} from './demo-seed';

/** [107] The fictional CIMA demo (spec §6, AC1): what it holds, that a repeat adds nothing, and that the demo's removal takes it away. */

const TODAY = '2026-12-06';
const ADMIN = {userId: null, isTenantAdmin: true};
const REAL_ENTITY = 'Seven Mile Trust Ltd';

async function entitiesOf(db: Awaited<ReturnType<typeof createTestDb>>['db'], workspaceId: string) {
  const entities = await listLegalEntities(db, workspaceId, ADMIN);
  const byName = (name: string) => entities.find((entity) => entity.legalName === name)!;
  return {entities, corporate: byName(DEMO_CIMA_ENTITY_NAME), fund: byName(DEMO_PRIVATE_FUND_NAME), vasp: byName(DEMO_VASP_NAME)};
}

describe('[107] CIMA demo seed', () => {
  it('AC1: the seed holds a corporate services entity with two critical apps and one internal app, a cloud provider with a material service, an incomplete contract, an overdue assessment, a failed restore test, an expired evidence item, a potentially material incident, a private fund profile, [105] a VASP with the VASP profile, and a second tenant, with synthetic files only', async () => {
    const t = await createTestDb();
    const now = new Date();
    await seedDemoData(t.db, t.workspaceId, TODAY, now);
    const secondTenant = await ensureDemoSecondTenant(t.db);
    await seedDemoData(t.db, secondTenant, TODAY, now);
    const {corporate, fund, vasp} = await entitiesOf(t.db, t.workspaceId);
    const entityId = corporate.id;
    expect(corporate).toMatchObject({licenceType: LICENCE_TYPE.corporateServices, timeZone: DEFAULT_ENTITY_TIME_ZONE});

    // Two critical apps and one internal app; the second critical app has no recovery objectives yet: a gap.
    const {assets} = await listEntityAssets(t.db, t.workspaceId, entityId);
    const asset = (name: string) => assets.find((item) => item.app.name === name)!;
    expect(assets.map((item) => item.app.name).sort()).toEqual(Object.values(DEMO_CIMA_APPS).sort());
    expect(assets.filter((item) => item.app.criticality === APP_CRITICALITY.critical)).toHaveLength(2);
    expect(asset(DEMO_CIMA_APPS.internal).app.kind).toBe(APP_KIND.inHouse);
    expect(asset(DEMO_CIMA_APPS.vault).gaps).toContain(ASSET_GAP.recoveryObjective);

    // The cloud provider serves both critical apps; its material arrangement shows what it lacks.
    const register = await providerRegister(t.db, t.workspaceId, entityId);
    const [provider] = register.providers;
    expect(provider.legalName).toBe(DEMO_CLOUD_PROVIDER_NAME);
    const [arrangement] = provider.arrangements;
    expect(arrangement.service).toBe(DEMO_MATERIAL_SERVICE);
    expect(arrangement.gaps).toContain(ARRANGEMENT_GAP.dueDiligenceMissing);

    // The contract's checklist is still open: incomplete.
    const contracts = await contractRegister(t.db, t.workspaceId, entityId, now);
    expect(contracts.agreements).toHaveLength(1);
    expect(contracts.agreements[0].gaps).toContain(AGREEMENT_GAP.clausesOpen);

    // The annual assessment is past due and not started.
    expect((await assessmentCycle(t.db, t.workspaceId, entityId, todayIn(DEFAULT_ENTITY_TIME_ZONE, now))).state).toBe(ASSESSMENT_CYCLE_STATE.overdue);

    // The restore test took 5 hours against a 4-hour RTO: failed.
    const continuity = await continuityRegister(t.db, t.workspaceId, entityId, now);
    expect(continuity.plans.flatMap((plan) => plan.exercises).map((exercise) => exercise.result)).toEqual([EXERCISE_RESULT.fail]);

    // Last year's restore report has expired; the only file is synthetic text, still waiting for its malware scan.
    const {evidence} = await listEvidence(t.db, t.workspaceId, entityId, now);
    const evidenceGaps = (title: string) => evidence.find((item) => item.title === title)!.gaps;
    expect(evidenceGaps(DEMO_EXPIRED_EVIDENCE_TITLE)).toContain(EVIDENCE_GAP.expired);
    expect(evidenceGaps(DEMO_FILE_EVIDENCE_TITLE)).toContain(EVIDENCE_GAP.scan);
    const files = await t.db.select({bytes: evidenceVersions.bytes, sha256: evidenceVersions.sha256}).from(evidenceVersions).where(eq(evidenceVersions.kind, EVIDENCE_KIND.file));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(Buffer.from(file.bytes!).toString('utf8')).toMatch(/^Synthetic demo file:/);
      expect(sha256Hex(file.bytes!)).toBe(file.sha256);
    }

    // The incident is potentially material, found yesterday: notify now.
    const [incident] = await listIncidents(t.db, t.workspaceId, entityId, now);
    expect(incident).toMatchObject({materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial, clock: NOTIFICATION_CLOCK.notifyNow});

    // The private fund never takes on the cybersecurity pack its instruments exclude.
    expect(fund.licenceType).toBe(LICENCE_TYPE.privateFund);
    await expect(loadControlPack(t.db, t.workspaceId, fund.id, {packKey: PACK_KEY.cimaCyber2023}, DEMO_ACTOR, ADMIN)).rejects.toThrow(/does not apply to this entity's licence/);

    // [105] The October 2026 drafts are loaded only as previews, never in force: the draft for every regulated entity
    // beside the corporate services entity's pack, and for the VASP also the VASP profile.
    const packsOf = async (entityId: string) => {
      const view = await listEntityControls(t.db, t.workspaceId, entityId);
      return {view, keys: view.packs.map((pack) => [pack.packKey, pack.isPreview]).sort()};
    };
    expect((await packsOf(entityId)).keys).toEqual([[PACK_KEY.cimaCyber2023, false], [PACK_KEY.cimaCyberProposal2026, true]].sort());
    const vaspPacks = await packsOf(vasp.id);
    expect(vasp.licenceType).toBe(LICENCE_TYPE.vasp);
    expect(vaspPacks.keys).toEqual([[PACK_KEY.cimaCyber2023, false], [PACK_KEY.cimaCyberProposal2026, true], [PACK_KEY.cimaVaspProposal2026, true]].sort());
    const previews = vaspPacks.view.controls.filter((control) => control.isPreview);
    expect(previews.length).toBeGreaterThan(0);
    expect(previews.every((control) => control.controlRef.startsWith(PROPOSAL_CONTROL_REF_PREFIX))).toBe(true);
    expect(vaspPacks.view.packs.filter((pack) => pack.isPreview).every((pack) => pack.title.startsWith(PROPOSAL_TITLE_PREFIX))).toBe(true);

    // The second tenant holds its own entities; neither tenant lists the other's.
    const second = await entitiesOf(t.db, secondTenant);
    expect(second.entities).toHaveLength(3);
    expect(second.entities.map((entity) => entity.id)).not.toContain(entityId);
    const [{n: tenants}] = await t.db.select({n: count()}).from(workspaces);
    expect(tenants).toBe(2);
  }, 60_000);

  it('edge: seeding again adds nothing, and the entities keep their ids', async () => {
    const t = await createTestDb();
    const first = await seedDemoData(t.db, t.workspaceId, TODAY);
    expect(first.entitiesCreated).toBe(3);
    const before = (await entitiesOf(t.db, t.workspaceId)).entities.map((entity) => entity.id).sort();
    const again = await seedDemoData(t.db, t.workspaceId, TODAY);
    expect(again).toMatchObject({appsCreated: 0, entitiesCreated: 0});
    expect((await entitiesOf(t.db, t.workspaceId)).entities.map((entity) => entity.id).sort()).toEqual(before);
  }, 60_000);

  it('edge: removing the demo data removes its legal entities and everything recorded on them', async () => {
    const t = await createTestDb();
    await loadDemoData(t.db, t.workspaceId, TODAY);
    expect((await listLegalEntities(t.db, t.workspaceId, ADMIN)).length).toBe(3);
    const {removed} = await removeDemoData(t.db, t.workspaceId);
    expect(removed.legalEntities).toBe(3);
    expect(await t.db.select().from(legalEntities).where(eq(legalEntities.workspaceId, t.workspaceId))).toEqual([]);
    // Nothing recorded on them is left behind: every CIMA table that names an entity is empty for the workspace.
    const leftovers = await t.client.query<{table_name: string}>(
      `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'entity_id' order by 1`,
    );
    for (const {table_name: table} of leftovers.rows) {
      const {rows} = await t.client.query(`select 1 from "${table}" where workspace_id = $1 limit 1`, [t.workspaceId]);
      expect(rows, table).toEqual([]);
    }
  }, 60_000);

  it('edge: no legal entity is added while demo data is loaded, and demo data is not loaded beside a real entity', async () => {
    const t = await createTestDb();
    await loadDemoData(t.db, t.workspaceId, TODAY);
    await expect(createLegalEntity(t.db, t.workspaceId, {legalName: 'Seven Mile Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}, DEMO_ACTOR, null)).rejects.toThrow(DEMO_DATA_NO_ENTITY);
    await removeDemoData(t.db, t.workspaceId);
    await createLegalEntity(t.db, t.workspaceId, {legalName: 'Seven Mile Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}, DEMO_ACTOR, null);
    await expect(loadDemoData(t.db, t.workspaceId, TODAY)).rejects.toThrow(/no legal entities/);
    const [{n}] = await t.db.select({n: count()}).from(legalEntities).where(and(eq(legalEntities.workspaceId, t.workspaceId)));
    expect(n).toBe(1);
  }, 60_000);

  it('"Remove demo data" removes only the legal entities the demo made: one someone added beside the demo before [107] refused it stays, with its provider and arrangement', async () => {
    const t = await createTestDb();
    await loadDemoData(t.db, t.workspaceId, TODAY);
    // Before [107], adding an entity beside demo data was allowed, so UAT can hold one. [107] refuses it now, so make it
    // as then: with the demo flag cleared for that one insert.
    const [{demoLoadedAt}] = await t.db.select({demoLoadedAt: workspaces.demoLoadedAt}).from(workspaces).where(eq(workspaces.id, t.workspaceId));
    await t.db.update(workspaces).set({demoLoadedAt: null}).where(eq(workspaces.id, t.workspaceId));
    const real = await createLegalEntity(t.db, t.workspaceId, {legalName: REAL_ENTITY, licenceType: LICENCE_TYPE.corporateServices}, SYSTEM_ACTOR, null);
    await t.db.update(workspaces).set({demoLoadedAt}).where(eq(workspaces.id, t.workspaceId));
    const provider = await createProvider(t.db, t.workspaceId, real.id, {legalName: 'Northwind Cloud Ltd'}, SYSTEM_ACTOR, ADMIN);
    const arrangement = await createArrangement(t.db, t.workspaceId, real.id, provider.id, {service: 'Hosting', materiality: MATERIALITY.notMaterial}, SYSTEM_ACTOR, ADMIN);

    const {removed} = await removeDemoData(t.db, t.workspaceId);

    expect(removed.legalEntities).toBe(3);
    expect(await t.db.select({id: legalEntities.id, isDemo: legalEntities.isDemo}).from(legalEntities).where(eq(legalEntities.workspaceId, t.workspaceId))).toEqual([{id: real.id, isDemo: false}]);
    expect(await t.db.select({id: cimaProviders.id}).from(cimaProviders).where(eq(cimaProviders.id, provider.id))).toHaveLength(1);
    expect(await t.db.select({id: cimaArrangements.id}).from(cimaArrangements).where(eq(cimaArrangements.id, arrangement.id))).toHaveLength(1);
  }, 60_000);

  it('the seed refuses a workspace that holds a legal entity the demo did not make, as loading demo data does: demo data never sits beside a real entity', async () => {
    const t = await createTestDb();
    await createLegalEntity(t.db, t.workspaceId, {legalName: REAL_ENTITY, licenceType: LICENCE_TYPE.corporateServices}, SYSTEM_ACTOR, null);
    await expect(seedDemoData(t.db, t.workspaceId, TODAY)).rejects.toThrow(/not demo data/);
    expect((await t.db.select({name: legalEntities.legalName}).from(legalEntities).where(eq(legalEntities.workspaceId, t.workspaceId))).map((row) => row.name)).toEqual([REAL_ENTITY]);
  }, 60_000);

  it('db:seed writes only to a database on this machine, and refuses one with a workspace it did not make before adding anything: a database holding real data gets no demo and no second tenant', async () => {
    expect(['postgres://u@localhost:5432/dev', 'postgres://u@127.0.0.1/dev', 'postgres://u@[::1]:5432/dev'].map(isLocalDatabaseUrl)).toEqual([true, true, true]);
    expect(isLocalDatabaseUrl('postgres://u@db.uat.example.test:5432/app_register')).toBe(false);
    const t = await createTestDb();
    // A real client workspace beside the operator's own default one, which holds nothing yet.
    const clientWorkspace = '00000000-0000-4000-8000-0000000000c1';
    await t.db.insert(workspaces).values({id: clientWorkspace, name: 'Client workspace', slug: 'client-workspace'});
    const owner = await createPerson(t.db, clientWorkspace, {name: 'Real Owner', email: 'owner@client.test'});
    await createApp(t.db, clientWorkspace, {name: 'Client ERP', kind: APP_KIND.saas, ownerId: owner.id});

    await expect(seedLocalDatabase(t.db)).rejects.toThrow(/workspaces other than/);
    expect((await t.db.select({slug: workspaces.slug}).from(workspaces)).map((row) => row.slug).sort()).toEqual(['client-workspace', 'default']);
    expect(await t.db.select({id: apps.id}).from(apps).where(eq(apps.workspaceId, t.workspaceId))).toEqual([]);
    await expect(ensureDemoSecondTenant(t.db)).rejects.toThrow(/workspaces other than/);
  }, 60_000);
});
