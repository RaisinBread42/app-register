import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaEntityOverviewPage from '@/app/(register)/governance/cima/[entityId]/page';
import CimaIncidentsPage from '@/app/(register)/governance/cima/[entityId]/incidents/page';
import CimaIncidentPage from '@/app/(register)/governance/cima/[entityId]/incidents/[incidentId]/page';
import {
  CIMA_INCIDENT_CHECK_STATUS,
  CIMA_INCIDENT_MATERIALITY,
  ENTITY_ROLE,
  ENV,
  LICENCE_TYPE,
  MEMBER_ROLE,
  NOTIFICATION_CLOCK,
  NOTIFICATION_KIND,
  NOTIFICATION_METHOD,
  NOTIFICATION_STATUS,
  REGULATED_STATUS,
  ENTITY_RISK_PROFILE,
  TEXT_CONTENT_TYPE,
  type EntityRole,
} from '@/lib/constants';
import {callApi, fetchFromRoutes, ROUTES} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, cimaIncidentNotifications, cimaIncidents, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createPerson} from '@/lib/services/people';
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

/** [100] CIMA incidents through the routes and pages (PGlite), answers checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const NOT_FOUND_PAGE = 'NEXT_HTTP_ERROR_FALLBACK;404';
const INCIDENT_TEMPLATES = Object.keys(ROUTES).filter((template) => template.startsWith('/api/cima/entities/{id}/incidents'));
const methodsOf = (template: string) => (['GET', 'POST', 'PATCH'] as const).filter((method) => typeof ROUTES[template][method] === 'function');

type Holder = 'owner' | 'contributor' | 'reviewer' | 'auditor';
const HOLDERS: [Holder, EntityRole, string, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner', 'olive@example.test'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor', 'casey@example.test'],
  ['reviewer', ENTITY_ROLE.independentReviewer, 'Ivy Reviewer', 'ivy@example.test'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor', 'ada@example.test'],
];

describe('[100] CIMA incidents API and pages', () => {
  let tokens: Record<Holder | 'admin' | 'noRole' | 'otherAdmin', string>;
  let entityId: string;
  let incidentId: string;
  let notificationId: string;
  let fullKey: string;

  beforeEach(async () => {
    t = await createTestDb();
    const {workspaceId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    const userIds: Record<string, string> = {};
    for (const [holder, , name, email] of HOLDERS) {
      userIds[holder] = await addUser(t.db, workspaceId, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    }
    await addUser(t.db, workspaceId, {name: 'Noah Member', email: 'noah@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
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
    fullKey = (await createApiKey(t.db, workspaceId, 'Admin script')).key;
    const contactId = (await createPerson(t.db, workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    entityId = (
      await callApi(tokens.admin, 'POST', '/api/cima/entities', {
        body: {
          legalName: 'Harbour Trust Ltd',
          licenceType: LICENCE_TYPE.corporateServices,
          regulatedStatus: REGULATED_STATUS.regulated,
          riskProfile: ENTITY_RISK_PROFILE.medium,
          governingBody: 'Board of directors',
          reportingContactIds: [contactId],
          complianceOwnerUserId: userIds.owner,
        },
      })
    ).body.entity.id;
    for (const [holder, role] of HOLDERS.slice(1)) {
      await callApi(tokens.admin, 'POST', `/api/cima/entities/${entityId}/roles`, {body: {userId: userIds[holder], role}});
    }
    // Discovered 1 Dec 2026 at 10:00 Cayman time, potentially material, and never notified: overdue on any later day.
    const made = await callApi(tokens.contributor, 'POST', `/api/cima/entities/${entityId}/incidents`, {
      body: {title: 'Ransomware on the file server', discoveredAt: '2026-12-01T10:00', materiality: CIMA_INCIDENT_MATERIALITY.potentiallyMaterial},
    });
    expect(made.status).toBe(201);
    incidentId = made.body.incident.id;
    expect(made.body.incident.deadline).toBe('2026-12-04T15:00:00.000Z');
    notificationId = (await callApi(tokens.contributor, 'POST', `/api/cima/entities/${entityId}/incidents/${incidentId}/notifications`, {body: {}})).body.incident.notifications[0].id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const pathFor = (template: string) => template.replace('{id}', entityId).replace('{incidentId}', incidentId).replace('{notificationId}', notificationId);
  const snapshot = async () => ({
    incidents: await t.db.select().from(cimaIncidents),
    notifications: await t.db.select().from(cimaIncidentNotifications),
    events: (await t.db.select().from(auditEvents)).length,
  });
  const signInPagesAs = (token: string) => {
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    cookieToken = token;
  };

  it('AC6: a critical overdue incident overrides any positive summary on the Overview', async () => {
    signInPagesAs(tokens.owner);
    const overview = await CimaEntityOverviewPage({params: Promise.resolve({entityId})});
    expect(overview.props.incidents.map((row: {id: string; clock: string}) => [row.id, row.clock])).toEqual([[incidentId, NOTIFICATION_CLOCK.overdue]]);
    const html = renderToStaticMarkup(overview);
    // Every profile detail is recorded, yet the page leads with the overdue notification and never says the profile is fine.
    expect(html).toContain('Overdue: regulator notification for Ransomware on the file server');
    expect(html).not.toContain('The profile is filled in');
  });

  it("S01: workspace B's Admin, or a member of A without a role, can neither list, read, change, export nor open entity A's incidents, with real ids", async () => {
    const before = await snapshot();
    const leaks: string[] = [];
    for (const caller of ['otherAdmin', 'noRole'] as const) {
      for (const template of INCIDENT_TEMPLATES) {
        for (const method of methodsOf(template)) {
          const call = await callApi(tokens[caller], method, pathFor(template), {body: method === 'GET' ? undefined : {}});
          const text = JSON.stringify(call.body ?? '');
          if (call.status !== 404 || [incidentId, notificationId, 'Ransomware'].some((value) => text.includes(value))) leaks.push(`${caller} ${method} ${template} → ${call.status}`);
        }
      }
      signInPagesAs(tokens[caller]);
      await expect(CimaIncidentsPage({params: Promise.resolve({entityId})})).rejects.toThrow(NOT_FOUND_PAGE);
      await expect(CimaIncidentPage({params: Promise.resolve({entityId, incidentId})})).rejects.toThrow(NOT_FOUND_PAGE);
    }
    expect(leaks).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  it('S02: a read-only auditor changes nothing, a contributor cannot close or approve, a reviewer cannot record, and only a person can approve a notification or record it sent', async () => {
    const before = await snapshot();
    const answered: string[] = [];
    const approveOrClose = (template: string) => template.endsWith('/approve') || template.endsWith('/close');
    for (const holder of ['auditor', 'contributor', 'reviewer'] as const) {
      for (const template of INCIDENT_TEMPLATES) {
        for (const method of methodsOf(template).filter((name) => name !== 'GET')) {
          const isAllowed = holder === 'contributor' ? !approveOrClose(template) : holder === 'reviewer' ? approveOrClose(template) : false;
          if (isAllowed) continue;
          const call = await callApi(tokens[holder], method, pathFor(template), {body: {}});
          if (call.status !== 403) answered.push(`${holder} ${method} ${template} → ${call.status}`);
        }
      }
    }
    expect(answered).toEqual([]);
    expect(await snapshot()).toEqual(before);
    // The auditor reads, and the export is text headed as a draft, which leaves it a draft.
    const exported = await callApi(tokens.auditor, 'GET', pathFor('/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/export'));
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toBe(TEXT_CONTENT_TYPE);
    expect(String(exported.body)).toMatch(/^DRAFT: not approved/);
    // An unrestricted API key acts as the tenant admin, but it is no person: it cannot approve.
    const approve = pathFor('/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/approve');
    expect((await callApi(fullKey, 'POST', approve)).status).toBe(403);
    const approved = await callApi(tokens.reviewer, 'POST', approve);
    expect(approved.body.incident.notifications[0]).toMatchObject({status: NOTIFICATION_STATUS.approved, approvedBy: 'Ivy Reviewer'});
    const sentPath = pathFor('/api/cima/entities/{id}/incidents/{incidentId}/notifications/{notificationId}/sent');
    const sentBody = {sentAt: '2026-12-02T09:00', method: NOTIFICATION_METHOD.email};
    // Nor can the key record it sent; a time before discovery is refused.
    expect((await callApi(fullKey, 'POST', sentPath, {body: sentBody})).status).toBe(403);
    expect((await callApi(tokens.contributor, 'POST', sentPath, {body: {...sentBody, sentAt: '2026-11-30T09:00'}})).status).toBe(400);
    const sent = await callApi(tokens.contributor, 'POST', sentPath, {body: sentBody});
    expect(sent.body.incident.clock).toBe(NOTIFICATION_CLOCK.sent);
  });

  it('edge: an incident of one entity is not found through another entity the caller holds a role on, and closing through the route needs every check resolved', async () => {
    const cedar = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Mutual Fund', licenceType: LICENCE_TYPE.mutualFund}})).body.entity.id;
    expect((await callApi(tokens.admin, 'GET', `/api/cima/entities/${cedar}/incidents/${incidentId}`)).status).toBe(404);
    expect((await callApi(tokens.admin, 'PATCH', `/api/cima/entities/${cedar}/incidents/${incidentId}`, {body: {impact: 'Moved across'}})).status).toBe(404);
    const close = `/api/cima/entities/${entityId}/incidents/${incidentId}/close`;
    expect((await callApi(tokens.owner, 'POST', close)).status).toBe(400);
    const done = {status: CIMA_INCIDENT_CHECK_STATUS.done};
    await callApi(tokens.contributor, 'PATCH', `/api/cima/entities/${entityId}/incidents/${incidentId}`, {body: {checks: {systemsRecovery: done, integrity: done, dataRecovery: done}}});
    expect((await callApi(tokens.owner, 'POST', close)).body.incident.closedAt).not.toBeNull();
  });

  it('edge: a closed incident cannot be changed through any route: a correction, a draft, an approval and a send all answer 400', async () => {
    const base = `/api/cima/entities/${entityId}/incidents/${incidentId}`;
    const done = {status: CIMA_INCIDENT_CHECK_STATUS.done};
    await callApi(tokens.owner, 'PATCH', base, {body: {checks: {systemsRecovery: done, integrity: done, dataRecovery: done}}});
    expect((await callApi(tokens.owner, 'POST', `${base}/close`)).status).toBe(200);
    const answered = {
      correction: (await callApi(tokens.owner, 'POST', `${base}/corrections`, {body: {discoveredAt: '2026-12-01T09:00', reason: 'Earlier sign in the log'}})).status,
      followUp: (await callApi(tokens.owner, 'POST', `${base}/notifications`, {body: {kind: NOTIFICATION_KIND.followUp}})).status,
      approve: (await callApi(tokens.owner, 'POST', `${base}/notifications/${notificationId}/approve`)).status,
      sent: (await callApi(tokens.owner, 'POST', `${base}/notifications/${notificationId}/sent`, {body: {sentAt: '2026-12-01T12:00', method: NOTIFICATION_METHOD.email}})).status,
    };
    expect(answered).toEqual({correction: 400, followUp: 400, approve: 400, sent: 400});
  });
});
