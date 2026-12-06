import {readFileSync} from 'node:fs';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, AUDIT_ACTION, CALENDAR_KIND, CALENDAR_REMINDER_KIND, CALENDAR_SOURCE, CIMA_REPORT_KIND, DEFAULT_ENTITY_TIME_ZONE, DELIVERY_STATUS, MATCH_STATUS, MEMBER_ROLE, SESSION_TOKEN_PREFIX} from '@/lib/constants';
import {callApi, ROUTES} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {apiKeys, apps, auditEvents, cimaAssessments, cimaBoardActions, cimaBoardDecisions, cimaCalendarReminders, cimaCalendarTasks, userSessions, workspaces} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {fakeRegistry} from '@/lib/services/test/fake-registry';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [37] Who may call what: tenant isolation on every route (a user in workspace B never reads
 * or changes workspace A), Admin-only routes refused to Members, and the real user in the
 * audit trail. Fictional people and example.test addresses only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const METHODS = ['GET', 'POST', 'PATCH', 'DELETE'] as const;
const PUBLIC_ROUTES = ['/api/openapi.json', '/api/health/scanner', '/api/health/version', '/api/sessions', '/api/setup', '/api/hosting/catalog', '/api/agent-connections/token', '/api/sessions/cognito'];
/** [95] A download link's token: B is refused before any token is looked at. */
const DOWNLOAD_TOKEN = 'ab'.repeat(32);
/** The caller's own session: nothing of another workspace to reach, and signing out would end the test's session. */
const SELF_ROUTES = ['/api/sessions/current', '/api/sessions/current/password'];

/** The Admin-only routes ([37] AC2, AC5): users, sources, API keys and notification rules. */
const ADMIN_ONLY: [string, string][] = [
  ['GET', '/api/users'],
  ['POST', '/api/users'],
  ['PATCH', '/api/users/{id}'],
  ['DELETE', '/api/users/{id}'],
  ['GET', '/api/api-keys'],
  ['POST', '/api/api-keys'],
  ['POST', '/api/api-keys/{id}/revoke'],
  ['GET', '/api/settings/notifications'],
  ['PATCH', '/api/settings/notifications'],
  ['PATCH', '/api/settings/scoring'],
  ['PATCH', '/api/settings/notice-summaries'],
  ['POST', '/api/notice-alerts/send'],
  ['POST', '/api/notice-alerts/dry-run'],
  ['POST', '/api/notice-alerts/deliveries/{id}/retry'],
  ['POST', '/api/monitoring/refresh'],
  ['POST', '/api/monitoring/dependencies/refresh'],
  ['POST', '/api/monitoring/hosting/refresh'],
  ['POST', '/api/demo-data'],
  ['DELETE', '/api/demo-data'],
  ['GET', '/api/settings/digest'],
  ['PATCH', '/api/settings/digest'],
  ['POST', '/api/digests/dry-run'],
  ['POST', '/api/digests/send'],
  ['GET', '/api/workspace/export'],
  ['POST', '/api/retention/apply'],
  ['GET', '/api/people/{id}/remove-personal-data'],
  ['POST', '/api/people/{id}/remove-personal-data'],
  ['GET', '/api/settings/source-credentials'],
  ['POST', '/api/settings/source-credentials'],
  ['POST', '/api/settings/source-credentials/{id}/rotate'],
  ['POST', '/api/settings/source-credentials/{id}/revoke'],
  ['GET', '/api/settings/source-credentials/{id}/repositories'],
  ['POST', '/api/apps/{id}/repository'],
  ['DELETE', '/api/apps/{id}/repository'],
  ['POST', '/api/sources/sync'],
  ['POST', '/api/sources/entra/sync'],
  ['GET', '/api/settings/entra'],
  ['POST', '/api/settings/entra'],
  ['POST', '/api/settings/entra/disconnect'],
  ['GET', '/api/settings/azure'],
  ['POST', '/api/settings/azure'],
  ['DELETE', '/api/settings/azure'],
  ['POST', '/api/sources/azure/sync'],
  ['POST', '/api/settings/azure/resources/{id}/link'],
  ['GET', '/api/settings/connected-sources'],
  ['POST', '/api/apps/{id}/access/{accessId}/remove'],
  ['POST', '/api/access/import/dry-run'],
  ['POST', '/api/access/import'],
  ['POST', '/api/people/{id}/hand-over'],
  ['PATCH', '/api/workspace'],
  ['GET', '/api/workspace/invitations'],
  ['POST', '/api/workspace/invitations'],
  ['POST', '/api/workspace/invitations/{id}/revoke'],
  ['GET', '/api/share-links'],
  ['POST', '/api/share-links'],
  ['POST', '/api/share-links/{id}/revoke'],
  ['POST', '/api/discovery/find'],
  ['POST', '/api/discovery/add'],
  ['POST', '/api/discovery/candidates/{id}/link'],
  ['POST', '/api/cima/entities'],
  ['POST', '/api/cima/entities/{id}/archive'],
  ['POST', '/api/cima/entities/{id}/roles'],
  ['POST', '/api/cima/entities/{id}/roles/{roleId}/remove'],
];

