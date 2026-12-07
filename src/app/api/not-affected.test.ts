import {and, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, HEALTH_DIMENSION, HEALTH_STATUS, MEMBER_ROLE, NOTICE_STATE, PACKAGE_STATE} from '@/lib/constants';
import {callApi as callApiOnce, type RequestOptions} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {getApp} from '@/lib/services/apps';
import {listNotices} from '@/lib/services/notices';
import {signIn} from '@/lib/services/sessions';
import {fakeRegistry} from '@/lib/services/test/fake-registry';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {removePersonalData} from '@/lib/services/personal-data';
import {activityDetail, activitySummary} from '@/lib/ui/activity';
import type {AuditEvent, Dependency} from '@/lib/ui/api-client';
import {latestNote, notAffectedNotes, packageState} from '@/lib/ui/app-detail';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));

/**
 * [129] A person marks an advisory Not affected on one package version: OSV lists every npm version of xlsx as affected
 * by two High advisories, though SheetJS ships the fixes outside npm. Through the API, signed in. Fictional data only.
 */

const callApi = (token: string, method: string, url: string, options: RequestOptions = {}) =>
  callApiOnce(token, method, url, {...options, idempotencyKey: options.idempotencyKey ?? (method === 'POST' || method === 'PATCH' ? newId() : undefined)});

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const PROTOTYPE = 'GHSA-4r6h-8v6p-xvw6';
const PROTOTYPE_CVE = 'CVE-2023-30533';
const REDOS = 'GHSA-5pgg-2g8v-p4x9';
const REASON = 'SheetJS ships the fix in 0.19.3 from its own site; we install 0.20.3 from cdn.sheetjs.com.';
const XLSX_ADVISORIES = [
  {id: PROTOTYPE, aliases: [PROTOTYPE_CVE], severity: 'HIGH', summary: 'Prototype Pollution in sheetJS'},
  {id: REDOS, aliases: ['CVE-2024-22363'], severity: 'HIGH', summary: 'SheetJS Regular Expression Denial of Service (ReDoS)'},
];

