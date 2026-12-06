import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaProvidersPage from '@/app/(register)/governance/cima/[entityId]/providers/page';
import {
  APP_KIND,
  ARRANGEMENT_CRITICALITY,
  ARRANGEMENT_GAP,
  ARRANGEMENT_STATUS,
  AUDIT_ACTION,
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_RESULT,
  ENTITY_ROLE,
  ENV,
  LICENCE_TYPE,
  MATERIALITY,
  MEMBER_ROLE,
  PERSON_STATUS,
  PROVIDER_CSV_COLUMNS,
  PROVIDER_SUGGESTION_SOURCE,
} from '@/lib/constants';
import {callApi, fetchFromRoutes, ROUTES} from '@/lib/api/test/client';
import {parseCsv} from '@/lib/csv';
import {newId} from '@/lib/db/ids';
import {apps, appHosting, auditEvents, cimaArrangements, cimaProviderApps, cimaProviders, legalEntities, people, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createArrangement, createProvider, providerRegister} from '@/lib/services/cima-providers';
import {createLegalEntity} from '@/lib/services/legal-entities';
import {loadDemoData, removeDemoData} from '@/lib/services/onboarding';
import {listLeavers, personFootprint} from '@/lib/services/leavers';
import {createPerson, updatePerson} from '@/lib/services/people';
import {removePersonalData} from '@/lib/services/personal-data';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
let cookieToken = '';
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: cookieToken}), set: vi.fn(), delete: vi.fn()})}));

