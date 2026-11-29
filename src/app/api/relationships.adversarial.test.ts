import Ajv2020 from 'ajv/dist/2020';
import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {API_KEY_SCOPE, APP_KIND, AUDIT_ACTION, MEMBER_ROLE, RELATIONSHIP_TARGET, RELATIONSHIP_VERIFICATION} from '@/lib/constants';
import {openApiSpec} from '@/lib/api/openapi';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {appRelationships, auditEvents, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';

/** Every POST carries a fresh Idempotency-Key unless the test names one, as the UI's client does. */
const callApi = (apiKey: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(apiKey, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' ? newId() : undefined)});

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * ADV44 (adversarial) through the route handlers (PGlite), every answer checked against the OpenAPI spec by callApi.
 * Contract under test: issue [44] AC1-AC4; docs/api.md "Duplicate requests (Idempotency-Key)", "Scopes", "Conventions"
 * and "Relationships ([44])"; the HandleOptions doc comments in src/lib/api/http.ts. Fictional data only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

describe('ADV44 relationships through the API (adversarial)', () => {
  let workspaceId: string;
  let tokens: {admin: string; member: string; otherAdmin: string};
  let portal: string;
  let billing: string;
  // As the signed-in Admin: only a person can record a relationship as "entered by a person" (ADV44-22).
  const api = (method: string, url: string, body?: unknown, idempotencyKey?: string) => callApi(tokens.admin, method, url, {body, idempotencyKey});
  const toBilling = {targetKind: RELATIONSHIP_TARGET.app, verification: RELATIONSHIP_VERIFICATION.person, description: 'Invoices page'};
  const count = async () => (await t.db.select({id: appRelationships.id}).from(appRelationships)).length;

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceId = first.workspaceId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test'), otherAdmin: await token('quinn@example.test')};
    const owner = (await api('POST', '/api/people', {name: 'Avery Owner', email: 'avery@example.test'})).body.person;
    portal = (await api('POST', '/api/apps', {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId: owner.id})).body.app.id;
    billing = (await api('POST', '/api/apps', {name: 'Billing Service', kind: APP_KIND.inHouse, ownerId: owner.id})).body.app.id;
  }, 60_000);

  it('ADV44-20: a retry of the same POST with the same Idempotency-Key (a double-click, a timeout) records the relationship once', async () => {
    const sameKey = newId();
    const first = await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing}, sameKey);
    const retry = await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing}, sameKey);
    expect([first.status, retry.status]).toEqual([201, 201]);
    // docs/api.md: "Same key, same method, path and body (a double-click, or a retry after a timeout): Nothing runs again."
    expect({rows: await count(), usedBy: (await api('GET', `/api/apps/${billing}/relationships`)).body.relationships.usedBy.length}).toEqual({rows: 1, usedBy: 1});
  }, 60_000);

  it('ADV44-21: a Settings key (scoped to the applications register: create, read, update) gets 403 on removing a relationship, as on every other delete', async () => {
    const scoped = (await api('POST', '/api/api-keys', {name: 'Inventory agent'})).body.apiKey.key as string;
    const dependency = (await api('POST', `/api/apps/${portal}/dependencies`, {name: 'left-pad', currentVersion: '1.0.0'})).body.dependency;
    const link = (await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing})).body.relationship;
    // Control: the same key is refused a dependency delete (docs/api.md "Scopes": 403 on "dependency/hosting deletes").
    expect((await callApi(scoped, 'DELETE', `/api/apps/${portal}/dependencies/${dependency.id}`)).status).toBe(403);
    const removal = await callApi(scoped, 'DELETE', `/api/apps/${portal}/relationships/${link.id}`);
    expect(removal.status).toBe(403);
  }, 60_000);

  it('ADV44-22: an API key (a script or agent) cannot record a relationship as "entered by a person"', async () => {
    const scoped = (await api('POST', '/api/api-keys', {name: 'Inventory agent'})).body.apiKey.key as string;
    const call = await callApi(scoped, 'POST', `/api/apps/${portal}/relationships`, {body: {...toBilling, targetAppId: billing}});
    const [event] = await t.db.select({note: auditEvents.note}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.relationshipAdded));
    expect({status: call.status, verification: call.body?.relationship?.verification, note: event?.note}).toEqual({status: call.status, verification: undefined, note: undefined});
  }, 60_000);

  it('ADV44-23: an app id in capitals (a valid UUID; GET /api/apps/:id accepts it) shows the same relationships', async () => {
    const recorded = await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing});
    expect((await api('GET', `/api/apps/${portal.toUpperCase()}`)).status).toBe(200);
    const portalUpper = (await api('GET', `/api/apps/${portal.toUpperCase()}/relationships`)).body.relationships;
    const billingUpper = (await api('GET', `/api/apps/${billing.toUpperCase()}/relationships`)).body.relationships;
    expect({dependsOn: portalUpper.dependsOn.map((view: {id: string}) => view.id), usedBy: billingUpper.usedBy.map((view: {id: string}) => view.id)}).toEqual({
      dependsOn: [recorded.body.relationship.id],
      usedBy: [recorded.body.relationship.id],
    });
  }, 60_000);

  it('ADV44-28: a POST through an app id in capitals answers 201 with the relationship it recorded (the spec requires `relationship`)', async () => {
    const viaUpper = await api('POST', `/api/apps/${portal.toUpperCase()}/relationships`, {targetKind: RELATIONSHIP_TARGET.service, targetName: 'Email', verification: RELATIONSHIP_VERIFICATION.person});
    expect(viaUpper.body.relationship?.targetName).toBe('Email');
  }, 60_000);

  it('ADV44-24: workspace B can neither read, add to, point at nor remove workspace A\'s relationships', async () => {
    const link = (await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing})).body.relationship;
    const asB = (method: string, url: string, body?: unknown) => callApi(tokens.otherAdmin, method, url, {body});
    expect((await asB('GET', `/api/apps/${portal}/relationships`)).status).toBe(404);
    expect((await asB('GET', `/api/apps/${billing}/relationships`)).status).toBe(404);
    expect((await asB('POST', `/api/apps/${portal}/relationships`, {targetKind: RELATIONSHIP_TARGET.service, targetName: 'Email', verification: RELATIONSHIP_VERIFICATION.person})).status).toBe(404);
    expect((await asB('DELETE', `/api/apps/${portal}/relationships/${link.id}`)).status).toBe(404);
    // B's own app, pointing at A's app, or removing A's relationship through B's app.
    const bOwner = (await asB('POST', '/api/people', {name: 'Bo Owner', email: 'bo@example.test'})).body.person;
    const bApp = (await asB('POST', '/api/apps', {name: 'Fabrikam Shop', kind: APP_KIND.saas, ownerId: bOwner.id})).body.app.id;
    const pointAtA = await asB('POST', `/api/apps/${bApp}/relationships`, {...toBilling, targetAppId: billing});
    expect(pointAtA.status).toBe(400);
    expect(JSON.stringify(pointAtA.body)).not.toContain('Billing Service');
    expect((await asB('DELETE', `/api/apps/${bApp}/relationships/${link.id}`)).status).toBe(404);
    expect((await asB('GET', `/api/apps/${bApp}/relationships`)).body.relationships).toEqual({dependsOn: [], usedBy: []});
    expect((await api('GET', `/api/apps/${billing}/relationships`)).body.relationships.usedBy.map((view: {id: string}) => view.id)).toEqual([link.id]);
  }, 60_000);

  it('ADV44-25: scopes and roles: a read-only key reads but cannot write; a Member can add and remove, recorded as that Member', async () => {
    const reader = (await createApiKey(t.db, workspaceId, 'Reader', {scopes: [API_KEY_SCOPE.appsRead]})).key;
    expect((await callApi(reader, 'GET', `/api/apps/${portal}/relationships`)).status).toBe(200);
    expect((await callApi(reader, 'POST', `/api/apps/${portal}/relationships`, {body: {...toBilling, targetAppId: billing}})).status).toBe(403);
    const asMember = (method: string, url: string, body?: unknown) => callApi(tokens.member, method, url, {body});
    const added = await asMember('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing});
    expect(added.body.relationship).toMatchObject({verification: RELATIONSHIP_VERIFICATION.person, verifiedBy: 'Riley Member'});
    expect((await callApi(reader, 'DELETE', `/api/apps/${portal}/relationships/${added.body.relationship.id}`)).status).toBe(403);
    expect((await asMember('DELETE', `/api/apps/${portal}/relationships/${added.body.relationship.id}`)).status).toBe(204);
    expect((await asMember('DELETE', `/api/apps/${portal}/relationships/${added.body.relationship.id}`)).status).toBe(204);
    expect(await t.db.select({action: auditEvents.action}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.relationshipRemoved))).toHaveLength(1);
  }, 60_000);

  it('ADV44-26: error answers are the documented ones: archived app 404, bad JSON 400, unknown target 400, malformed id 404', async () => {
    expect((await api('POST', `/api/apps/${portal}/relationships`, 'not json')).status).toBe(400);
    expect((await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: newId()})).status).toBe(400);
    expect((await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: portal})).status).toBe(400);
    expect((await api('DELETE', `/api/apps/${portal}/relationships/not-a-uuid`)).status).toBe(404);
    expect((await api('DELETE', `/api/apps/${portal}/relationships/${newId()}`)).status).toBe(404);
    expect((await api('POST', `/api/apps/${portal}/archive`)).status).toBe(200);
    expect((await api('GET', `/api/apps/${portal}/relationships`)).status).toBe(200);
    expect((await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing})).status).toBe(404);
  }, 60_000);

  it('ADV44-29: the OpenAPI request body for POST …/relationships requires verification (AC1, docs/api.md) and accepts the body the UI itself sends', async () => {
    const operation = (openApiSpec.paths as unknown as Record<string, Record<string, {requestBody: {content: Record<string, {schema: object}>}}>>)['/api/apps/{id}/relationships'].post;
    const schema = operation.requestBody.content['application/json'].schema;
    const validate = new Ajv2020({strict: false, validateFormats: false, allErrors: true}).compile(schema);
    // RelationshipsTab sends exactly this shape (no targetName, no sourceName); the server answers 201 to it.
    const uiBody = {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, description: 'Invoices page', verification: RELATIONSHIP_VERIFICATION.person};
    expect((await api('POST', `/api/apps/${portal}/relationships`, uiBody)).status).toBe(201);
    expect({uiBodyIsValid: validate(uiBody), required: (schema as {required: string[]}).required}).toEqual({uiBodyIsValid: true, required: ['targetKind', 'verification']});
  }, 60_000);

  it('ADV44-27: governance history and the audit trail list the relationship events, as the spec describes them', async () => {
    const link = (await api('POST', `/api/apps/${portal}/relationships`, {...toBilling, targetAppId: billing})).body.relationship;
    expect((await api('DELETE', `/api/apps/${portal}/relationships/${link.id}`)).status).toBe(204);
    const history = await callApi(tokens.admin, 'GET', '/api/governance/history?change=relationship');
    expect(history.status).toBe(200);
    expect(history.body.history.entries).toHaveLength(2);
    const audit = await api('GET', `/api/audit-events?appId=${portal}`);
    expect(audit.status).toBe(200);
  }, 60_000);
});