describe('[129] marking an advisory Not affected on one package version', () => {
  let workspaceId: string;
  let tokens: {admin: string; member: string};
  let reports: string;
  let registry: {latest: Record<string, string>; advisories: Record<string, typeof XLSX_ADVISORIES>};

  beforeEach(async () => {
    t = await createTestDb();
    registry = {
      latest: {xlsx: '0.18.5', '@vendor/xlsx': '0.20.3'},
      advisories: {'xlsx@0.20.3': XLSX_ADVISORIES, 'xlsx@0.20.4': XLSX_ADVISORIES, '@vendor/xlsx@0.20.3': XLSX_ADVISORIES},
    };
    vi.stubGlobal('fetch', fakeRegistry(registry).fetch);
    workspaceId = (await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP)).workspaceId;
    await addUser(t.db, workspaceId, {name: 'Riley Member', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), member: await token('riley@example.test')};
    reports = await appUsingXlsx('Contoso Reports');
  }, 60_000);

  afterEach(() => vi.unstubAllGlobals());

  /** An app with xlsx 0.20.3, checked: both advisories found, their notices open. */
  async function appUsingXlsx(name: string): Promise<string> {
    const owner = (await callApi(tokens.admin, 'POST', '/api/people', {body: {name: `${name} Owner`, email: `${name.split(' ')[0].toLowerCase()}.${newId().slice(0, 6)}@example.test`}})).body.person.id;
    const appId = (await callApi(tokens.admin, 'POST', '/api/apps', {body: {name, kind: APP_KIND.inHouse, ownerId: owner}})).body.app.id;
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${appId}/dependencies`, {body: {name: 'xlsx', currentVersion: '0.20.3'}})).status).toBe(201);
    return appId;
  }

  const xlsx = async (appId = reports): Promise<Dependency> =>
    (await callApi(tokens.admin, 'GET', `/api/apps/${appId}/dependencies`)).body.dependencies.find((row: Dependency) => row.name === 'xlsx');
  const path = async (appId = reports) => `/api/apps/${appId}/dependencies/${(await xlsx(appId)).id}/not-affected`;
  const mark = async (advisoryId: string, reason = REASON, token = tokens.admin, appId = reports) => callApi(token, 'POST', await path(appId), {body: {advisoryId, reason}});
  const withdraw = async (advisoryId: string, token = tokens.admin, appId = reports) => callApi(token, 'POST', `${await path(appId)}/withdraw`, {body: {advisoryId}});
  const advisory = (dependency: Dependency, id: string) => dependency.advisories.find((row) => row.id === id)!;
  const openNoticeIds = async (appId = reports) => (await listNotices(t.db, workspaceId, {appId, state: NOTICE_STATE.open})).map((notice) => notice.externalId);
  const advisoryPoints = async (appId = reports) =>
    ((await getApp(t.db, workspaceId, appId)).health.dimensions[HEALTH_DIMENSION.dependencies]?.deductions ?? []).filter((row) => row.label.includes('advisory')).length;
  const editVersion = async (version: string) =>
    expect((await callApi(tokens.admin, 'PATCH', `/api/apps/${reports}/dependencies/${(await xlsx()).id}`, {body: {currentVersion: version}})).status).toBe(200);

  it('AC1: a person marks one advisory on one package Not affected with a reason (trimmed, 10 to 1000 characters) for the version in use', async () => {
    expect((await mark(PROTOTYPE, 'Fixed ok.')).status).toBe(400);
    expect((await mark(PROTOTYPE, 'x'.repeat(1001))).status).toBe(400);
    const marked = await mark(PROTOTYPE, `  ${REASON}  `);
    expect(marked.status).toBe(201);
    expect(advisory(marked.body.dependency, PROTOTYPE).notAffected).toMatchObject({advisoryId: PROTOTYPE, packageName: 'xlsx', version: '0.20.3', reason: REASON, decidedBy: 'Morgan Admin', isApplying: true});
    expect(advisory(marked.body.dependency, REDOS).notAffected).toBeNull();
  }, 60_000);

  it('AC2: while it applies the advisory counts nowhere: status, score, and its notice closes as an upgrade would and stays closed after the next check', async () => {
    expect(await openNoticeIds()).toEqual(expect.arrayContaining([PROTOTYPE, REDOS]));
    expect(await advisoryPoints()).toBe(2);
    await mark(PROTOTYPE);
    await mark(REDOS);
    expect((await xlsx()).status).not.toBe(HEALTH_STATUS.critical);
    expect(await advisoryPoints()).toBe(0);
    expect(await openNoticeIds()).toEqual([]);
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${reports}/dependencies/refresh`)).status).toBe(200);
    expect(await openNoticeIds()).toEqual([]);
    expect((await xlsx()).status).not.toBe(HEALTH_STATUS.critical);
  }, 60_000);

  it('AC3: when the version changes it stops applying straight away and shows as lapsed; going back to the recorded version makes it apply again', async () => {
    await mark(PROTOTYPE);
    await editVersion('0.20.4');
    const changed = await xlsx();
    expect(advisory(changed, PROTOTYPE).notAffected).toMatchObject({version: '0.20.3', isApplying: false});
    expect(changed.status).toBe(HEALTH_STATUS.critical);
    expect(await openNoticeIds()).toContain(PROTOTYPE);
    await editVersion('0.20.3');
    expect(advisory(await xlsx(), PROTOTYPE).notAffected).toMatchObject({version: '0.20.3', isApplying: true});
    expect(await openNoticeIds()).not.toContain(PROTOTYPE);
  }, 60_000);

  it('AC4: a person withdraws it and the advisory counts again at once', async () => {
    await mark(PROTOTYPE);
    await mark(REDOS);
    const withdrawn = await withdraw(PROTOTYPE);
    expect(withdrawn.status).toBe(200);
    expect(advisory(withdrawn.body.dependency, PROTOTYPE).notAffected).toBeNull();
    expect(withdrawn.body.dependency.status).toBe(HEALTH_STATUS.critical);
    expect(await openNoticeIds()).toEqual([PROTOTYPE]);
    expect(await advisoryPoints()).toBe(1);
  }, 60_000);

  it('AC5: a signed-in Member may mark and withdraw, as they may change a notice\'s status', async () => {
    expect((await mark(PROTOTYPE, REASON, tokens.member)).status).toBe(201);
    expect((await withdraw(PROTOTYPE, tokens.member)).status).toBe(200);
  }, 60_000);

  it('AC6: marking and withdrawing are audit events with who and when; the reason is named by its field, never its words', async () => {
    await mark(PROTOTYPE);
    await withdraw(PROTOTYPE, tokens.member);
    const events = await t.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.workspaceId, workspaceId), eq(auditEvents.appId, reports)));
    const marked = events.find((event) => event.action === AUDIT_ACTION.notAffectedMarked)!;
    const withdrawn = events.find((event) => event.action === AUDIT_ACTION.notAffectedWithdrawn)!;
    expect(marked).toMatchObject({actor: 'Morgan Admin', toValue: PROTOTYPE, note: 'xlsx 0.20.3 (reason recorded)'});
    expect(withdrawn).toMatchObject({actor: 'Riley Member', fromValue: PROTOTYPE, note: 'xlsx 0.20.3'});
    expect(marked.actorUserId).not.toBeNull();
    expect(JSON.stringify(events)).not.toContain('cdn.sheetjs.com');
  }, 60_000);

  it('AC7: refused: an advisory not on the package (404), marking again while one applies, withdrawing one not in force, an id recorded by hand (400), an archived app', async () => {
    expect((await mark('GHSA-0000-0000-0000')).status).toBe(404);
    expect((await mark(PROTOTYPE)).status).toBe(201);
    expect((await mark(PROTOTYPE)).status).toBe(400);
    expect((await withdraw(REDOS)).status).toBe(400);
    const byHand = await callApi(tokens.admin, 'PATCH', `/api/apps/${reports}/dependencies/${(await xlsx()).id}`, {body: {vulnerabilities: ['CVE-2026-1111']}});
    expect(byHand.status).toBe(200);
    expect((await mark('CVE-2026-1111')).status).toBe(400);
    const dependencyPath = await path();
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${reports}/archive`)).status).toBe(200);
    expect((await callApi(tokens.admin, 'POST', dependencyPath, {body: {advisoryId: REDOS, reason: REASON}})).status).toBe(404);
    expect((await callApi(tokens.admin, 'POST', `${dependencyPath}/withdraw`, {body: {advisoryId: PROTOTYPE}})).status).toBe(404);
  }, 60_000);

  it('edge: marked by its alias, the mark still covers the advisory when the next check reports other aliases, and never the other advisory', async () => {
    expect((await mark(PROTOTYPE_CVE)).status).toBe(201);
    registry.advisories['xlsx@0.20.3'] = [{...XLSX_ADVISORIES[0], aliases: [PROTOTYPE_CVE, 'BIT-xlsx-2023-30533']}, XLSX_ADVISORIES[1]];
    vi.stubGlobal('fetch', fakeRegistry(registry).fetch);
    expect((await callApi(tokens.admin, 'POST', `/api/apps/${reports}/dependencies/refresh`)).status).toBe(200);
    const checked = await xlsx();
    expect(advisory(checked, PROTOTYPE).aliases).toContain('BIT-xlsx-2023-30533');
    expect(advisory(checked, PROTOTYPE).notAffected?.isApplying).toBe(true);
    expect(advisory(checked, REDOS).notAffected).toBeNull();
    expect(await openNoticeIds()).toEqual([REDOS]);
  }, 60_000);

  it('edge: two apps on the same package: a mark on one does not cover the other', async () => {
    const ledger = await appUsingXlsx('Fabrikam Ledger');
    await mark(PROTOTYPE);
    expect(advisory(await xlsx(ledger), PROTOTYPE).notAffected).toBeNull();
    expect(await openNoticeIds(ledger)).toContain(PROTOTYPE);
    expect(await advisoryPoints(ledger)).toBe(2);
  }, 60_000);

  it('edge: after a withdrawal a new mark can be made, with the new reason', async () => {
    await mark(PROTOTYPE);
    await withdraw(PROTOTYPE);
    const again = await mark(PROTOTYPE, 'Checked again: the vulnerable parser is not bundled in 0.20.3.');
    expect(again.status).toBe(201);
    expect(advisory(again.body.dependency, PROTOTYPE).notAffected).toMatchObject({reason: 'Checked again: the vulnerable parser is not bundled in 0.20.3.', isApplying: true});
  }, 60_000);

  it('item 9: a registry latest older than the version in use is no upgrade target: the Latest cell notes it, and never "Update available"', async () => {
    await mark(PROTOTYPE);
    await mark(REDOS);
    const dependency = await xlsx();
    expect(dependency).toMatchObject({currentVersion: '0.20.3', latestVersion: '0.18.5', isNewerThanLatest: true});
    expect(packageState(dependency)).toBe(PACKAGE_STATE.upToDate);
    expect(latestNote(dependency)).toBe('The version in use is newer');
    await editVersion('0.18.4');
    expect(latestNote(await xlsx())).toBeNull();
  }, 60_000);

  /** [129] AC10: the note of the latest "stopped reporting" event for the advisory on the app, as the Activity reads it. */
  const closingNote = async (advisoryId: string) => {
    const {events} = (await callApi(tokens.admin, 'GET', `/api/audit-events?appId=${reports}`)).body as {events: {action: string; noticeTitle: string | null; note: string | null; fromValue: string | null}[]};
    const notices = await listNotices(t.db, workspaceId, {appId: reports, state: NOTICE_STATE.all});
    const title = notices.find((notice) => notice.externalId === advisoryId)!.title;
    return events.find((event) => event.action === AUDIT_ACTION.noticeResolved && event.noticeTitle === title)?.note;
  };

  it('AC10: a match closed by a Not affected mark says who marked it and when, named from the mark (never copied into the note), never the reason', async () => {
    await mark(PROTOTYPE);
    const note = await closingNote(PROTOTYPE);
    expect(note).toBe(`marked Not affected by Morgan Admin on ${new Date().toISOString().slice(0, 10)}`);
    expect(note).not.toContain('cdn.sheetjs.com');
    const [stored] = await t.db.select({note: auditEvents.note}).from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.noticeResolved));
    expect(stored.note).not.toContain('Morgan');
  }, 60_000);

  it('AC10: a match closed by an upgrade says the app now uses a version the source does not list', async () => {
    registry.advisories['xlsx@0.20.4'] = [XLSX_ADVISORIES[1]];
    vi.stubGlobal('fetch', fakeRegistry(registry).fetch);
    await editVersion('0.20.4');
    expect(await closingNote(PROTOTYPE)).toBe('Contoso Reports now uses xlsx 0.20.4, which OSV does not list as affected');
  }, 60_000);

  it('AC10: the closing note never claims OSV does not list a version OSV was not asked about', async () => {
    vi.stubGlobal('fetch', fakeRegistry({...registry, isOsvDown: true}).fetch);
    await editVersion('0.20.4');
    expect(await closingNote(PROTOTYPE)).toBe('Contoso Reports now uses xlsx 0.20.4, not yet checked by OSV');
  }, 60_000);

  it('AC10: a match closed because the package was removed says the app no longer uses it', async () => {
    expect((await callApi(tokens.admin, 'DELETE', `/api/apps/${reports}/dependencies/${(await xlsx()).id}`)).status).toBe(204);
    expect(await closingNote(PROTOTYPE)).toBe('Contoso Reports no longer uses xlsx');
  }, 60_000);

  it('AC6: the Activity line names who, the advisory, the package and version, and the app, never "a notice"', async () => {
    await mark(PROTOTYPE);
    await withdraw(PROTOTYPE, tokens.member);
    const {events} = (await callApi(tokens.admin, 'GET', `/api/audit-events?appId=${reports}`)).body as {events: AuditEvent[]};
    const lines = events.filter((event) => event.action === AUDIT_ACTION.notAffectedMarked || event.action === AUDIT_ACTION.notAffectedWithdrawn).map(activitySummary);
    expect(lines).toEqual(
      expect.arrayContaining([
        `Morgan Admin marked ${PROTOTYPE} Not affected on xlsx 0.20.3 (reason recorded) in Contoso Reports`,
        `Riley Member withdrew the Not affected mark on ${PROTOTYPE} for xlsx 0.20.3 in Contoso Reports`,
      ]),
    );
    expect(lines.join(' ')).not.toContain('a notice');
  }, 60_000);

  it('[160] the Activity list shows each mark with the reason the person gave, read from its record; the trail never stores the words', async () => {
    const again = 'Checked again: the vulnerable parser is not bundled in 0.20.3.';
    await mark(PROTOTYPE);
    await withdraw(PROTOTYPE, tokens.member);
    await mark(PROTOTYPE, again);
    const {events} = (await callApi(tokens.admin, 'GET', `/api/audit-events?appId=${reports}`)).body as {events: AuditEvent[]};
    const marks = events.filter((event) => event.action === AUDIT_ACTION.notAffectedMarked);
    // Newest first: each mark keeps its own reason, not the latest one.
    expect(marks.map((event) => event.reason)).toEqual([again, REASON]);
    expect(activityDetail(marks[1])).toContain(`Reason: ${REASON}`);
    expect(events.find((event) => event.action === AUDIT_ACTION.notAffectedWithdrawn)?.reason).toBeNull();
    const stored = await t.db.select().from(auditEvents).where(eq(auditEvents.appId, reports));
    expect(JSON.stringify(stored)).not.toContain('cdn.sheetjs.com');
  }, 60_000);

  it('rule: the reason is counted in whole characters, as the database counts them: an emoji is one', async () => {
    // "Fixed " and two emoji: 8 characters (10 UTF-16 units), too short. 600 emoji: 600 characters (1200 units), allowed.
    const short = await mark(PROTOTYPE, 'Fixed 👍👍');
    expect(short.status).toBe(400);
    expect(short.body.error).toMatch(/10 to 1000 characters/);
    expect((await mark(PROTOTYPE, '🔒'.repeat(1001))).status).toBe(400);
    expect((await mark(PROTOTYPE, '🔒'.repeat(600))).status).toBe(201);
  }, 60_000);

  it('rule: a reason the database refuses is a 400 with the same words, never a 500', async () => {
    await t.client.query('alter table dependency_not_affected drop constraint dependency_not_affected_reason_length');
    await t.client.query('alter table dependency_not_affected add constraint dependency_not_affected_reason_length check (char_length(reason) between 10 and 20)');
    const refused = await mark(PROTOTYPE);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/10 to 1000 characters/);
  }, 60_000);

  it('rule: a mark covers that package only: renaming the package lapses it, and the advisory counts again', async () => {
    await mark(PROTOTYPE);
    const dependency = await xlsx();
    expect((await callApi(tokens.admin, 'PATCH', `/api/apps/${reports}/dependencies/${dependency.id}`, {body: {name: '@vendor/xlsx'}})).status).toBe(200);
    const renamed = (await callApi(tokens.admin, 'GET', `/api/apps/${reports}/dependencies`)).body.dependencies[0] as Dependency;
    expect(renamed).toMatchObject({name: '@vendor/xlsx', currentVersion: '0.20.3'});
    expect(advisory(renamed, PROTOTYPE).notAffected).toMatchObject({packageName: 'xlsx', version: '0.20.3', isApplying: false});
    expect(notAffectedNotes(renamed).map((note) => note.text)).toEqual([`${PROTOTYPE}: marked Not affected on xlsx 0.20.3, lapsed: package changed`]);
    expect(await openNoticeIds()).toEqual(expect.arrayContaining([PROTOTYPE, REDOS]));
    expect(await advisoryPoints()).toBe(2);
  }, 60_000);

  it('rule: once the marker\'s personal data is removed, the mark and the note of the notice it closed say "Removed person", never their name', async () => {
    await mark(PROTOTYPE);
    const person = (await callApi(tokens.admin, 'POST', '/api/people', {body: {name: 'Morgan Admin', email: 'morgan@example.test'}})).body.person;
    await removePersonalData(t.db, workspaceId, person.id, SYSTEM_ACTOR);
    const record = advisory(await xlsx(), PROTOTYPE).notAffected!;
    expect(record).toMatchObject({decidedBy: 'Removed person', isApplying: true});
    expect(notAffectedNotes(await xlsx())[0].text).not.toContain('Morgan');
    expect(await closingNote(PROTOTYPE)).toBe(`marked Not affected by Removed person on ${new Date().toISOString().slice(0, 10)}`);
  }, 60_000);

  it('rule: a refresh counts only the advisories that count: one marked Not affected is left out', async () => {
    await mark(PROTOTYPE);
    const refreshed = await callApi(tokens.admin, 'POST', `/api/apps/${reports}/dependencies/refresh`);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refresh).toEqual({checked: 1, notFound: 0, unavailable: 0, invalidVersion: 0, advisories: 1});
  }, 60_000);

  it('security: the reason is never written to the logs', async () => {
    const logged: unknown[] = [];
    for (const level of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args));
    }
    await mark(PROTOTYPE);
    await mark(PROTOTYPE);
    await withdraw(PROTOTYPE);
    expect(JSON.stringify(logged)).not.toContain('cdn.sheetjs.com');
    vi.restoreAllMocks();
  }, 60_000);
});