const handlers = (template: string) => METHODS.filter((method) => typeof ROUTES[template][method] === 'function');

describe('sign-in, roles and tenant isolation through the API', () => {
  let keyA: string;
  let a: {app: string; person: string; dependency: string; hosting: string; deployReport: string; notice: string; match: string; alert: string; apiKey: string; admin: string; entity: string; entityRole: string; asset: string; pack: string; control: string; incident: string; notification: string; provider: string; arrangement: string; evidence: string; finding: string; agreement: string; clause: string; obligation: string; risk: string; plan: string; exercise: string; exitTask: string; securityTask: string; assessment: string; decision: string; boardAction: string; calendarDelivery: string; snapshot: string};
  let tokens: {adminA: string; memberA: string; adminB: string};

  beforeEach(async () => {
    t = await createTestDb();
    vi.stubGlobal('fetch', fakeRegistry({latest: {'left-pad': '1.0.0'}}).fetch);
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    await addUser(t.db, first.workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {adminA: await token('morgan@example.test'), memberA: await token('riley@example.test'), adminB: await token('blake@example.test')};

    // Workspace A's data, made through its API key.
    keyA = (await createApiKey(t.db, first.workspaceId, 'A scripts')).key;
    const api = (method: string, url: string, body?: unknown) => callApi(keyA, method, url, {body});
    const person = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    const app = (await api('POST', '/api/apps', {name: 'Contoso CRM', kind: 'saas', ownerId: person.id, renewalDate: '2027-06-30', noticeDeadline: '2027-04-30'})).body.app;
    const dependency = (await api('POST', `/api/apps/${app.id}/dependencies`, {name: 'left-pad', currentVersion: '1.0.0'})).body.dependency;
    const hosting = (await api('POST', `/api/apps/${app.id}/hosting`, {provider: 'Self-hosted box', service: 'VM'})).body.hosting;
    // [128] A deploy report (uat: it changes nothing), so the deploy history has something of A's to give away.
    const deployReport = (await api('POST', `/api/apps/${app.id}/deploy-reports`, {buildId: 'contoso-7', environment: 'uat', commit: 'c0ffee1', packages: [{ecosystem: 'npm', name: 'left-pad', version: '1.0.1'}]})).body.report;
    const notice = (await api('POST', '/api/notices', {category: 'pricing', severity: 'high', title: 'Price rises 8%', summary: 'From £10 to £10.80.', appIds: [app.id]})).body.notice;
    const alert = (await api('GET', `/api/apps/${app.id}`)).body.app.alerts[0];
    const apiKey = (await api('POST', '/api/api-keys', {name: 'A agent'})).body.apiKey;
    // [93] A CIMA legal entity, its compliance owner being A's Admin.
    const entity = (await api('POST', '/api/cima/entities', {legalName: 'Contoso Trust Ltd', licenceType: 'corporate_services', reportingContactIds: [person.id], complianceOwnerUserId: first.userId})).body.entity;
    const entityRole = (await api('GET', `/api/cima/entities/${entity.id}/roles`)).body.roles[0];
    // [94] Its CIMA control pack, loaded (unreviewed), and one of its controls.
    const pack = (await api('POST', `/api/cima/entities/${entity.id}/packs`, {packKey: 'cima_cyber_2023'})).body.pack;
    const control = (await api('GET', `/api/cima/entities/${entity.id}/controls`)).body.controls[0];
    // [96] Its application linked to the entity as an asset.
    const asset = (await api('POST', `/api/cima/entities/${entity.id}/assets`, {appId: app.id, businessFunction: 'Client onboarding'})).body.asset;
    // [97] A provider of that entity, with an arrangement.
    const provider = (await api('POST', `/api/cima/entities/${entity.id}/providers`, {legalName: 'Contoso Trust Hosting Ltd', appIds: [app.id]})).body.provider;
    const arrangement = (await api('POST', `/api/cima/entities/${entity.id}/providers/${provider.id}/arrangements`, {service: 'Hosting', ownerId: person.id})).body.arrangement;
    // [100] An incident on it, with a drafted notification.
    const incident = (await api('POST', `/api/cima/entities/${entity.id}/incidents`, {title: 'Contoso phishing', discoveredAt: '2026-12-01T10:00'})).body.incident;
    const notification = (await api('POST', `/api/cima/entities/${entity.id}/incidents/${incident.id}/notifications`, {})).body.incident.notifications[0];
    // [95] Evidence linked to its control (added by A's Admin, signed in: an API key cannot add evidence), and a finding about it.
    const evidence = (await callApi(tokens.adminA, 'POST', `/api/cima/entities/${entity.id}/evidence`, {body: {title: 'Contoso access review', collectedOn: '2026-11-02', expiresOn: '2027-11-02', url: 'https://evidence.example.test/review', controlIds: [control.id]}})).body.evidence;
    const finding = (await api('POST', `/api/cima/entities/${entity.id}/findings`, {title: 'Contoso stale accounts', severity: 'high', source: 'Internal audit', controlIds: [control.id]})).body.finding;
    // [99] A risk in its register.
    const risk = (await api('POST', `/api/cima/entities/${entity.id}/risks`, {title: 'Loss of the hosting provider'})).body.risk;
    // [98] An agreement with that provider for the arrangement, with an obligation.
    const agreement = (await api('POST', `/api/cima/entities/${entity.id}/agreements`, {providerId: provider.id, title: 'Contoso Trust hosting agreement', ownerId: person.id, arrangementIds: [arrangement.id]})).body.agreement;
    const obligation = (await api('POST', `/api/cima/entities/${entity.id}/agreements/${agreement.id}/obligations`, {description: 'Annual service review', ownerId: person.id, dueOn: '2027-03-31'})).body.agreement.obligations[0];
    // [101] An annual assessment of it, against its pack, and a board decision with a follow-up action (stored directly: a schedule and an active pack are set up in cima-assessments.test.ts).
    const [assessmentId, decisionId, boardActionId] = [newId(), newId(), newId()];
    await t.db.insert(cimaAssessments).values({id: assessmentId, workspaceId: first.workspaceId, entityId: entity.id, packId: pack.id, dueOn: '2027-03-31', requiresIndependence: true, startedByName: 'Morgan Admin'});
    await t.db.insert(cimaBoardDecisions).values({id: decisionId, workspaceId: first.workspaceId, entityId: entity.id, assessmentId, decidedOn: '2026-11-30', title: 'Contoso Trust board: fund a second site', recordedByName: 'Morgan Admin'});
    await t.db.insert(cimaBoardActions).values({id: boardActionId, workspaceId: first.workspaceId, entityId: entity.id, decisionId, title: 'Contoso Trust: price two sites'});
    // [103] Its technical security evidence tasks (set up by A's Admin, signed in: an API key cannot); one of them.
    const securityTask = (await callApi(tokens.adminA, 'POST', `/api/cima/entities/${entity.id}/security/tasks`)).body.tasks[0];
    // [104] A continuity plan covering that asset and provider, a recovery exercise scheduled for it, and an exit task of the arrangement.
    const plan = (await api('POST', `/api/cima/entities/${entity.id}/continuity-plans`, {title: 'Contoso Trust continuity plan', assetIds: [asset.id], providerIds: [provider.id]})).body.plan;
    const exercise = (await api('POST', `/api/cima/entities/${entity.id}/continuity-plans/${plan.id}/exercises`, {title: 'Restore the CRM', assetId: asset.id, scheduledOn: '2027-01-15'})).body.exercise;
    const exitTask = (await api('POST', `/api/cima/entities/${entity.id}/arrangements/${arrangement.id}/exit-tasks`, {title: 'Export the client data'})).body.exitTask;
    // [102] A calendar task for the finding and a failed reminder of it (stored directly: the daily run makes them in cima-calendar.test.ts).
    const [calendarTaskId, calendarDeliveryId] = [newId(), newId()];
    await t.db.insert(cimaCalendarTasks).values({id: calendarTaskId, workspaceId: first.workspaceId, entityId: entity.id, kind: CALENDAR_KIND.remediation, sourceKind: CALENDAR_SOURCE.finding, sourceId: finding.id, dueOn: '2027-03-31', timeZone: DEFAULT_ENTITY_TIME_ZONE});
    await t.db.insert(cimaCalendarReminders).values({id: calendarDeliveryId, workspaceId: first.workspaceId, entityId: entity.id, taskId: calendarTaskId, recipientUserId: first.userId, kind: CALENDAR_REMINDER_KIND.reminder, offsetDays: 30, status: DELIVERY_STATUS.failed, lastError: 'Error'});
    // [106] A report snapshot of it (generated by A's Admin, signed in: an API key cannot).
    const snapshot = (await callApi(tokens.adminA, 'POST', `/api/cima/entities/${entity.id}/report-snapshots`)).body.snapshot;
    a = {
      app: app.id,
      person: person.id,
      dependency: dependency.id,
      hosting: hosting.id,
      deployReport: deployReport.id,
      notice: notice.id,
      match: notice.matches[0].id,
      alert: alert.id,
      apiKey: apiKey.id,
      admin: first.userId,
      entity: entity.id,
      entityRole: entityRole.id,
      asset: asset.id,
      pack: pack.id,
      control: control.id,
      incident: incident.id,
      notification: notification.id,
      provider: provider.id,
      arrangement: arrangement.id,
      evidence: evidence.id,
      finding: finding.id,
      risk: risk.id,
      agreement: agreement.id,
      clause: agreement.current.clauses[0].id,
      obligation: obligation.id,
      assessment: assessmentId,
      decision: decisionId,
      boardAction: boardActionId,
      securityTask: securityTask.id,
      plan: plan.id,
      exercise: exercise.id,
      exitTask: exitTask.id,
      calendarDelivery: calendarDeliveryId,
      snapshot: snapshot.id,
    };
  });

  /** A real path for a route template, filled with workspace A's ids. */
  function pathFor(template: string): string {
    const ids: Record<string, string> = {
      '/api/apps/': a.app,
      '/api/people/': a.person,
      '/api/notices/': a.notice,
      '/api/notice-matches/': a.match,
      '/api/notice-alerts/deliveries/': newId(),
      '/api/notice-alerts/': a.alert,
      '/api/api-keys/': a.apiKey,
      '/api/users/': a.admin,
      '/api/cima/entities/': a.entity,
    };
    return template
      .replace('{dependencyId}', a.dependency)
      .replace('{packageId}', newId())
      .replace('{hostingId}', a.hosting)
      .replace('{roleId}', a.entityRole)
      .replace('{providerId}', a.provider)
      .replace('{arrangementId}', a.arrangement)
      .replace('{packId}', a.pack)
      .replace('{controlId}', a.control)
      .replace('{assetId}', a.asset)
      .replace('{incidentId}', a.incident)
      .replace('{notificationId}', a.notification)
      .replace('{evidenceId}', a.evidence)
      .replace('{findingId}', a.finding)
      .replace('{token}', DOWNLOAD_TOKEN)
      .replace('{riskId}', a.risk)
      .replace('{exceptionId}', newId())
      .replace('{agreementId}', a.agreement)
      .replace('{clauseId}', a.clause)
      .replace('{obligationId}', a.obligation)
      .replace('{assessmentId}', a.assessment)
      .replace('{decisionId}', a.decision)
      .replace('{actionId}', a.boardAction)
      .replace('{planId}', a.plan)
      .replace('{exerciseId}', a.exercise)
      .replace('{deliveryId}', a.calendarDelivery)
      .replace('{snapshotId}', a.snapshot)
      .replace('{kind}', CIMA_REPORT_KIND.risks)
      // Two kinds of task share the parameter name: [103] security evidence tasks and [104] exit tasks.
      .replace('{taskId}', template.includes('/security/') ? a.securityTask : a.exitTask)
      .replace('{id}', Object.entries(ids).find(([prefix]) => template.startsWith(prefix))?.[1] ?? newId());
  }

  /** Calls every route as `token` with workspace A's ids: what answered with A's data, or a 2xx on one of A's ids. */
  async function leaksOfA(token: string): Promise<{leaks: string[]; calls: number}> {
    const leaks: string[] = [];
    let calls = 0;
    for (const template of Object.keys(ROUTES).filter((route) => !PUBLIC_ROUTES.includes(route) && !SELF_ROUTES.includes(route))) {
      for (const method of handlers(template)) {
        const url = pathFor(template);
        const call = await callApi(token, method, url, {body: method === 'GET' || method === 'DELETE' ? undefined : {}});
        calls += 1;
        expect(call.status, `${method} ${template} must be answered as B, not refused as signed out`).not.toBe(401);
        const text = JSON.stringify(call.body ?? '');
        const isLeak = Object.values(a).some((id) => text.includes(id)) || text.includes('Contoso CRM') || text.includes('Contoso Trust') || text.includes('avery@example.test');
        if (isLeak || (call.status < 300 && template.includes('{'))) {
          leaks.push(`${method} ${template} → ${call.status}`);
        }
      }
    }
    return {leaks, calls};
  }

  it('AC3: on every route, a signed-in Admin of workspace B can neither read nor change workspace A', async () => {
    const {leaks, calls} = await leaksOfA(tokens.adminB);
    expect(leaks).toEqual([]);
    expect(calls).toBeGreaterThan(50);
    // Nothing of A's changed.
    const [app] = await t.db.select({name: apps.name, archivedAt: apps.archivedAt}).from(apps).where(eq(apps.id, a.app));
    expect(app).toEqual({name: 'Contoso CRM', archivedAt: null});
    const [key] = await t.db.select({revokedAt: apiKeys.revokedAt}).from(apiKeys).where(eq(apiKeys.id, a.apiKey));
    expect(key.revokedAt).toBeNull();
    expect((await callApi(tokens.adminA, 'GET', `/api/notices/${a.notice}`)).body.notice.matches[0].status).toBe(MATCH_STATUS.new);
  });

  it('AC2/AC5: a Member gets 403 from every Admin-only route; an Admin and an unrestricted key do not', async () => {
    const refusedToAdmin: string[] = [];
    for (const [method, template] of ADMIN_ONLY) {
      const url = pathFor(template).replace(a.admin, newId());
      const member = await callApi(tokens.memberA, method, url, {body: method === 'GET' || method === 'DELETE' ? undefined : {}});
      expect(member.status, `${method} ${template} as a Member`).toBe(403);
      const admin = await callApi(tokens.adminA, method, url, {body: method === 'GET' || method === 'DELETE' ? undefined : {}});
      if (admin.status === 403) refusedToAdmin.push(`${method} ${template}`);
    }
    expect(refusedToAdmin).toEqual([]);
    expect((await callApi(keyA, 'GET', '/api/users')).status).toBe(200);
  });

  it('AC5: the Admin-only list above is every route that declares isAdminOnly, so a new one cannot be missed', () => {
    const declared = Object.keys(ROUTES).filter((template) => {
      const file = path.join(process.cwd(), 'src/app', template.replace(/\{(\w+)\}/g, '[$1]'), 'route.ts');
      return readFileSync(file, 'utf8').includes('isAdminOnly');
    });
    expect([...new Set(ADMIN_ONLY.map(([, template]) => template))].sort()).toEqual(declared.sort());
  });

  it('AC4: a Member works on notices and apps, and the audit trail records the real user', async () => {
    const status = await callApi(tokens.memberA, 'POST', `/api/notice-matches/${a.match}/status`, {body: {status: MATCH_STATUS.reviewing}});
    expect(status.status).toBe(200);
    expect((await callApi(tokens.memberA, 'PATCH', `/api/apps/${a.app}`, {body: {vendor: 'Contoso'}})).status).toBe(200);
    const [event] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.noticeStatusChanged));
    expect(event).toMatchObject({actor: 'Riley Member', actorKeyId: null});
    expect(event.actorUserId).not.toBeNull();
    const session = await callApi(tokens.memberA, 'GET', '/api/sessions/current');
    expect(session.body).toMatchObject({user: {name: 'Riley Member', role: MEMBER_ROLE.member}});
  });

  it('[129] AC5 and [130] AC8: only a signed-in person marks an advisory Not affected or withdraws it, on a direct or an indirect package: API keys and AI agents get 403', async () => {
    const agent = `${SESSION_TOKEN_PREFIX}agent-for-not-affected-test`;
    await t.db.insert(userSessions).values({id: newId(), workspaceId: (await t.db.select().from(apps).where(eq(apps.id, a.app)))[0].workspaceId, userId: a.admin, tokenHash: sha256Hex(agent), expiresAt: new Date(Date.now() + 3_600_000), agentName: 'Claude'});
    const restricted = (await createApiKey(t.db, (await t.db.select().from(apps).where(eq(apps.id, a.app)))[0].workspaceId, 'A dependency writer', {scopes: [API_KEY_SCOPE.dependenciesWrite]})).key;
    const body = {advisoryId: 'GHSA-4r6h-8v6p-xvw6', reason: 'Fixed outside the registry in this version.'};
    const templates = [
      '/api/apps/{id}/dependencies/{dependencyId}/not-affected',
      '/api/apps/{id}/dependencies/{dependencyId}/not-affected/withdraw',
      '/api/apps/{id}/indirect-packages/{packageId}/not-affected',
      '/api/apps/{id}/indirect-packages/{packageId}/not-affected/withdraw',
    ];
    for (const template of templates) {
      for (const token of [keyA, restricted, agent]) {
        expect((await callApi(token, 'POST', pathFor(template), {body})).status, `${template} as ${token.slice(0, 4)}`).toBe(403);
      }
      // A person is let through to the rule itself: left-pad has no such advisory, and the app no such indirect package.
      expect((await callApi(tokens.memberA, 'POST', pathFor(template), {body})).status).toBe(404);
    }
  });

  it('AC1: signing in, then out, through the API: the token works until DELETE /api/sessions/current, then is a 401', async () => {
    const signedIn = await callApi('', 'POST', '/api/sessions', {key: null, body: {email: 'riley@example.test', password: PASSWORD}});
    expect(signedIn.status).toBe(201);
    const {token} = signedIn.body;
    expect((await callApi(token, 'GET', '/api/apps')).status).toBe(200);
    expect((await callApi(token, 'DELETE', '/api/sessions/current')).status).toBe(204);
    expect((await callApi(token, 'GET', '/api/apps')).status).toBe(401);
    const wrong = await callApi('', 'POST', '/api/sessions', {key: null, body: {email: 'riley@example.test', password: 'not the password'}});
    expect(wrong.status).toBe(401);
  });

  it('[81] AC5: a person who creates a second workspace and switches to it still reaches nothing of workspace A, on any route, and cannot switch into A', async () => {
    const second = await callApi(tokens.adminB, 'POST', '/api/workspaces', {body: {name: 'Fabrikam North'}});
    expect((await callApi(tokens.adminB, 'POST', `/api/workspaces/${second.body.workspace.id}/switch`)).status).toBe(200);
    const contoso = (await callApi(tokens.adminA, 'GET', '/api/workspace')).body.workspace.id;
    expect((await callApi(tokens.adminB, 'POST', `/api/workspaces/${contoso}/switch`)).status).toBe(404);
    expect((await leaksOfA(tokens.adminB)).leaks).toEqual([]);
  });
});
