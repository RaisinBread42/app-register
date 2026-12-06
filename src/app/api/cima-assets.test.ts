import {asc, eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import CimaRecordTabPage from '@/app/(register)/governance/cima/[entityId]/[tab]/page';
import {
  APP_CRITICALITY,
  APP_KIND,
  ASSET_GAP,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CIMA_TAB,
  CSV_CONTENT_TYPE,
  ENTITY_ROLE,
  ENV,
  IMPORT_ROW_ACTION,
  LICENCE_TYPE,
  MEMBER_ROLE,
  ORPHAN_REASON,
  PERSON_STATUS,
  RELATIONSHIP_TARGET,
  RELATIONSHIP_VERIFICATION,
} from '@/lib/constants';
import {callApi, fetchFromRoutes, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {apps, auditEvents, entityAssets, people, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
let cookieToken = '';
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: cookieToken}), set: vi.fn(), delete: vi.fn()})}));

/** [96] CIMA asset register and its CSV import through the routes (PGlite). Fictional names and example.test addresses only. */

const PASSWORD = 'a long enough password';
const ASSET_AUDIT_ACTIONS: string[] = [AUDIT_ACTION.entityAssetLinked, AUDIT_ACTION.entityAssetChanged, AUDIT_ACTION.entityAssetRemoved, AUDIT_ACTION.entityAssetEvidenceAdded, AUDIT_ACTION.entityAssetsImported];
const CSV_HEADERS = {'content-type': CSV_CONTENT_TYPE};
const HEADER = 'name,kind,criticality,supplier,owner_name,owner_email,business_function,data_classification,rto_hours,rpo_hours';
/** Line 2 and 4 are valid; line 3 has an RTO that is not whole hours. */
const FILE = [
  HEADER,
  'Tidewater Ledger,saas,critical,Tidewater,Rowan Reef,rowan@example.test,Fund accounting,confidential,4,1',
  'Coral Payroll,saas,high,Coral,Rowan Reef,rowan@example.test,Payroll,restricted,soon,24',
  'Lagoon Badge Readers,physical,medium,,Rowan Reef,rowan@example.test,Office access,internal,48,24',
].join('\n');

