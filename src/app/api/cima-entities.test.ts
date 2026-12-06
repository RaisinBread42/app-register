import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaPage from '@/app/(register)/governance/cima/page';
import CimaEntityLayout from '@/app/(register)/governance/cima/[entityId]/layout';
import CimaEntitySettingsPage from '@/app/(register)/governance/cima/[entityId]/settings/page';
import * as entityRoute from '@/app/api/cima/entities/[id]/route';
import {
  API_HEADER,
  APPLICATIONS_REGISTER_SCOPES,
  AUDIT_ACTION,
  BEARER_PREFIX,
  ENTITY_ACTION,
  ENV,
  ENTITY_ROLE,
  ENTITY_ROLES,
  JSON_CONTENT_TYPE,
  LICENCE_TYPE,
  MEMBER_ROLE,
  PERSON_STATUS,
  SESSION_TOKEN_PREFIX,
  mayOnEntity,
  type EntityAction,
  type EntityRole,
} from '@/lib/constants';
import {callApi, fetchFromRoutes, ROUTES, type ApiCall} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, legalEntities, legalEntityRoles, userSessions, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createPerson, updatePerson} from '@/lib/services/people';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {exportWorkspace} from '@/lib/services/workspace-export';
import {readStoredZip} from '@/lib/zip';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
/** The pages send the token from the session cookie; here the "cookie" carries the signed-in test user's token. */
let cookieToken = '';
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: cookieToken}), set: vi.fn(), delete: vi.fn()})}));

/** [93] CIMA legal entities and entity roles through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
/** What Next's notFound() throws: the page answers with the 404 page. */
const NOT_FOUND_PAGE = 'NEXT_HTTP_ERROR_FALLBACK;404';
const PASSWORD = 'a long enough password';
const CIMA_PREFIX = '/api/cima/';
const CIMA_TEMPLATES = Object.keys(ROUTES).filter((template) => template.startsWith(CIMA_PREFIX));
const WRITES = ['POST', 'PATCH', 'DELETE'] as const;
const methodsOf = (template: string) => (['GET', ...WRITES] as const).filter((method) => typeof ROUTES[template][method] === 'function');
/**
 * The entity action each CIMA write requires, fixed here so a route that declares the wrong one fails S02. null: no
 * entity role may make it (a tenant admin's write). A new CIMA write route must be added to this table.
 */