/** [97] CIMA providers and outsourcing arrangements through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const NOT_FOUND_PAGE = 'NEXT_HTTP_ERROR_FALLBACK;404';
const PROVIDER_TEMPLATES = Object.keys(ROUTES).filter((template) => template.includes('/providers') || template.includes('/arrangements'));
const methodsOf = (template: string) => (['GET', 'POST', 'PATCH', 'DELETE'] as const).filter((method) => typeof ROUTES[template][method] === 'function');

describe('[97] CIMA providers and outsourcing arrangements API', () => {
  let tokens: Record<'admin' | 'contributor' | 'reviewer' | 'auditor' | 'noRole' | 'otherAdmin', string>;
  let workspaceA: string;
  let entity: string;
  let ownerId: string;
  let crm: string;
  let payroll: string;

  const base = () => `/api/cima/entities/${entity}`;
  const as = (who: keyof typeof tokens, method: string, url: string, body?: unknown) => callApi(tokens[who], method, url, {body});
  const addProvider = async (body: Record<string, unknown>) => {
    const call = await as('contributor', 'POST', `${base()}/providers`, body);
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.provider;
  };
  /** An arrangement with Priya as its accountable owner unless the body says otherwise. */
  const addArrangement = async (providerId: string, body: Record<string, unknown>) => {
    const call = await as('contributor', 'POST', `${base()}/providers/${providerId}/arrangements`, {ownerId, ...body});
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.arrangement;
  };
  const register = async () => (await as('auditor', 'GET', `${base()}/providers`)).body;
  /** A material arrangement with nothing missing, so each test changes only what it is about. */
  const COMPLETE_MATERIAL = {
    materiality: MATERIALITY.material,
    materialityRationale: 'Client data',
    criticality: ARRANGEMENT_CRITICALITY.high,
    serviceCountries: ['KY'],
    dataLocations: ['KY'],
    exitPlan: 'Move to the standby region within 30 days',
    contractUrl: 'https://contracts.example.test/hosting',
  };
  /** [99] Due diligence is recorded area by area, then reviewed by someone who may approve: the arrangement's status follows. */
  const completeDueDiligence = async (arrangementId: string) => {
    for (const area of DUE_DILIGENCE_AREAS) {
      expect((await as('contributor', 'PATCH', `${base()}/arrangements/${arrangementId}/due-diligence`, {area, result: DUE_DILIGENCE_RESULT.satisfactory})).status).toBe(200);
    }
    const reviewed = await as('reviewer', 'POST', `${base()}/arrangements/${arrangementId}/due-diligence/review`);
    expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(200);
    return reviewed.body.arrangement;
  };
  const historyOf = async (providerId: string) =>
    (await as('auditor', 'GET', `${base()}/providers/${providerId}`)).body.provider.history.map((event: {action: string; note: string | null; fromValue: string | null; toValue: string | null}) => [
      event.action,
      event.note,
      event.fromValue,
      event.toValue,
    ]);

  beforeEach(async () => {
    t = await createTestDb();
    let adminId: string;
    ({workspaceId: workspaceA, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
    const member = (name: string, email: string) => addUser(t.db, workspaceA, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const ids = {
      contributor: await member('Casey Contributor', 'casey@example.test'),
      reviewer: await member('Ivy Reviewer', 'ivy@example.test'),
      auditor: await member('Ada Auditor', 'ada@example.test'),
    };
    await member('Noah Member', 'noah@example.test');
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {
      admin: await token('morgan@example.test'),
      contributor: await token('casey@example.test'),
      reviewer: await token('ivy@example.test'),
      auditor: await token('ada@example.test'),
      noRole: await token('noah@example.test'),
      otherAdmin: await token('blake@example.test'),
    };
    ownerId = (await createPerson(t.db, workspaceA, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    entity = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: adminId}})).body.entity.id;
    for (const [who, role] of [['contributor', ENTITY_ROLE.contributor], ['reviewer', ENTITY_ROLE.independentReviewer], ['auditor', ENTITY_ROLE.readOnlyAuditor]] as const) {
      expect((await callApi(tokens.admin, 'POST', `${base()}/roles`, {body: {userId: ids[who], role}})).status).toBe(201);
    }
    // Two apps from the register that both name Northwind Cloud: one as its supplier, one as its hosting provider.
    crm = (await callApi(tokens.admin, 'POST', '/api/apps', {body: {name: 'Harbour CRM', kind: APP_KIND.saas, ownerId, vendor: 'Northwind Cloud Ltd'}})).body.app.id;
    payroll = (await callApi(tokens.admin, 'POST', '/api/apps', {body: {name: 'Payroll Portal', kind: APP_KIND.inHouse, ownerId}})).body.app.id;
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${payroll}/hosting`, {body: {provider: 'northwind cloud ltd', service: 'VM'}})).status).toBe(201);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC1: a provider records its legal name, services, linked apps and affiliates; an arrangement records materiality with rationale, criticality, owner, countries, subcontractors, dates, due diligence, exit and recovery, and non-IT outsourcing with cyber exposure; every change is in its history', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd', services: 'Hosting and backups', isAffiliate: false, appIds: [crm]});
    const affiliate = await addProvider({legalName: 'Harbour Group Services Ltd', services: 'Payroll processing', isAffiliate: true});
    const fields = {
      service: 'Cloud hosting of the client portal',
      materiality: MATERIALITY.material,
      materialityRationale: 'Client data and a critical service',
      criticality: 'critical',
      ownerId,
      serviceCountries: ['us', 'KY', 'US'],
      dataLocations: ['IE'],
      subcontractors: 'Contoso Data Centres',
      startOn: '2026-01-01',
      endOn: '2028-12-31',
      status: ARRANGEMENT_STATUS.proposed,
      exitPlan: 'Move to the standby region within 30 days',
      recoveryCommitments: 'RTO 4 hours, RPO 1 hour',
      contractUrl: 'https://contracts.example.test/northwind',
    };
    const arrangement = await addArrangement(provider.id, fields);
    const {ownerId: owner, ...recorded} = fields;
    // [99] Due diligence is recorded through its checklist and review, not with the arrangement: until then it is a gap.
    expect(arrangement).toMatchObject({...recorded, owner: {id: owner, name: 'Priya Natarajan'}, serviceCountries: ['KY', 'US'], dueDiligenceStatus: null, gaps: [ARRANGEMENT_GAP.dueDiligenceMissing]});
    const nonIt = await addArrangement(affiliate.id, {service: 'Payroll bureau', isNonIt: true, hasCyberExposure: true});
    expect(nonIt).toMatchObject({isNonIt: true, hasCyberExposure: true, materiality: null});

    // Material → not material: the earlier decision stays in the history, field by field; a note is named, not quoted.
    const changes = {materiality: MATERIALITY.notMaterial, materialityRationale: 'Reassessed: no client data', criticality: ARRANGEMENT_CRITICALITY.high, ownerId: null};
    expect((await as('contributor', 'PATCH', `${base()}/arrangements/${arrangement.id}`, changes)).status).toBe(200);
    expect((await as('contributor', 'PATCH', `${base()}/providers/${provider.id}`, {services: 'Hosting, backups and email', isAffiliate: true})).status).toBe(200);
    const detail = (await as('auditor', 'GET', `${base()}/providers/${provider.id}`)).body.provider;
    expect(detail).toMatchObject({legalName: 'Northwind Cloud Ltd', isAffiliate: true, apps: [{id: crm, name: 'Harbour CRM'}]});
    expect(await historyOf(provider.id)).toEqual([
      [AUDIT_ACTION.providerChanged, 'services', null, null],
      [AUDIT_ACTION.providerChanged, 'isAffiliate', 'false', 'true'],
      [AUDIT_ACTION.arrangementChanged, 'materialityRationale', null, null],
      [AUDIT_ACTION.arrangementChanged, 'ownerId', ownerId, null],
      [AUDIT_ACTION.arrangementChanged, 'criticality', 'critical', ARRANGEMENT_CRITICALITY.high],
      [AUDIT_ACTION.arrangementChanged, 'materiality', MATERIALITY.material, MATERIALITY.notMaterial],
      [AUDIT_ACTION.arrangementAdded, null, null, null],
      [AUDIT_ACTION.providerAppLinked, null, null, crm],
      [AUDIT_ACTION.providerAdded, null, null, null],
    ]);
    // A person by id, never by name or email, and no note's text: no personal data in any audit event.
    expect(JSON.stringify(await t.db.select().from(auditEvents))).not.toMatch(/Priya|priya@example\.test|Reassessed/);
    // Kept out of the register's activity, which every member reads.
    expect(JSON.stringify((await as('noRole', 'GET', '/api/audit-events')).body)).not.toContain(provider.id);
  });

  it('T03: two apps sharing a provider appear in one provider record and in the concentration report', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd', appIds: [crm]});
    expect((await as('contributor', 'POST', `${base()}/providers/${provider.id}/apps`, {appIds: [payroll, crm]})).body.provider.apps.map((app: {name: string}) => app.name)).toEqual(['Harbour CRM', 'Payroll Portal']);
    // A second record for the same outside party, however it is written, is refused.
    expect((await as('contributor', 'POST', `${base()}/providers`, {legalName: 'NORTHWIND CLOUD LTD'})).status).toBe(400);
    await addArrangement(provider.id, {service: 'Hosting', serviceCountries: ['US']});
    const {providers, concentration} = await register();
    expect(providers).toHaveLength(1);
    expect(concentration.byProvider).toEqual([
      {provider: {id: provider.id, name: 'Northwind Cloud Ltd'}, arrangements: 1, material: 0, unknownMateriality: 1, apps: [{id: crm, name: 'Harbour CRM'}, {id: payroll, name: 'Payroll Portal'}]},
    ]);
    // A retired application no longer relies on it: not on the provider, in the concentration or in the export.
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${payroll}/archive`)).status).toBe(200);
    const after = await register();
    expect(after.providers[0].apps).toEqual([{id: crm, name: 'Harbour CRM'}]);
    expect(after.concentration.byProvider[0].apps).toEqual([{id: crm, name: 'Harbour CRM'}]);
    const [, row] = parseCsv((await as('auditor', 'GET', `${base()}/providers/export`)).body as string);
    expect(row[PROVIDER_CSV_COLUMNS.indexOf('linked_apps')]).toBe('Harbour CRM');
  });

  it('T03: a material arrangement missing a contract or due diligence shows a gap, and unknown materiality is a gap, not "not material"', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const unknown = await addArrangement(provider.id, {service: 'Backups'});
    expect(unknown.gaps).toEqual([ARRANGEMENT_GAP.materialityUnknown]);
    const material = await addArrangement(provider.id, {...COMPLETE_MATERIAL, service: 'Hosting', contractUrl: null});
    expect(material.gaps).toEqual([ARRANGEMENT_GAP.contractMissing, ARRANGEMENT_GAP.dueDiligenceMissing]);
    expect((await as('contributor', 'PATCH', `${base()}/arrangements/${material.id}`, {contractUrl: 'https://contracts.example.test/hosting'})).status).toBe(200);
    expect((await completeDueDiligence(material.id)).gaps).toEqual([]);
    // On a material one, what is not known yet is a gap too: criticality, countries, data locations, an exit plan, an owner.
    const unknowns = await completeDueDiligence(
      (await addArrangement(provider.id, {service: 'Email', materiality: MATERIALITY.material, materialityRationale: 'Client mail', contractUrl: 'https://contracts.example.test/email', ownerId: null})).id,
    );
    expect(unknowns.gaps).toEqual([
      ARRANGEMENT_GAP.criticalityUnknown,
      ARRANGEMENT_GAP.serviceCountriesUnknown,
      ARRANGEMENT_GAP.dataLocationsUnknown,
      ARRANGEMENT_GAP.exitPlanMissing,
      ARRANGEMENT_GAP.ownerMissing,
    ]);
    const notMaterial = await addArrangement(provider.id, {service: 'Office plants', materiality: MATERIALITY.notMaterial});
    expect(notMaterial.gaps).toEqual([ARRANGEMENT_GAP.rationaleMissing]);
  });

  it('T03, [98]: an agreement recorded on Contracts that covers a material arrangement is its contract, so "No contract" clears; one it does not cover keeps the gap, and taking it off the agreement brings the gap back', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const hosting = await addArrangement(provider.id, {...COMPLETE_MATERIAL, service: 'Hosting', contractUrl: null});
    const backups = await addArrangement(provider.id, {...COMPLETE_MATERIAL, service: 'Backups', contractUrl: null});
    const gapsOf = async (arrangementId: string) => (await register()).providers[0].arrangements.find((row: {id: string}) => row.id === arrangementId).gaps;
    const noContract = [ARRANGEMENT_GAP.contractMissing, ARRANGEMENT_GAP.dueDiligenceMissing];
    expect(await gapsOf(hosting.id)).toEqual(noContract);

    const added = await as('contributor', 'POST', `${base()}/agreements`, {providerId: provider.id, title: 'Northwind master services agreement', arrangementIds: [hosting.id]});
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(await gapsOf(hosting.id)).toEqual([ARRANGEMENT_GAP.dueDiligenceMissing]);
    expect(await gapsOf(backups.id)).toEqual(noContract);

    expect((await as('contributor', 'PATCH', `${base()}/agreements/${added.body.agreement.id}`, {arrangementIds: []})).status).toBe(200);
    expect(await gapsOf(hosting.id)).toEqual(noContract);
  });

  it('T03: termination keeps the arrangement and its history and asks for exit and data-return evidence', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const arrangement = await addArrangement(provider.id, {...COMPLETE_MATERIAL, service: 'Hosting', startOn: '2026-01-01'});
    const terminate = (body: Record<string, unknown>) => as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/terminate`, body);
    // Never in the future, never before the start.
    expect((await terminate({terminatedOn: '2099-06-30'})).status).toBe(400);
    expect((await terminate({terminatedOn: '2025-12-31'})).status).toBe(400);
    const terminated = await terminate({terminatedOn: '2026-11-30'});
    expect(terminated.body.arrangement).toMatchObject({status: ARRANGEMENT_STATUS.terminated, terminatedOn: '2026-11-30', gaps: [ARRANGEMENT_GAP.exitEvidenceMissing, ARRANGEMENT_GAP.dataReturnEvidenceMissing]});
    // Terminating again is refused, and so is reopening; the free-text evidence can still be recorded. [104] Terminating
    // added the exit tasks, and from then on they decide both gaps: only a person completing them with evidence closes
    // them (cima-continuity.test.ts, "two records of one exit").
    expect((await terminate({terminatedOn: '2026-12-01'})).status).toBe(400);
    expect((await as('contributor', 'PATCH', `${base()}/arrangements/${arrangement.id}`, {status: ARRANGEMENT_STATUS.active})).status).toBe(400);
    const evidenced = await as('contributor', 'PATCH', `${base()}/arrangements/${arrangement.id}`, {exitEvidence: 'Exit checklist signed 2026-12-02', dataReturnEvidence: 'Deletion certificate DC-1182'});
    expect(evidenced.body.arrangement).toMatchObject({status: ARRANGEMENT_STATUS.terminated, gaps: [ARRANGEMENT_GAP.exitEvidenceMissing, ARRANGEMENT_GAP.dataReturnEvidenceMissing]});
    expect(await historyOf(provider.id)).toEqual([
      [AUDIT_ACTION.arrangementChanged, 'exitEvidence, dataReturnEvidence', null, null],
      [AUDIT_ACTION.arrangementTerminated, null, ARRANGEMENT_STATUS.proposed, '2026-11-30'],
      [AUDIT_ACTION.arrangementAdded, null, null, null],
      [AUDIT_ACTION.providerAdded, null, null, null],
    ]);
    expect(await t.db.select({id: cimaArrangements.id}).from(cimaArrangements)).toEqual([{id: arrangement.id}]);
    // Evidence given when terminating is named in the history, never quoted.
    const second = await addArrangement(provider.id, {service: 'Backups'});
    await as('contributor', 'POST', `${base()}/arrangements/${second.id}/terminate`, {exitEvidence: 'Exit checklist EX-1', dataReturnEvidence: 'Certificate DC-2'});
    expect((await historyOf(provider.id))[0]).toEqual([AUDIT_ACTION.arrangementTerminated, 'exitEvidence, dataReturnEvidence', ARRANGEMENT_STATUS.proposed, expect.any(String)]);
  });

  it('T03, S03: the export holds every in-scope (not terminated) arrangement, the set the concentration counts, flags unknown materiality, and keeps formulas from running', async () => {
    const provider = await addProvider({legalName: '=HYPERLINK("http://evil.example.test")', appIds: [crm]});
    await addArrangement(provider.id, {service: 'Hosting', materiality: MATERIALITY.material, materialityRationale: 'Client data', contractUrl: 'https://contracts.example.test/hosting', ownerId});
    await addArrangement(provider.id, {service: 'Backups', ownerId: null});
    await addArrangement(provider.id, {service: 'Planned email', status: ARRANGEMENT_STATUS.proposed});
    const ended = await addArrangement(provider.id, {service: 'Old archive'});
    await as('contributor', 'POST', `${base()}/arrangements/${ended.id}/terminate`, {});
    const csv = await as('auditor', 'GET', `${base()}/providers/export`);
    expect(csv.status).toBe(200);
    const [header, ...rows] = parseCsv(csv.body);
    expect(header).toEqual([...PROVIDER_CSV_COLUMNS]);
    const column = (name: (typeof PROVIDER_CSV_COLUMNS)[number]) => rows.map((row) => row[PROVIDER_CSV_COLUMNS.indexOf(name)]);
    expect(column('service')).toEqual(['Backups', 'Hosting', 'Planned email']);
    expect(column('status')).toEqual([ARRANGEMENT_STATUS.proposed, ARRANGEMENT_STATUS.proposed, ARRANGEMENT_STATUS.proposed]);
    expect((await register()).concentration.byProvider[0].arrangements).toBe(rows.length);
    expect(column('materiality')).toEqual(['unknown', MATERIALITY.material, 'unknown']);
    expect(column('gaps')[0]).toBe(ARRANGEMENT_GAP.materialityUnknown);
    expect(column('gaps')[1].split(' ')).toEqual([
      ARRANGEMENT_GAP.dueDiligenceMissing,
      ARRANGEMENT_GAP.criticalityUnknown,
      ARRANGEMENT_GAP.serviceCountriesUnknown,
      ARRANGEMENT_GAP.dataLocationsUnknown,
      ARRANGEMENT_GAP.exitPlanMissing,
    ]);
    expect(column('provider')[0].startsWith("'=")).toBe(true);
    expect(column('accountable_owner')).toEqual(['', 'Priya Natarajan', 'Priya Natarajan']);
    expect(csv.body).not.toContain('priya@example.test');
  });

  it('AC3: the concentration view groups open arrangements by provider and by jurisdiction', async () => {
    const northwind = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const tailspin = await addProvider({legalName: 'Tailspin Payroll Ltd'});
    await addProvider({legalName: 'Contoso Facilities Ltd'});
    await addArrangement(northwind.id, {service: 'Hosting', materiality: MATERIALITY.material, serviceCountries: ['US'], dataLocations: ['IE']});
    await addArrangement(northwind.id, {service: 'Backups', dataLocations: ['IE']});
    await addArrangement(tailspin.id, {service: 'Payroll', serviceCountries: ['KY'], dataLocations: ['KY']});
    const ended = await addArrangement(tailspin.id, {service: 'Old payroll', serviceCountries: ['GB']});
    await addArrangement(tailspin.id, {service: 'Payslip printing', materiality: MATERIALITY.material});
    await as('contributor', 'POST', `${base()}/arrangements/${ended.id}/terminate`, {});
    const {concentration} = await register();
    expect(concentration.byProvider.map((row: {provider: {name: string}; arrangements: number; material: number}) => [row.provider.name, row.arrangements, row.material])).toEqual([
      ['Northwind Cloud Ltd', 2, 1],
      ['Tailspin Payroll Ltd', 2, 1],
      // A provider with nothing open yet is still listed, last, so it can be opened and given an arrangement.
      ['Contoso Facilities Ltd', 0, 0],
    ]);
    expect(concentration.byJurisdiction.map((row: {countryCode: string; providers: {name: string}[]; arrangements: number}) => [row.countryCode, row.providers.map((p) => p.name), row.arrangements])).toEqual([
      ['IE', ['Northwind Cloud Ltd'], 2],
      ['KY', ['Tailspin Payroll Ltd'], 1],
      ['US', ['Northwind Cloud Ltd'], 1],
      // An open arrangement with no country recorded is an unknown location, last; never left out.
      [null, ['Tailspin Payroll Ltd'], 1],
    ]);
  });

  it('AC4: the register’s suppliers and hosting providers are offered as suggestions; nothing is overwritten and each link is a person’s confirmation', async () => {
    const before = await register();
    expect(before.suggestions).toEqual([
      {name: 'Northwind Cloud Ltd', sources: [PROVIDER_SUGGESTION_SOURCE.vendor, PROVIDER_SUGGESTION_SOURCE.hosting], providerId: null, apps: [{id: crm, name: 'Harbour CRM'}, {id: payroll, name: 'Payroll Portal'}]},
    ]);
    expect(await t.db.select().from(cimaProviderApps)).toEqual([]);
    // Confirming one app makes the provider; the other is still offered for it, now with its id.
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd', appIds: [crm]});
    expect((await register()).suggestions).toEqual([{name: 'Northwind Cloud Ltd', sources: [PROVIDER_SUGGESTION_SOURCE.vendor, PROVIDER_SUGGESTION_SOURCE.hosting], providerId: provider.id, apps: [{id: payroll, name: 'Payroll Portal'}]}]);
    await as('contributor', 'POST', `${base()}/providers/${provider.id}/apps`, {appIds: [payroll]});
    expect((await register()).suggestions).toEqual([]);
    // The register's own text is untouched.
    expect((await t.db.select({vendor: apps.vendor}).from(apps).where(eq(apps.id, crm)))[0].vendor).toBe('Northwind Cloud Ltd');
    expect((await t.db.select({provider: appHosting.provider}).from(appHosting))[0].provider).toBe('northwind cloud ltd');
    // The same party written another way (case, spaces, a trailing full stop) is offered as that provider, not a new one.
    const board = (await callApi(tokens.admin, 'POST', '/api/apps', {body: {name: 'Board Portal', kind: APP_KIND.saas, ownerId, vendor: 'Northwind  cloud Ltd.'}})).body.app.id;
    const [variant, ...others] = (await register()).suggestions;
    expect(others).toEqual([]);
    expect(variant).toMatchObject({providerId: provider.id, apps: [{id: board, name: 'Board Portal'}]});
  });

  it("S01: workspace B's Admin and a member without a role reach nothing of the entity's providers on any route, even with real ids", async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd', appIds: [crm]});
    const arrangement = await addArrangement(provider.id, {service: 'Hosting'});
    const pathFor = (template: string) => template.replace('{id}', entity).replace('{providerId}', provider.id).replace('{arrangementId}', arrangement.id);
    const snapshot = async () => [await t.db.select().from(cimaProviders), await t.db.select().from(cimaArrangements), await t.db.select().from(cimaProviderApps)];
    const before = await snapshot();
    const answered: string[] = [];
    for (const who of ['otherAdmin', 'noRole'] as const) {
      for (const template of PROVIDER_TEMPLATES) {
        for (const method of methodsOf(template)) {
          const call = await as(who, method, pathFor(template), method === 'GET' ? undefined : {legalName: 'Guessed Ltd', service: 'Guessed', appIds: [crm]});
          const text = JSON.stringify(call.body ?? '');
          if (call.status !== 404 || text.includes('Northwind') || text.includes(provider.id)) answered.push(`${who} ${method} ${template} → ${call.status}`);
        }
      }
    }
    expect(answered).toEqual([]);
    expect(await snapshot()).toEqual(before);
    // A provider of one entity cannot be reached through another entity's path, even by a tenant admin.
    const cedar = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Mutual Fund', licenceType: LICENCE_TYPE.mutualFund}})).body.entity.id;
    expect((await callApi(tokens.admin, 'GET', `/api/cima/entities/${cedar}/providers/${provider.id}`)).status).toBe(404);
    expect((await callApi(tokens.admin, 'PATCH', `/api/cima/entities/${cedar}/arrangements/${arrangement.id}`, {body: {service: 'Moved'}})).status).toBe(404);
    expect((await callApi(tokens.admin, 'GET', `/api/cima/entities/${cedar}/providers`)).body.providers).toEqual([]);
  });

  it('S02: a read-only auditor and an independent reviewer read the register but are refused every change; a contributor records', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const arrangement = await addArrangement(provider.id, {service: 'Hosting'});
    const pathFor = (template: string) => template.replace('{id}', entity).replace('{providerId}', provider.id).replace('{arrangementId}', arrangement.id);
    // [99] An independent reviewer may approve: marking due diligence reviewed and approving an exception (cima-risks.test.ts).
    const isApproval = (template: string) => template.endsWith('/review') || template.endsWith('/approve');
    const answered: string[] = [];
    for (const who of ['auditor', 'reviewer'] as const) {
      for (const template of PROVIDER_TEMPLATES.filter((template) => who === 'auditor' || !isApproval(template))) {
        for (const method of methodsOf(template)) {
          const call = await as(who, method, pathFor(template), method === 'GET' ? undefined : {service: 'Changed', appIds: [crm]});
          if ((method === 'GET') !== (call.status === 200) || (method !== 'GET' && call.status !== 403)) answered.push(`${who} ${method} ${template} → ${call.status}`);
        }
      }
    }
    expect(answered).toEqual([]);
    expect((await t.db.select({service: cimaArrangements.service}).from(cimaArrangements))[0].service).toBe('Hosting');
  });

  it('an archived entity keeps its providers readable and refuses every change', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    await callApi(tokens.admin, 'POST', `${base()}/archive`);
    expect((await as('contributor', 'POST', `${base()}/providers/${provider.id}/arrangements`, {service: 'Hosting'})).status).toBe(400);
    expect((await as('admin', 'PATCH', `${base()}/providers/${provider.id}`, {services: 'Changed'})).status).toBe(400);
    expect((await register()).providers).toHaveLength(1);
  });

  it('an arrangement refuses an end before its start, a country that is not an ISO country, and an owner who is not an active person; an owner who has since left is kept when sent back', async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const url = `${base()}/providers/${provider.id}/arrangements`;
    expect((await as('contributor', 'POST', url, {service: 'Hosting', startOn: '2026-06-01', endOn: '2026-05-31'})).status).toBe(400);
    expect((await as('contributor', 'POST', url, {service: 'Hosting', dataLocations: ['Cayman']})).status).toBe(400);
    // Two letters that name no country (the pickers' ISO 3166-1 list) are refused too.
    expect((await as('contributor', 'POST', url, {service: 'Hosting', serviceCountries: ['JJ']})).status).toBe(400);
    expect((await as('contributor', 'POST', url, {service: 'Hosting', dataLocations: ['ZZ']})).status).toBe(400);
    expect((await as('contributor', 'POST', url, {service: 'Hosting', ownerId: newId()})).status).toBe(400);
    const arrangement = await addArrangement(provider.id, {service: 'Hosting', ownerId, startOn: '2026-06-01', endOn: '2026-06-01'});
    await updatePerson(t.db, workspaceA, ownerId, {status: PERSON_STATUS.left, leftOn: '2026-11-30'});
    const kept = await as('contributor', 'PATCH', `${base()}/arrangements/${arrangement.id}`, {ownerId, exitPlan: 'Standby region'});
    expect(kept.body.arrangement).toMatchObject({owner: {id: ownerId}, exitPlan: 'Standby region'});
    expect((await as('contributor', 'POST', url, {service: 'Email', ownerId})).status).toBe(400);
  });

  it("personal data: an accountable owner is named only by name; once their personal data is removed no arrangement, export or history holds it, and the arrangement has no accountable owner", async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const leaverId = (await createPerson(t.db, workspaceA, {name: 'Dana Whitfield', email: 'dana@example.test'})).id;
    const arrangement = await completeDueDiligence((await addArrangement(provider.id, {...COMPLETE_MATERIAL, service: 'Hosting', ownerId: leaverId})).id);
    expect(arrangement.gaps).toEqual([]);
    await removePersonalData(t.db, workspaceA, leaverId, SYSTEM_ACTOR);
    // Someone whose personal data was removed is no accountable owner ([41]).
    expect((await register()).providers[0].arrangements[0].gaps).toEqual([ARRANGEMENT_GAP.ownerMissing]);
    const detail = JSON.stringify((await as('auditor', 'GET', `${base()}/providers/${provider.id}`)).body);
    const csv = (await as('auditor', 'GET', `${base()}/providers/export`)).body as string;
    for (const text of [detail, csv, JSON.stringify(await t.db.select().from(auditEvents))]) {
      expect(text).not.toMatch(/Dana|dana@example\.test/);
    }
    expect(detail).toContain(leaverId);
  });

  it('removing demo data succeeds when a demo person owns a real arrangement: the arrangement stays, with no owner, and shows that as a gap', async () => {
    // Demo data goes into an empty register, so clear the fixtures' apps, people and [107] legal entity first.
    await t.db.delete(legalEntities).where(eq(legalEntities.workspaceId, workspaceA));
    await t.db.delete(apps).where(eq(apps.workspaceId, workspaceA));
    await t.db.delete(people).where(eq(people.workspaceId, workspaceA));
    await loadDemoData(t.db, workspaceA, '2026-11-29');
    const [demoPerson] = await t.db.select({id: people.id}).from(people).where(eq(people.workspaceId, workspaceA)).limit(1);
    // Before [107] a real entity could be added beside demo data, so UAT can hold one: add it as then, with the demo flag
    // cleared for that one step ([107] refuses it now).
    const [{demoLoadedAt}] = await t.db.select({demoLoadedAt: workspaces.demoLoadedAt}).from(workspaces).where(eq(workspaces.id, workspaceA));
    await t.db.update(workspaces).set({demoLoadedAt: null}).where(eq(workspaces.id, workspaceA));
    const real = await createLegalEntity(t.db, workspaceA, {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices}, SYSTEM_ACTOR, null);
    await t.db.update(workspaces).set({demoLoadedAt}).where(eq(workspaces.id, workspaceA));
    const tenantAdmin = {userId: null, isTenantAdmin: true};
    const provider = await createProvider(t.db, workspaceA, real.id, {legalName: 'Northwind Cloud Ltd'}, SYSTEM_ACTOR, tenantAdmin);
    const arrangement = await createArrangement(t.db, workspaceA, real.id, provider.id, {...COMPLETE_MATERIAL, service: 'Hosting', ownerId: demoPerson.id}, SYSTEM_ACTOR, tenantAdmin);
    expect(arrangement.gaps).not.toContain(ARRANGEMENT_GAP.ownerMissing);

    const {removed} = await removeDemoData(t.db, workspaceA);
    expect(removed.people).toBeGreaterThan(0);
    const [kept] = (await providerRegister(t.db, workspaceA, real.id)).providers[0].arrangements;
    expect(kept).toMatchObject({id: arrangement.id, service: 'Hosting', owner: null});
    expect(kept.gaps).toContain(ARRANGEMENT_GAP.ownerMissing);
    expect(await t.db.select({ownerId: cimaArrangements.ownerId, workspaceId: cimaArrangements.workspaceId}).from(cimaArrangements)).toEqual([{ownerId: null, workspaceId: workspaceA}]);
  });

  it('removing demo data succeeds when a demo person owns an arrangement: [107] demo data loads only into a workspace with no legal entity, so the arrangement is on a demo entity and goes with it', async () => {
    // Demo data goes into an empty register, so clear the fixtures' apps, people and [107] legal entity first.
    await t.db.delete(legalEntities).where(eq(legalEntities.workspaceId, workspaceA));
    await t.db.delete(apps).where(eq(apps.workspaceId, workspaceA));
    await t.db.delete(people).where(eq(people.workspaceId, workspaceA));
    await loadDemoData(t.db, workspaceA, '2026-11-29');
    const [demoPerson] = await t.db.select({id: people.id}).from(people).where(eq(people.workspaceId, workspaceA)).limit(1);
    const [demoEntity] = await t.db.select({id: legalEntities.id}).from(legalEntities).where(eq(legalEntities.workspaceId, workspaceA)).limit(1);
    const tenantAdmin = {userId: null, isTenantAdmin: true};
    const provider = await createProvider(t.db, workspaceA, demoEntity.id, {legalName: 'Northwind Cloud Ltd'}, SYSTEM_ACTOR, tenantAdmin);
    const arrangement = await createArrangement(t.db, workspaceA, demoEntity.id, provider.id, {...COMPLETE_MATERIAL, service: 'Hosting', ownerId: demoPerson.id}, SYSTEM_ACTOR, tenantAdmin);

    const {removed} = await removeDemoData(t.db, workspaceA);
    expect(removed.people).toBeGreaterThan(0);
    expect(removed.legalEntities).toBeGreaterThan(0);
    expect(await t.db.select({id: cimaArrangements.id}).from(cimaArrangements).where(eq(cimaArrangements.id, arrangement.id))).toEqual([]);
  });

  it("a leaver's open arrangements show in their footprint for hand-over, only to someone who may read the entity", async () => {
    const provider = await addProvider({legalName: 'Northwind Cloud Ltd'});
    const arrangement = await addArrangement(provider.id, {service: 'Hosting'});
    const ended = await addArrangement(provider.id, {service: 'Old archive'});
    await as('contributor', 'POST', `${base()}/arrangements/${ended.id}/terminate`, {});
    await updatePerson(t.db, workspaceA, ownerId, {status: PERSON_STATUS.left, leftOn: '2026-11-30'});
    const ref = {id: arrangement.id, entityId: entity, providerId: provider.id, providerName: 'Northwind Cloud Ltd', service: 'Hosting'};
    expect((await as('admin', 'GET', `/api/people/${ownerId}/footprint`)).body.footprint.arrangements).toEqual([ref]);
    expect((await as('auditor', 'GET', `/api/people/${ownerId}/footprint`)).body.footprint.arrangements).toEqual([ref]);
    expect((await as('admin', 'GET', '/api/leavers')).body.leavers).toMatchObject([{id: ownerId, arrangements: 1}]);
    // S01: a member without a role on the entity sees nothing of it.
    expect((await as('noRole', 'GET', `/api/people/${ownerId}/footprint`)).body.footprint.arrangements).toEqual([]);
    expect((await personFootprint(t.db, workspaceA, ownerId)).arrangements).toEqual([]);
    expect((await listLeavers(t.db, workspaceA)).find((leaver) => leaver.id === ownerId)?.arrangements).toBe(0);
  });

  it('the Providers tab shows the register to someone with a role and is the 404 page to anyone else', async () => {
    await addProvider({legalName: 'Northwind Cloud Ltd', appIds: [crm]});
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    const params = Promise.resolve({entityId: entity});
    cookieToken = tokens.auditor;
    const page = await CimaProvidersPage({params});
    expect(page.props.register.providers.map((provider: {legalName: string}) => provider.legalName)).toEqual(['Northwind Cloud Ltd']);
    expect(page.props.mayRecord).toBe(false);
    cookieToken = tokens.contributor;
    expect((await CimaProvidersPage({params})).props.mayRecord).toBe(true);
    cookieToken = tokens.noRole;
    await expect(CimaProvidersPage({params})).rejects.toThrow(NOT_FOUND_PAGE);
  });
});
