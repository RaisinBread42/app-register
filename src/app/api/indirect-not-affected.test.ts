import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, HEALTH_DIMENSION, NOT_AFFECTED_CLOSING_NOTE, NOTICE_STATE} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {getApp} from '@/lib/services/apps';
import {listNotices} from '@/lib/services/notices';
import {signIn} from '@/lib/services/sessions';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {createFirstAdmin} from '@/lib/services/users';
import type {AppDetail, IndirectPackage} from '@/lib/ui/api-client';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [130] AC8: [129]'s Not affected on an indirect package's advisory, with the same rules: express brings in debug 2.6.9,
 * which OSV lists under a High advisory. Through the API, signed in. Fictional data only.
 */

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' || method === 'PATCH' ? newId() : undefined)});

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const REDOS = 'GHSA-dbug-1111-aaaa';
const REASON = 'We run debug with DEBUG unset in production, so the vulnerable parser never runs.';

function lockfile(debug: string): string {
  return JSON.stringify({
    name: 'harbor-portal',
    lockfileVersion: 3,
    packages: {
      '': {name: 'harbor-portal', dependencies: {express: '^4.21.0'}},
      'node_modules/express': {version: '4.21.2', dependencies: {debug}},
      'node_modules/debug': {version: debug},
    },
  });
}

describe('[130] Not affected on an indirect package', () => {
  let workspaceId: string;
  let token: string;
  let appId: string;

  beforeEach(async () => {
    t = await createTestDb();
    const debugAdvisory = [{id: REDOS, aliases: ['CVE-2017-16137'], severity: 'HIGH', summary: 'Regular expression denial of service in debug'}];
    vi.stubGlobal('fetch', fakeRegistry({latest: {express: '4.21.2'}, advisories: {'debug@2.6.9': debugAdvisory, 'debug@2.6.10': debugAdvisory}}).fetch);
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    token = (await signIn(t.db, {email: 'morgan@example.test', password: PASSWORD})).token;
    const owner = (await callApi(token, 'POST', '/api/people', {body: {name: 'Ada Owner', email: 'ada@example.test'}})).body.person.id;
    appId = (await callApi(token, 'POST', '/api/apps', {body: {name: 'Harbor Portal', kind: APP_KIND.inHouse, ownerId: owner}})).body.app.id;
    await install('2.6.9');
  }, 60_000);

  afterEach(() => vi.unstubAllGlobals());

  async function install(debug: string): Promise<void> {
    expect((await callApi(token, 'POST', `/api/apps/${appId}/dependencies/import`, {body: lockfile(debug)})).status).toBe(200);
    expect((await callApi(token, 'POST', `/api/apps/${appId}/dependencies/refresh`)).status).toBe(200);
  }

  const debugPackage = async (): Promise<IndirectPackage> => (await callApi(token, 'GET', `/api/apps/${appId}/indirect-packages`)).body.indirectPackages[0];
  const path = async () => `/api/apps/${appId}/indirect-packages/${(await debugPackage()).id}/not-affected`;
  const mark = async (reason = REASON) => callApi(token, 'POST', await path(), {body: {advisoryId: 'cve-2017-16137', reason}});
  const atRisk = async () => ((await callApi(token, 'GET', `/api/apps/${appId}`)).body.app as AppDetail).indirectPackages.atRisk;
  const advisoryPoints = async () => ((await getApp(t.db, workspaceId, appId)).health.dimensions[HEALTH_DIMENSION.dependencies]?.deductions ?? []).filter((row) => row.label.includes('advisory')).length;
  const openNoticeIds = async () => (await listNotices(t.db, workspaceId, {appId, state: NOTICE_STATE.open})).map((notice) => notice.externalId);

  it('AC8: Not affected works on an indirect package\'s advisory with the same rules: a person marks it with a reason, then it counts nowhere and its notice closes naming who; it stops applying when the version installed changes; withdrawn, it counts again', async () => {
    expect({atRisk: await atRisk(), points: await advisoryPoints(), open: await openNoticeIds()}).toEqual({atRisk: 1, points: 1, open: [REDOS]});
    expect((await mark('Fixed ok.')).status, 'a reason says why').toBe(400);

    const marked = await mark();
    expect(marked.status).toBe(201);
    expect((await debugPackage()).advisories[0].notAffected).toMatchObject({advisoryId: REDOS, packageName: 'debug', version: '2.6.9', reason: REASON, decidedBy: 'Morgan Admin', isApplying: true});
    expect({atRisk: await atRisk(), points: await advisoryPoints(), open: await openNoticeIds()}).toEqual({atRisk: 0, points: 0, open: []});
    const [closed] = await t.db.select().from(auditEvents).where(and(eq(auditEvents.appId, appId), eq(auditEvents.action, AUDIT_ACTION.noticeResolved)));
    expect(closed.note).toContain(NOT_AFFECTED_CLOSING_NOTE);
    expect((await mark()).status, 'marked once while it applies').toBe(400);

    await install('2.6.10');
    expect({atRisk: await atRisk(), open: await openNoticeIds()}, 'another version installed: it counts again').toEqual({atRisk: 1, open: [REDOS]});
    await install('2.6.9');
    expect({atRisk: await atRisk(), open: await openNoticeIds()}, 'the recorded version is back: it applies again').toEqual({atRisk: 0, open: []});

    const withdrawn = await callApi(token, 'POST', `${await path()}/withdraw`, {body: {advisoryId: REDOS}});
    expect(withdrawn.status).toBe(200);
    expect({atRisk: await atRisk(), points: await advisoryPoints(), open: await openNoticeIds()}).toEqual({atRisk: 1, points: 1, open: [REDOS]});
    expect((await callApi(token, 'POST', `${await path()}/withdraw`, {body: {advisoryId: REDOS}})).status, 'nothing left to withdraw').toBe(400);
  }, 120_000);
});