const REQUIRED_ACTION: Record<string, EntityAction | null> = {
  'POST /api/cima/entities': null,
  'PATCH /api/cima/entities/{id}': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/archive': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/roles': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/roles/{roleId}/remove': ENTITY_ACTION.manage,
  // [96] Assets: a contributor records them.
  'POST /api/cima/entities/{id}/assets': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/assets/import': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/assets/import/dry-run': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/assets/{assetId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/assets/{assetId}/remove': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/assets/{assetId}/evidence': ENTITY_ACTION.record,
  // [97] Providers and outsourcing arrangements: a contributor records them.
  'POST /api/cima/entities/{id}/providers': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/providers/{providerId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/providers/{providerId}/apps': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/providers/{providerId}/arrangements': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/arrangements/{arrangementId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/arrangements/{arrangementId}/terminate': ENTITY_ACTION.record,
  // [94] Controls: a contributor records applicability, a reviewer approves a rationale, the compliance owner manages packs.
  'POST /api/cima/entities/{id}/packs': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/packs/{packId}/review': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/packs/{packId}/publish': ENTITY_ACTION.manage,
  'PATCH /api/cima/entities/{id}/controls/{controlId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/controls/{controlId}/approve': ENTITY_ACTION.approve,
  // [100] Incidents: a contributor records them and their notifications; closing and approving a notification are approvals.
  'POST /api/cima/entities/{id}/incidents': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/incidents/{incidentId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/incidents/{incidentId}/chronology': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/incidents/{incidentId}/corrections': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/incidents/{incidentId}/close': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/incidents/{incidentId}/notifications': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/approve': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/sent': ENTITY_ACTION.record,
  // [95] Evidence and findings: a contributor records them; a review and closing a finding are approvals; legal hold,
  // deleting files and retention are the compliance owner's. A download link only needs read access.
  'POST /api/cima/entities/{id}/evidence': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/evidence/{evidenceId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/evidence/{evidenceId}/versions': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/evidence/{evidenceId}/review': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/evidence/{evidenceId}/archive': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/evidence/{evidenceId}/legal-hold': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/evidence/{evidenceId}/delete-files': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/evidence/{evidenceId}/download-links': ENTITY_ACTION.read,
  'POST /api/cima/entities/{id}/evidence-scans': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/evidence-retention': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/findings': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/findings/{findingId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/findings/{findingId}/retests': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/findings/{findingId}/close': ENTITY_ACTION.approve,
  // [99] Risks and due diligence: a contributor records them; approving and marking reviewed are approvals; the compliance owner sets the policy.
  'POST /api/cima/entities/{id}/risks': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/risks/{riskId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/risks/{riskId}/approve': ENTITY_ACTION.approve,
  'PATCH /api/cima/entities/{id}/risk-policy': ENTITY_ACTION.manage,
  'PATCH /api/cima/entities/{id}/arrangements/{arrangementId}/due-diligence': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/arrangements/{arrangementId}/due-diligence/review': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/arrangements/{arrangementId}/exceptions': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/arrangements/{arrangementId}/exceptions/{exceptionId}/approve': ENTITY_ACTION.approve,
  // [98] Contracts: a contributor records agreements, clauses and obligations, a reviewer approves a clause, the compliance owner sets the reminders.
  'POST /api/cima/entities/{id}/agreements': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/agreements/{agreementId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/agreements/{agreementId}/versions': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/agreements/{agreementId}/obligations': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/clauses/{clauseId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/clauses/{clauseId}/approve': ENTITY_ACTION.approve,
  'PATCH /api/cima/entities/{id}/obligations/{obligationId}': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/contract-reminders': ENTITY_ACTION.manage,
  // [101] Assessments and the board: a contributor starts, attests and submits an assessment and records board decisions
  // and actions; approving or returning an assessment and verifying an action are approvals; the schedule is the compliance owner's.
  'POST /api/cima/entities/{id}/assessment-schedule': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/assessments': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/assessments/{assessmentId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/assessments/{assessmentId}/attestations': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/assessments/{assessmentId}/submit': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/assessments/{assessmentId}/return': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/assessments/{assessmentId}/approve': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/board-decisions': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/board-decisions/{decisionId}/actions': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/board-actions/{actionId}/complete': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/board-actions/{actionId}/verify': ENTITY_ACTION.approve,
  // [103] Technical security evidence: a contributor sets up tasks and imports outside results; approving a policy cadence is an approval.
  'POST /api/cima/entities/{id}/security/tasks': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/security/tasks/{taskId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/security/tasks/{taskId}/approve': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/security/results/import/dry-run': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/security/results/import': ENTITY_ACTION.record,
  // [104] Continuity: a contributor records plans, exercises and their results, and exit tasks.
  'POST /api/cima/entities/{id}/continuity-plans': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/continuity-plans/{planId}': ENTITY_ACTION.record,
  'PATCH /api/cima/entities/{id}/continuity-plans/{planId}/providers/{providerId}': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/continuity-plans/{planId}/exercises': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/exercises/{exerciseId}/result': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/arrangements/{arrangementId}/exit-tasks': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/exit-tasks/{taskId}/complete': ENTITY_ACTION.record,
  // [102] The calendar: its reminder offsets and retrying a failed reminder are the compliance owner's.
  'PATCH /api/cima/entities/{id}/calendar/reminders': ENTITY_ACTION.manage,
  'POST /api/cima/entities/{id}/calendar/deliveries/{deliveryId}/retry': ENTITY_ACTION.manage,
  // [106] Reports: a contributor generates a snapshot, a reviewer approves it, anyone with a role asks for a download link.
  'POST /api/cima/entities/{id}/report-snapshots': ENTITY_ACTION.record,
  'POST /api/cima/entities/{id}/report-snapshots/{snapshotId}/approve': ENTITY_ACTION.approve,
  'POST /api/cima/entities/{id}/report-links': ENTITY_ACTION.read,
};

type Holder = 'owner' | 'contributor' | 'reviewer' | 'auditor';
const HOLDERS: [Holder, EntityRole, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor'],
  ['reviewer', ENTITY_ROLE.independentReviewer, 'Ivy Reviewer'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor'],
];

describe('[93] CIMA legal entities and entity roles API', () => {
  let workspaceA: string;
  let adminId: string;
  let tokens: Record<Holder | 'admin' | 'noRole' | 'otherAdmin', string>;
  let userIds: Record<Holder | 'noRole', string>;
  let harbour: {id: string; roleIds: Record<Holder, string>};
  let cedar: string;
  let contactId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ({workspaceId: workspaceA, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
    const member = (name: string, email: string) => addUser(t.db, workspaceA, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    userIds = {
      owner: await member('Olive Owner', 'olive@example.test'),
      contributor: await member('Casey Contributor', 'casey@example.test'),
      reviewer: await member('Ivy Reviewer', 'ivy@example.test'),
      auditor: await member('Ada Auditor', 'ada@example.test'),
      noRole: await member('Noah Member', 'noah@example.test'),
    };
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {
      admin: await token('morgan@example.test'),
      owner: await token('olive@example.test'),
      contributor: await token('casey@example.test'),
      reviewer: await token('ivy@example.test'),
      auditor: await token('ada@example.test'),
      noRole: await token('noah@example.test'),
      otherAdmin: await token('blake@example.test'),
    };
    contactId = (await createPerson(t.db, workspaceA, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;

    // Harbour Trust: one person in each of the four roles. Cedar Fund: nobody holds a role on it.
    const made = await callApi(tokens.admin, 'POST', '/api/cima/entities', {
      body: {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, reportingContactIds: [contactId], complianceOwnerUserId: userIds.owner},
    });
    expect(made.status).toBe(201);
    const id = made.body.entity.id as string;
    const roleIds = {owner: (await callApi(tokens.admin, 'GET', `/api/cima/entities/${id}/roles`)).body.roles[0].id} as Record<Holder, string>;
    for (const [holder, role] of HOLDERS.slice(1)) {
      const granted = await callApi(tokens.admin, 'POST', `/api/cima/entities/${id}/roles`, {body: {userId: userIds[holder], role}});
      expect(granted.status).toBe(201);
      roleIds[holder] = granted.body.role.id;
    }
    harbour = {id, roleIds};
    cedar = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Mutual Fund', licenceType: LICENCE_TYPE.mutualFund}})).body.entity.id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /** A real path for a CIMA route template, filled with Harbour Trust's ids. */
  const pathFor = (template: string) => template.replace('{id}', harbour.id).replace('{roleId}', harbour.roleIds.contributor);
  /** A body that would be valid for the route, so a refusal is the role check and never a 400. */
  const bodyFor = (method: string, template: string) => {
    if (method === 'GET') return undefined;
    if (template.endsWith('/roles')) return {userId: userIds.noRole, role: ENTITY_ROLE.contributor};
    if (template === '/api/cima/entities') return {legalName: 'Guessed Fund Ltd', licenceType: LICENCE_TYPE.privateFund};
    return {governingBody: 'Changed by someone without the right'};
  };
  const snapshot = async () => ({
    entities: await t.db.select().from(legalEntities).orderBy(legalEntities.id),
    roles: await t.db.select().from(legalEntityRoles).orderBy(legalEntityRoles.id),
    events: (await t.db.select().from(auditEvents)).length,
  });
  /** How many times Harbour Trust's profile has been changed, by its audit events. */
  const profileChanges = async () =>
    (await t.db.select().from(auditEvents).where(and(eq(auditEvents.subjectId, harbour.id), eq(auditEvents.action, AUDIT_ACTION.entityChanged)))).length;

  it('AC2: each of the four entity roles reads the entity and sees its own role, a workspace Admin is tenant admin of every entity without a role, and a member without a role sees none', async () => {
    for (const [holder, role, name] of HOLDERS) {
      const listed = (await callApi(tokens[holder], 'GET', '/api/cima/entities')).body.entities;
      expect(listed.map((row: {legalName: string; myRole: string}) => [row.legalName, row.myRole]), name).toEqual([['Harbour Trust Ltd', role]]);
      expect((await callApi(tokens[holder], 'GET', `/api/cima/entities/${harbour.id}`)).status).toBe(200);
    }
    const roles = (await callApi(tokens.auditor, 'GET', `/api/cima/entities/${harbour.id}/roles`)).body.roles;
    expect(roles.map((row: {role: string; user: {name: string}}) => [row.role, row.user.name]).sort()).toEqual(HOLDERS.map(([, role, name]) => [role, name]).sort());
    expect([...ENTITY_ROLES].sort()).toEqual(HOLDERS.map(([, role]) => role).sort());

    const asAdmin = (await callApi(tokens.admin, 'GET', '/api/cima/entities')).body.entities;
    expect(asAdmin.map((row: {legalName: string; myRole: string | null}) => [row.legalName, row.myRole])).toEqual([
      ['Cedar Mutual Fund', null],
      ['Harbour Trust Ltd', null],
    ]);
    const entity = (await callApi(tokens.admin, 'GET', `/api/cima/entities/${harbour.id}`)).body.entity;
    expect(entity).toMatchObject({complianceOwners: [{id: userIds.owner, name: 'Olive Owner'}], reportingContacts: [{id: contactId, name: 'Priya Natarajan'}], timeZone: 'America/Cayman'});

    expect((await callApi(tokens.noRole, 'GET', '/api/cima/entities')).body.entities).toEqual([]);
    expect((await callApi(tokens.noRole, 'GET', `/api/cima/entities/${harbour.id}`)).status).toBe(404);
    // A removed role stops granting anything at once.
    expect((await callApi(tokens.admin, 'POST', `/api/cima/entities/${harbour.id}/roles/${harbour.roleIds.contributor}/remove`)).status).toBe(200);
    expect((await callApi(tokens.contributor, 'GET', `/api/cima/entities/${harbour.id}`)).status).toBe(404);
  });

  it("S01 (AC3): workspace B's Admin, or a member of A without a role, cannot list, read, change or export entity A's records on any CIMA route, with guessed ids", async () => {
    const before = await snapshot();
    const leaks: string[] = [];
    for (const caller of ['otherAdmin', 'noRole'] as const) {
      for (const template of CIMA_TEMPLATES) {
        for (const method of methodsOf(template)) {
          if (template === '/api/cima/entities' && method === 'POST') continue; // Adding one's own entity is not a reach into A.
          const call = await callApi(tokens[caller], method, pathFor(template), {body: bodyFor(method, template)});
          const text = JSON.stringify(call.body ?? '');
          const isLeak = [harbour.id, cedar, ...Object.values(harbour.roleIds), 'Harbour Trust', 'Priya'].some((value) => text.includes(value));
          if (isLeak || (call.status < 300 && template.includes('{'))) leaks.push(`${caller} ${method} ${template} → ${call.status}`);
        }
      }
      // Nor through the register's own audit trail, which every member reads.
      const events = JSON.stringify((await callApi(tokens[caller], 'GET', '/api/audit-events')).body);
      expect(events).not.toContain(harbour.id);
    }
    expect(leaks).toEqual([]);
    expect(await snapshot()).toEqual(before);
    // Export: a Member cannot export at all, and workspace B's export holds nothing of A's entities.
    expect((await callApi(tokens.noRole, 'GET', '/api/workspace/export')).status).toBe(403);
    const [workspaceB] = await t.db.select({id: workspaces.id}).from(workspaces).where(eq(workspaces.slug, 'fabrikam'));
    const exported = readStoredZip(await exportWorkspace(t.db, workspaceB.id, SYSTEM_ACTOR)).map((entry) => Buffer.from(entry.content).toString('utf8'));
    expect(exported.join('\n')).not.toContain(harbour.id);
    const exportedA = readStoredZip(await exportWorkspace(t.db, workspaceA, SYSTEM_ACTOR)).map((entry) => entry.name);
    expect(exportedA).toEqual(expect.arrayContaining(['legal_entities.csv', 'legal_entity_contacts.csv', 'legal_entity_roles.csv']));

    // Through the pages: the list holds none of A's entities, and the entity's frame and Settings tab are the 404 page.
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    const params = Promise.resolve({entityId: harbour.id});
    cookieToken = tokens.admin;
    expect((await CimaEntityLayout({children: null, params})).props.entity.legalName).toBe('Harbour Trust Ltd');
    for (const caller of ['otherAdmin', 'noRole'] as const) {
      cookieToken = tokens[caller];
      expect((await CimaPage()).props.entities).toEqual([]);
      await expect(CimaEntityLayout({children: null, params})).rejects.toThrow(NOT_FOUND_PAGE);
      await expect(CimaEntitySettingsPage({params})).rejects.toThrow(NOT_FOUND_PAGE);
    }
  });

  it('S02 (AC4): a read-only auditor can change or approve nothing and a contributor cannot publish or approve; every CIMA route that changes something refuses them on the server', async () => {
    // The rule every CIMA route uses ([94]–[107] add record, approve and publish routes on it).
    expect(ENTITY_ROLES.filter((role) => mayOnEntity(ENTITY_ACTION.record, role, false))).toEqual([ENTITY_ROLE.complianceOwner, ENTITY_ROLE.contributor]);
    expect(ENTITY_ROLES.filter((role) => mayOnEntity(ENTITY_ACTION.approve, role, false))).toEqual([ENTITY_ROLE.complianceOwner, ENTITY_ROLE.independentReviewer]);
    expect(ENTITY_ROLES.filter((role) => mayOnEntity(ENTITY_ACTION.manage, role, false))).toEqual([ENTITY_ROLE.complianceOwner]);
    expect(Object.values(ENTITY_ACTION).filter((action) => mayOnEntity(action, ENTITY_ROLE.readOnlyAuditor, false))).toEqual([ENTITY_ACTION.read]);

    // [103] The entity's security tasks exist already, so a contributor's allowed set-up is a 400 that changes nothing.
    expect((await callApi(tokens.owner, 'POST', `/api/cima/entities/${harbour.id}/security/tasks`)).status).toBe(201);
    const before = await snapshot();
    const answered: string[] = [];
    const roleOf = Object.fromEntries(HOLDERS.map(([holder, role]) => [holder, role])) as Record<Holder, EntityRole>;
    for (const holder of ['auditor', 'contributor', 'reviewer'] as const) {
      for (const template of CIMA_TEMPLATES) {
        for (const method of methodsOf(template).filter((name) => name !== 'GET')) {
          const key = `${method} ${template}`;
          if (!(key in REQUIRED_ACTION)) {
            answered.push(`${key} is not in REQUIRED_ACTION`);
            continue;
          }
          const action = REQUIRED_ACTION[key];
          const isRefused = action === null || !mayOnEntity(action, roleOf[holder], false);
          const call = await callApi(tokens[holder], method, pathFor(template), {body: bodyFor(method, template)});
          if (isRefused !== (call.status === 403)) answered.push(`${holder} ${method} ${template} → ${call.status}`);
        }
      }
    }
    expect(answered).toEqual([]);
    expect(await snapshot()).toEqual(before);
    // The compliance owner manages the profile; giving roles and archiving stay with the tenant admin.
    expect((await callApi(tokens.owner, 'PATCH', `/api/cima/entities/${harbour.id}`, {body: {governingBody: 'Board of directors'}})).status).toBe(200);
    expect((await callApi(tokens.owner, 'POST', `/api/cima/entities/${harbour.id}/archive`)).status).toBe(403);
    expect((await callApi(tokens.owner, 'POST', `/api/cima/entities/${harbour.id}/roles`, {body: {userId: userIds.noRole, role: ENTITY_ROLE.contributor}})).status).toBe(403);
  });

  it('S02 (AC4): every CIMA route that names an entity declares the entity role check in handle(), so a new one cannot skip it', () => {
    const missing: string[] = [];
    const walk = (dir: string): string[] =>
      readdirSync(dir, {withFileTypes: true}).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : entry.name === 'route.ts' ? [path.join(dir, entry.name)] : []));
    for (const file of walk(path.join(process.cwd(), 'src/app/api/cima/entities/[id]'))) {
      const source = readFileSync(file, 'utf8');
      const handles = source.split('handle(').length - 1;
      const checks = source.split('entity: {id, action: ENTITY_ACTION.').length - 1;
      if (handles === 0 || checks !== handles) missing.push(path.relative(process.cwd(), file));
    }
    expect(missing).toEqual([]);
  });

  it('S02: a role removed while the request is still sending its body grants nothing: the change is refused with the same 404', async () => {
    // The compliance owner sends the headers, then holds the body back; the tenant admin removes their role meanwhile.
    const body = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          await callApi(tokens.admin, 'POST', `/api/cima/entities/${harbour.id}/roles/${harbour.roleIds.owner}/remove`);
          controller.enqueue(new TextEncoder().encode(JSON.stringify({governingBody: 'Changed after the role was removed'})));
          controller.close();
        },
      },
      {highWaterMark: 0},
    );
    const request = new Request(`http://localhost/api/cima/entities/${harbour.id}`, {
      method: 'PATCH',
      headers: {[API_HEADER.authorization]: BEARER_PREFIX + tokens.owner, [API_HEADER.idempotencyKey]: crypto.randomUUID(), [API_HEADER.contentType]: JSON_CONTENT_TYPE},
      body,
      duplex: 'half',
    } as RequestInit & {duplex: 'half'});
    const response = await entityRoute.PATCH(request, {params: Promise.resolve({id: harbour.id})});
    const [row] = await t.db.select().from(legalEntities).where(eq(legalEntities.id, harbour.id));
    expect({status: response.status, governingBody: row.governingBody, changes: await profileChanges()}).toEqual({status: 404, governingBody: null, changes: 0});
  });

  it('an AI agent signed in for an Admin, or an API key restricted to the register, is refused on every CIMA route', async () => {
    const agentToken = `${SESSION_TOKEN_PREFIX}agent-for-cima-test`;
    await t.db.insert(userSessions).values({id: newId(), workspaceId: workspaceA, userId: adminId, tokenHash: sha256Hex(agentToken), expiresAt: new Date(Date.now() + 3_600_000), agentName: 'Claude'});
    const restrictedKey = (await createApiKey(t.db, workspaceA, 'Register script', {scopes: APPLICATIONS_REGISTER_SCOPES})).key;
    const answered: string[] = [];
    for (const [caller, token] of [['agent', agentToken], ['restricted key', restrictedKey]]) {
      for (const template of CIMA_TEMPLATES) {
        for (const method of methodsOf(template)) {
          const call = await callApi(token, method, pathFor(template), {body: bodyFor(method, template)});
          if (call.status !== 403) answered.push(`${caller} ${method} ${template} → ${call.status}`);
        }
      }
    }
    expect(answered).toEqual([]);
    // An unrestricted key is the tenant admin's tool, as on every other route.
    const fullKey = (await createApiKey(t.db, workspaceA, 'Admin script')).key;
    expect((await callApi(fullKey, 'GET', '/api/cima/entities')).body.entities).toHaveLength(2);
  });

  it("a role on one entity gives nothing on another, even with the other entity's id or a role id moved across", async () => {
    expect((await callApi(tokens.owner, 'GET', `/api/cima/entities/${cedar}`)).status).toBe(404);
    expect((await callApi(tokens.owner, 'PATCH', `/api/cima/entities/${cedar}`, {body: {governingBody: 'Board'}})).status).toBe(404);
    expect((await callApi(tokens.owner, 'GET', `/api/cima/entities/${cedar}/roles`)).status).toBe(404);
    // Harbour's role, removed through Cedar's path, is not found and stays.
    expect((await callApi(tokens.admin, 'POST', `/api/cima/entities/${cedar}/roles/${harbour.roleIds.auditor}/remove`)).status).toBe(404);
    expect((await callApi(tokens.auditor, 'GET', `/api/cima/entities/${harbour.id}`)).status).toBe(200);
  });

  it('a reporting contact is one person however their id is written, and one who has since left stays until removed: sent back it is kept, added anew it is refused', async () => {
    const patchContacts = (reportingContactIds: string[]) => callApi(tokens.owner, 'PATCH', `/api/cima/entities/${harbour.id}`, {body: {reportingContactIds}});
    const contactsOf = (call: ApiCall) => [call.status, call.body.entity.reportingContacts.map((contact: {id: string}) => contact.id).sort()];
    // The same person, in upper case and named twice, is no change at all.
    expect(contactsOf(await patchContacts([contactId.toUpperCase(), contactId]))).toEqual([200, [contactId]]);
    expect(await profileChanges()).toBe(0);

    await updatePerson(t.db, workspaceA, contactId, {status: PERSON_STATUS.left, leftOn: '2026-11-30'});
    const samId = (await createPerson(t.db, workspaceA, {name: 'Sam Okafor', email: 'sam@example.test'})).id;
    // Settings offers the contact who left, marked so, beside everyone active, so they can be kept or removed.
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    cookieToken = tokens.owner;
    expect((await CimaEntitySettingsPage({params: Promise.resolve({entityId: harbour.id})})).props.people).toEqual([
      {id: samId, name: 'Sam Okafor'},
      {id: contactId, name: 'Priya Natarajan (left)'},
    ]);
    expect(contactsOf(await patchContacts([contactId, samId]))).toEqual([200, [contactId, samId].sort()]);
    expect(contactsOf(await patchContacts([samId]))).toEqual([200, [samId]]);
    expect((await patchContacts([samId, contactId])).status).toBe(400);
    expect(await profileChanges()).toBe(2);
  });
});