describe('[96] CIMA asset register and CSV import API', () => {
  let key: string;
  let entityId: string;
  let ownerId: string;
  const api = (method: string, url: string, options?: RequestOptions) => callApi(key, method, url, options);
  const assetsPath = () => `/api/cima/entities/${entityId}/assets`;
  const dryRun = (file: string) => api('POST', `${assetsPath()}/import/dry-run`, {body: file, headers: CSV_HEADERS});
  const commit = (file: string, planHash: string, accept: string) =>
    api('POST', `${assetsPath()}/import?planHash=${planHash}&accept=${accept}`, {body: file, headers: CSV_HEADERS});
  const register = async () => (await api('GET', assetsPath())).body;
  /** The entity's asset register events, oldest first. */
  const assetEvents = async () =>
    (await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, entityId)).orderBy(asc(auditEvents.occurredAt))).filter((event) => ASSET_AUDIT_ACTIONS.includes(event.action));
  const addApp = async (name: string, extra: Record<string, unknown> = {}) => (await api('POST', '/api/apps', {body: {name, kind: APP_KIND.inHouse, ownerId, ...extra}})).body.app.id as string;

  beforeEach(async () => {
    t = await createTestDb();
    key = (await createApiKey(t.db, t.workspaceId, 'Test client')).key;
    ownerId = (await api('POST', '/api/people', {body: {name: 'Marina Shore', email: 'marina@example.test'}})).body.person.id;
    entityId = (await api('POST', '/api/cima/entities', {body: {legalName: 'Seagrape Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}})).body.entity.id;
  });

  it('AC1: an application, a physical asset or an interface of the register is linked with its business function, lifecycle, classification, RTO, RPO, last review, outside inventory reference and evidence links; owner and criticality come from the register', async () => {
    const badgeReaders = await addApp('Lagoon Badge Readers', {kind: APP_KIND.physical, criticality: APP_CRITICALITY.medium});
    const facts = {businessFunction: 'Office access', lifecycle: 'in_use', dataClassification: 'internal', rtoHours: 48, rpoHours: 24, lastReviewedOn: '2026-11-02', inventorySystem: 'AssetTrack', inventoryRef: 'AT-0042', inventoryUrl: 'https://assets.example.test/AT-0042'};
    const linked = await api('POST', assetsPath(), {body: {appId: badgeReaders, ...facts}});
    expect(linked.status).toBe(201);
    const evidence = await api('POST', `${assetsPath()}/${linked.body.asset.id}/evidence`, {body: {url: 'https://files.example.test/dr-test-2026.pdf', label: 'Recovery test, November 2026'}});
    expect(evidence.status).toBe(201);
    const interfaceId = await addApp('Harbour SFTP feed', {kind: APP_KIND.interface});
    expect((await api('POST', assetsPath(), {body: {appId: interfaceId}})).status).toBe(201);

    const {assets} = await register();
    const asset = assets.find((item: {app: {id: string}}) => item.app.id === badgeReaders);
    expect(asset).toMatchObject({...facts, app: {name: 'Lagoon Badge Readers', kind: APP_KIND.physical, criticality: APP_CRITICALITY.medium, ownerName: 'Marina Shore', isOwnerActive: true}, gaps: []});
    expect(asset.evidence).toEqual([expect.objectContaining({label: 'Recovery test, November 2026'})]);
    // A fact nobody recorded is a gap, never a pass.
    const bare = assets.find((item: {app: {id: string}}) => item.app.id === interfaceId);
    expect(bare.gaps).toEqual([ASSET_GAP.criticality, ASSET_GAP.lifecycle, ASSET_GAP.dataClassification, ASSET_GAP.businessFunction, ASSET_GAP.lastReview]);
    // Changing a fact keeps the others.
    const changed = await api('PATCH', `${assetsPath()}/${asset.id}`, {body: {rtoHours: 24}});
    expect(changed.body.asset).toMatchObject({rtoHours: 24, rpoHours: 24, businessFunction: 'Office access'});
  });

  it('T02 (AC2): valid and invalid rows are checked together, and only the valid rows the person accepts are saved', async () => {
    const plan = (await dryRun(FILE)).body.plan;
    expect(plan.rows.map((row: {line: number; action: string}) => [row.line, row.action])).toEqual([
      [2, IMPORT_ROW_ACTION.create],
      [3, IMPORT_ROW_ACTION.error],
      [4, IMPORT_ROW_ACTION.create],
    ]);
    expect(plan.rows[1].errors.join(' ')).toContain('RTO must be whole hours');
    // The person accepts line 2 and the broken line 3, and leaves line 4 out.
    const saved = await commit(FILE, plan.planHash, '2,3');
    expect(saved.status).toBe(200);
    expect(saved.body.import).toMatchObject({added: 1, updated: 0});
    const names = (await t.db.select({name: apps.name}).from(apps).where(eq(apps.workspaceId, t.workspaceId))).map((row) => row.name);
    expect(names).toContain('Tidewater Ledger');
    expect(names).not.toContain('Coral Payroll');
    expect(names).not.toContain('Lagoon Badge Readers');
    expect((await register()).assets).toEqual([expect.objectContaining({app: expect.objectContaining({name: 'Tidewater Ledger'}), businessFunction: 'Fund accounting', rtoHours: 4, rpoHours: 1})]);
  });

  it('T02 (AC2): importing the same file again is idempotent: no application, person or link is added twice', async () => {
    const first = (await dryRun(FILE)).body.plan;
    expect((await commit(FILE, first.planHash, '2,4')).status).toBe(200);
    const countRows = async () => ({apps: (await t.db.select().from(apps)).length, links: (await t.db.select().from(entityAssets)).length});
    const before = await countRows();
    const again = (await dryRun(FILE)).body.plan;
    expect(again.counts).toMatchObject({create: 0, skip: 2, error: 1});
    expect(again.newPeople).toEqual([]);
    const repeat = await commit(FILE, again.planHash, '2,4');
    expect(repeat.body.import).toMatchObject({added: 0, updated: 0});
    expect(await countRows()).toEqual(before);
  });

  it('T02 (AC2): a critical application whose owner has left, or without both recovery objectives, shows as a gap; an unknown criticality, lifecycle, classification, business function or review is a gap too', async () => {
    const leaverId = (await api('POST', '/api/people', {body: {name: 'Kai Tern', email: 'kai@example.test'}})).body.person.id;
    const critical = await addApp('Reef Core Banking', {criticality: APP_CRITICALITY.critical, ownerId: leaverId});
    const unknown = await addApp('Mangrove Wiki');
    await api('POST', assetsPath(), {body: {appId: critical, rtoHours: 2}});
    await api('POST', assetsPath(), {body: {appId: unknown}});
    await api('PATCH', `/api/people/${leaverId}`, {body: {status: PERSON_STATUS.left, leftOn: '2026-11-20'}});
    const {assets} = await register();
    const gapsOf = (id: string) => assets.find((asset: {app: {id: string}}) => asset.app.id === id).gaps;
    const unrecorded = [ASSET_GAP.lifecycle, ASSET_GAP.dataClassification, ASSET_GAP.businessFunction, ASSET_GAP.lastReview];
    expect(gapsOf(critical)).toEqual([ASSET_GAP.owner, ASSET_GAP.recoveryObjective, ...unrecorded]);
    expect(gapsOf(unknown)).toEqual([ASSET_GAP.criticality, ...unrecorded]);
  });

  it('T02 (AC2): archiving an application keeps its asset, by the same id, for the reports that named it', async () => {
    const appId = await addApp('Pelican Archive', {criticality: APP_CRITICALITY.low});
    const assetId = (await api('POST', assetsPath(), {body: {appId, businessFunction: 'Records'}})).body.asset.id;
    expect((await api('POST', `/api/apps/${appId}/archive`)).status).toBe(200);
    const kept = await api('GET', `${assetsPath()}/${assetId}`);
    expect(kept.status).toBe(200);
    expect(kept.body.asset).toMatchObject({id: assetId, businessFunction: 'Records', removedAt: null, app: {id: appId, archivedAt: expect.any(String)}});
    expect((await register()).assets.map((asset: {id: string}) => asset.id)).toEqual([assetId]);
  });

  it('AC3 (S03): the preview finds duplicates and row errors, a formula cell is stored as plain text, and the existing applications import still refuses a file with a broken row', async () => {
    const file = [HEADER, '=HYPERLINK("http://evil.example.test"),saas,low,,Rowan Reef,rowan@example.test,"=cmd|\' /C calc\'!A0",,,', 'Tidewater Ledger,saas,low,,Rowan Reef,rowan@example.test,,,,', 'tidewater ledger,saas,low,,Rowan Reef,rowan@example.test,,secret-ish,,'].join('\n');
    const plan = (await dryRun(file)).body.plan;
    expect(plan.rows[2].errors.join(' ')).toContain('Line 3 has the same name');
    expect(plan.rows[2].errors.join(' ')).toContain('data classification must be one of');
    expect((await commit(file, plan.planHash, '2')).status).toBe(200);
    const [asset] = (await register()).assets;
    expect(asset.app.name).toBe('=HYPERLINK("http://evil.example.test")');
    expect(asset.businessFunction).toBe("=cmd|' /C calc'!A0");
    // The applications import is unchanged: a file with a broken row is refused whole, and it knows no CIMA column.
    const appsFile = ['name,kind,owner_name,owner_email', 'Osprey Notes,saas,Rowan Reef,rowan@example.test', 'Osprey Drive,spaceship,Rowan Reef,rowan@example.test'].join('\n');
    const appsPlan = (await api('POST', '/api/apps/import/dry-run', {body: appsFile, headers: CSV_HEADERS})).body.plan;
    expect(appsPlan.counts).toMatchObject({create: 1, error: 1});
    expect((await api('POST', `/api/apps/import?planHash=${appsPlan.planHash}`, {body: appsFile, headers: CSV_HEADERS})).status).toBe(400);
    expect((await api('POST', '/api/apps/import/dry-run', {body: FILE, headers: CSV_HEADERS})).status).toBe(400);
  });

  it('AC4: orphans are listed: an asset whose owner has left, an application linked to no entity, and an asset related to an archived item', async () => {
    const leaverId = (await api('POST', '/api/people', {body: {name: 'Kai Tern', email: 'kai@example.test'}})).body.person.id;
    const ownerless = await addApp('Heron Scheduler', {ownerId: leaverId});
    const related = await addApp('Ibis Gateway');
    const retired = await addApp('Old Ibis Feed');
    const unlinked = await addApp('Stray Spreadsheet', {kind: APP_KIND.citizenBuilt});
    await api('POST', assetsPath(), {body: {appId: ownerless}});
    await api('POST', assetsPath(), {body: {appId: related}});
    await api('POST', assetsPath(), {body: {appId: retired}});
    expect((await api('POST', `/api/apps/${related}/relationships`, {body: {targetKind: RELATIONSHIP_TARGET.app, targetAppId: retired, description: 'Sends nightly files', verification: RELATIONSHIP_VERIFICATION.source, sourceName: 'Network diagram'}})).status).toBe(201);
    await api('POST', `/api/apps/${retired}/archive`);
    await api('PATCH', `/api/people/${leaverId}`, {body: {status: PERSON_STATUS.left, leftOn: '2026-11-20'}});
    const reasons = Object.fromEntries((await register()).orphans.map((orphan: {app: {id: string}; reasons: string[]}) => [orphan.app.id, orphan.reasons]));
    expect(reasons).toEqual({
      [ownerless]: [ORPHAN_REASON.noOwner],
      [related]: [ORPHAN_REASON.archivedRelationship],
      [unlinked]: [ORPHAN_REASON.noEntity],
    });
  });

  it('AC5: the Assets tab is a filtered view of the register: it shows the entity\'s linked applications, nothing else, with no form to add or edit an application', async () => {
    const linked = await addApp('Tern Portal');
    await addApp('Not Linked Tool');
    await api('POST', assetsPath(), {body: {appId: linked}});
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    await addUser(t.db, t.workspaceId, {name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    cookieToken = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    const page = await CimaRecordTabPage({params: Promise.resolve({entityId, tab: CIMA_TAB.assets})});
    expect(page.props.register.assets.map((asset: {app: {id: string}}) => asset.app.id)).toEqual([linked]);
    // Only linking and describing: no way to add or edit the application itself, and the linkable list leaves out what is linked.
    expect(page.props.linkable.map((app: {name: string}) => app.name)).toEqual(['Not Linked Tool']);
    expect(Object.keys(page.props).sort()).toEqual(['entityId', 'keys', 'linkable', 'mayRecord', 'register']);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('audit: linking, changing, removing an asset, adding evidence and an import commit each record one event with the actor and the entity, never a name or an email; a repeat that changes nothing records none', async () => {
    const appId = await addApp('Cormorant Files', {criticality: APP_CRITICALITY.high});
    const assetId = (await api('POST', assetsPath(), {body: {appId}})).body.asset.id;
    await api('PATCH', `${assetsPath()}/${assetId}`, {body: {rtoHours: 8, dataClassification: 'confidential'}});
    await api('PATCH', `${assetsPath()}/${assetId}`, {body: {rtoHours: 8}});
    await api('POST', `${assetsPath()}/${assetId}/evidence`, {body: {url: 'https://files.example.test/review.pdf', label: 'Review by Marina Shore'}});
    await api('POST', `${assetsPath()}/${assetId}/remove`);
    const plan = (await dryRun(FILE)).body.plan;
    await commit(FILE, plan.planHash, '2');
    const again = (await dryRun(FILE)).body.plan;
    await commit(FILE, again.planHash, '2');
    const asset = await assetEvents();
    expect(asset.map((event) => [event.action, event.subjectKind, event.fromValue ?? event.toValue, event.note])).toEqual([
      [AUDIT_ACTION.entityAssetLinked, AUDIT_SUBJECT.legalEntity, assetId, null],
      [AUDIT_ACTION.entityAssetChanged, AUDIT_SUBJECT.legalEntity, assetId, 'dataClassification, rtoHours'],
      [AUDIT_ACTION.entityAssetEvidenceAdded, AUDIT_SUBJECT.legalEntity, assetId, null],
      [AUDIT_ACTION.entityAssetRemoved, AUDIT_SUBJECT.legalEntity, assetId, null],
      [AUDIT_ACTION.entityAssetsImported, AUDIT_SUBJECT.legalEntity, null, '1 added, 0 updated, 1 linked, 0 with changed facts'],
    ]);
    expect(asset.every((event) => event.actor !== '')).toBe(true);
    const text = JSON.stringify(asset);
    for (const personal of ['Marina', 'Rowan', 'example.test']) expect(text).not.toContain(personal);
    // The register's own activity, which every member reads, does not list them.
    const activity = JSON.stringify((await api('GET', '/api/audit-events')).body);
    expect(activity).not.toContain('cima.asset');
  });

  it('an archived entity\'s assets cannot change, and an application of another workspace cannot be linked', async () => {
    const appId = await addApp('Gannet CRM');
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    const keyB = (await createApiKey(t.db, workspaceB, 'B scripts')).key;
    const personB = (await callApi(keyB, 'POST', '/api/people', {body: {name: 'Blake Backup', email: 'blake@example.test'}})).body.person.id;
    const appB = (await callApi(keyB, 'POST', '/api/apps', {body: {name: 'Fabrikam Drive', kind: APP_KIND.saas, ownerId: personB}})).body.app.id;
    const refused = await api('POST', assetsPath(), {body: {appId: appB}});
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).not.toContain('Fabrikam');
    await api('POST', `/api/cima/entities/${entityId}/archive`);
    expect((await api('POST', assetsPath(), {body: {appId}})).status).toBe(400);
  });

  it('an import whose accepted lines are all broken, or whose register changed since the dry run, saves nothing', async () => {
    const plan = (await dryRun(FILE)).body.plan;
    expect((await commit(FILE, plan.planHash, '3')).status).toBe(400);
    await addApp('Tidewater Ledger', {vendor: 'Tidewater'});
    expect((await commit(FILE, plan.planHash, '2')).status).toBe(400);
    expect(await t.db.select().from(entityAssets)).toEqual([]);
  });

  it('T02 (AC2): a commit is refused when a matched asset\'s facts changed since the dry run, and the newer facts stay', async () => {
    const appId = await addApp('Tern Portal');
    const assetId = (await api('POST', assetsPath(), {body: {appId, businessFunction: 'Client onboarding', rtoHours: 4}})).body.asset.id;
    const file = ['name,kind,owner_name,owner_email,business_function,rto_hours', 'Tern Portal,in_house,Marina Shore,marina@example.test,Client onboarding,8'].join('\n');
    const plan = (await dryRun(file)).body.plan;
    expect((await api('PATCH', `${assetsPath()}/${assetId}`, {body: {rtoHours: 2}})).status).toBe(200);
    const refused = await commit(file, plan.planHash, '2');
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('changed since the dry run');
    expect((await api('GET', `${assetsPath()}/${assetId}`)).body.asset.rtoHours).toBe(2);
  });

  it('T02 (AC2): in skip mode a blank cell never clears a recorded fact; a row whose filled facts differ is an update of just those facts', async () => {
    const appId = await addApp('Tern Portal');
    const recorded = {businessFunction: 'Client onboarding', rtoHours: 4, rpoHours: 1, dataClassification: 'confidential'};
    const assetId = (await api('POST', assetsPath(), {body: {appId, ...recorded}})).body.asset.id;
    const header = 'name,kind,owner_name,owner_email,business_function,data_classification,rto_hours,rpo_hours';
    const blank = [header, 'Tern Portal,in_house,Marina Shore,marina@example.test,,,,'].join('\n');
    const skipPlan = (await dryRun(blank)).body.plan;
    expect(skipPlan.rows.map((row: {action: string; factChanges: string[]}) => [row.action, row.factChanges])).toEqual([[IMPORT_ROW_ACTION.skip, []]]);
    expect((await commit(blank, skipPlan.planHash, '2')).status).toBe(200);
    expect((await api('GET', `${assetsPath()}/${assetId}`)).body.asset).toMatchObject(recorded);

    const changed = [header, 'Tern Portal,in_house,Marina Shore,marina@example.test,,,8,'].join('\n');
    const updatePlan = (await dryRun(changed)).body.plan;
    expect(updatePlan.rows.map((row: {action: string; factChanges: string[]}) => [row.action, row.factChanges])).toEqual([[IMPORT_ROW_ACTION.update, ['rto_hours']]]);
    expect((await commit(changed, updatePlan.planHash, '2')).body.import).toMatchObject({added: 0, updated: 1});
    expect((await api('GET', `${assetsPath()}/${assetId}`)).body.asset).toMatchObject({...recorded, rtoHours: 8});
  });

  it('T02 (AC2): a new person comes only from the accepted row that names them; a row that relies on another row for the name is a row error', async () => {
    const file = [
      'name,kind,owner_name,owner_email,rto_hours',
      'Coral Payroll,saas,Nia Reef,nia@example.test,soon',
      'Reef Mail,saas,,nia@example.test,4',
      'Reef Drive,saas,Nia Reef,nia@example.test,4',
    ].join('\n');
    const plan = (await dryRun(file)).body.plan;
    expect(plan.rows.map((row: {line: number; action: string}) => [row.line, row.action])).toEqual([
      [2, IMPORT_ROW_ACTION.error],
      [3, IMPORT_ROW_ACTION.error],
      [4, IMPORT_ROW_ACTION.create],
    ]);
    expect(plan.rows[1].errors.join(' ')).toContain('name the new owner on this row');
    expect((await commit(file, plan.planHash, '3')).status).toBe(400);
    expect((await commit(file, plan.planHash, '4')).status).toBe(200);
    const names = (await t.db.select({name: people.name}).from(people).where(eq(people.workspaceId, t.workspaceId))).map((row) => row.name);
    expect(names.filter((name) => name === 'Nia Reef')).toHaveLength(1);
  });

  it('S02: a read-only auditor sees the assets but cannot link, change or import; a contributor can', async () => {
    const appId = await addApp('Puffin Mail');
    const member = async (name: string, email: string, role: string) => {
      const userId = await addUser(t.db, t.workspaceId, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
      expect((await api('POST', `/api/cima/entities/${entityId}/roles`, {body: {userId, role}})).status).toBe(201);
      return (await signIn(t.db, {email, password: PASSWORD})).token;
    };
    const auditor = await member('Ada Auditor', 'ada@example.test', ENTITY_ROLE.readOnlyAuditor);
    const contributor = await member('Casey Contributor', 'casey@example.test', ENTITY_ROLE.contributor);
    expect((await callApi(auditor, 'POST', assetsPath(), {body: {appId}})).status).toBe(403);
    expect((await callApi(auditor, 'POST', `${assetsPath()}/import/dry-run`, {body: FILE, headers: CSV_HEADERS})).status).toBe(403);
    expect(await assetEvents()).toEqual([]);
    expect((await callApi(contributor, 'POST', assetsPath(), {body: {appId}})).status).toBe(201);
    expect((await callApi(auditor, 'GET', assetsPath())).body.assets).toHaveLength(1);
  });
});
