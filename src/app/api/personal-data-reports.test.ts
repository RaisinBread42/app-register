import {readFileSync} from 'node:fs';
import {and, eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {AUDIT_ACTION, CIMA_REPORT_KIND, ENTITY_ROLE, LICENCE_TYPE, MEMBER_ROLE, REMOVED_PERSON_NAME} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, cimaReportSnapshotFiles, cimaReportSnapshots, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {removalDescription} from '@/lib/ui/personal-data';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));

/**
 * [140] The product owner's decision (6 Dec 2026): approved CIMA inspection report snapshots keep the names they hold
 * after a person's personal-data removal, as the regulator's record; drafts are still deleted ([106]). Through the routes
 * (PGlite), checked against the OpenAPI spec. Fictional names and example.test addresses only.
 */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

type Who = 'morgan' | 'casey' | 'riley';
type Person = {id: string; name: string};

describe('[140] approved inspection reports keep the names they hold after a personal-data removal', () => {
  let tokens: Record<Who, string>;
  let workspaceA: string;
  let entity: string;
  let dana: Person;

  const as = (who: Who, method: string, url: string, body?: unknown) => callApi(tokens[who], method, url, {body});
  const base = () => `/api/cima/entities/${entity}`;
  const addPerson = async (name: string, email: string): Promise<Person> => (await as('morgan', 'POST', '/api/people', {name, email})).body.person;
  const addRisk = async (title: string, ownerId: string) => expect((await as('morgan', 'POST', `${base()}/risks`, {title, ownerId})).status).toBe(201);
  /** Casey generates a snapshot of the entity's reports as they stand now: a draft. */
  const draft = async (): Promise<string> => {
    const call = await as('casey', 'POST', `${base()}/report-snapshots`);
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.snapshot.id;
  };
  /** Casey generates it and Riley, someone else, approves it. */
  const approved = async (): Promise<string> => {
    const id = await draft();
    expect((await as('riley', 'POST', `${base()}/report-snapshots/${id}/approve`)).status).toBe(200);
    return id;
  };
  const kept = async (personId: string): Promise<number> => {
    const call = await as('morgan', 'GET', `/api/people/${personId}/remove-personal-data`);
    expect(call.status, JSON.stringify(call.body)).toBe(200);
    return call.body.approvedReportSnapshots;
  };
  const remove = async (personId: string) => {
    const call = await as('morgan', 'POST', `/api/people/${personId}/remove-personal-data`);
    expect(call.status, JSON.stringify(call.body)).toBe(200);
    return call.body;
  };
  const snapshotExists = async (id: string) => (await t.db.select({id: cimaReportSnapshots.id}).from(cimaReportSnapshots).where(eq(cimaReportSnapshots.id, id))).length === 1;
  const removalEvents = async (personId: string) =>
    t.db.select().from(auditEvents).where(and(eq(auditEvents.action, AUDIT_ACTION.personDataRemoved), eq(auditEvents.subjectId, personId)));

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceA = first.workspaceId;
    for (const [name, email] of [
      ['Casey Contributor', 'casey@example.test'],
      ['Riley Reviewer', 'riley@example.test'],
    ]) {
      await addUser(t.db, workspaceA, {name, email, password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    }
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {morgan: await token('morgan@example.test'), casey: await token('casey@example.test'), riley: await token('riley@example.test')};
    entity = (await as('morgan', 'POST', '/api/cima/entities', {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: first.userId})).body.entity.id;
    dana = await addPerson('Dana Leaver', 'dana@example.test');
    await addRisk('Single hosting region', dana.id);
  });

  it('AC1: the decision is recorded with its date and reason in the decision log, and in the personal-data notes', () => {
    const decision = readFileSync('docs/product/gap-analysis.md', 'utf8')
      .split('\n')
      .find((line) => line.includes('[140]'));
    expect(decision).toMatch(/6 Dec 2026/);
    expect(decision).toMatch(/approved inspection report/i);
    expect(decision).toMatch(/regulator/i);
    for (const notes of ['docs/api.md', 'README.md']) {
      expect(readFileSync(notes, 'utf8'), notes).toMatch(/\[140\][^\n]*approved/i);
    }
  });

  it('AC2: before confirming, the removal step says how many approved inspection reports name the person (in a register, on the cover, as approver) and that they keep the name; nothing when none', async () => {
    await approved();
    const morgan = await addPerson('Morgan Admin', 'morgan@example.test');
    const riley = await addPerson('Riley Reviewer', 'riley@example.test');
    const nobody = await addPerson('Ola Nowhere', 'ola@example.test');
    expect({register: await kept(dana.id), coverOwner: await kept(morgan.id), approver: await kept(riley.id), nowhere: await kept(nobody.id)}).toEqual({
      register: 1,
      coverOwner: 1,
      approver: 1,
      nowhere: 0,
    });
    expect(removalDescription(1)).toContain('1 approved snapshot of CIMA inspection reports names them. It keeps the name: an approved report is a regulatory record.');
    expect(removalDescription(3)).toContain('3 approved snapshots of CIMA inspection reports name them. They keep the name');
    expect(removalDescription(0)).not.toMatch(/approved|regulatory/);
  });

  it('AC3: the removal answers with that count, and its audit event records the number, never a name; a repeat answers the same', async () => {
    await approved();
    await approved();
    const removed = await remove(dana.id);
    expect(removed).toEqual({person: expect.objectContaining({id: dana.id, name: REMOVED_PERSON_NAME}), approvedReportSnapshots: 2});
    const [event] = await removalEvents(dana.id);
    expect({toValue: event.toValue, fromValue: event.fromValue, note: event.note}).toEqual({toValue: '2', fromValue: null, note: null});
    expect(JSON.stringify(event)).not.toMatch(/Dana|dana@example/);
    expect(await remove(dana.id)).toEqual(removed);
    expect(await removalEvents(dana.id)).toHaveLength(1);
  });

  it('AC4: the decision holds: an approved snapshot keeps the removed person’s name as generator, cover owner and register owner, its PDFs unchanged; a draft is deleted', async () => {
    const casey = await addPerson('Casey Contributor', 'casey@example.test');
    const caseyUser = (await as('morgan', 'GET', '/api/users')).body.users.find((user: {email: string}) => user.email === 'casey@example.test').id;
    expect((await as('morgan', 'POST', `${base()}/roles`, {userId: caseyUser, role: ENTITY_ROLE.complianceOwner})).status).toBe(201);
    await addRisk('Vendor lock-in', casey.id);
    const keptId = await approved();
    const files = async (id: string) =>
      t.db.select({kind: cimaReportSnapshotFiles.reportKind, csv: cimaReportSnapshotFiles.csv, pdfSha256: cimaReportSnapshotFiles.pdfSha256}).from(cimaReportSnapshotFiles).where(eq(cimaReportSnapshotFiles.snapshotId, id));
    const before = await files(keptId);
    const deleted = await draft();

    await remove(casey.id);
    const listed = (await as('morgan', 'GET', `${base()}/report-snapshots`)).body.snapshots;
    expect(listed).toEqual([expect.objectContaining({id: keptId, generatedByName: 'Casey Contributor', approvedByName: 'Riley Reviewer'})]);
    expect(await snapshotExists(deleted)).toBe(false);
    const after = await files(keptId);
    expect(after.map((file) => file.pdfSha256).sort()).toEqual(before.map((file) => file.pdfSha256).sort());
    const risks = after.find((file) => file.kind === CIMA_REPORT_KIND.risks);
    expect(Buffer.from(risks!.csv).toString('utf8')).toContain('Casey Contributor');
    const preview = (await as('morgan', 'GET', `${base()}/reports/${CIMA_REPORT_KIND.risks}?snapshot=${keptId}`)).body.report;
    expect(JSON.stringify(preview.cover)).toContain('Casey Contributor');
  });

  it('edge: a person named only in a draft is counted 0, and the draft is deleted with their data', async () => {
    await approved();
    const erin = await addPerson('Erin Draftonly', 'erin@example.test');
    await addRisk('Key person dependency', erin.id);
    const onlyDraft = await draft();
    expect(await kept(erin.id)).toBe(0);
    expect((await remove(erin.id)).approvedReportSnapshots).toBe(0);
    expect((await removalEvents(erin.id))[0].toValue).toBe('0');
    expect(await snapshotExists(onlyDraft)).toBe(false);
  });

  it('edge: an approved snapshot of another workspace naming someone of the same name is not counted', async () => {
    await approved();
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    for (const [name, email] of [
      ['Blake Admin', 'blake@example.test'],
      ['Bo Approver', 'bo@example.test'],
    ]) {
      await addUser(t.db, workspaceB, {name, email, password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    }
    const blake = (await signIn(t.db, {email: 'blake@example.test', password: PASSWORD})).token;
    const bo = (await signIn(t.db, {email: 'bo@example.test', password: PASSWORD})).token;
    const entityB = (await callApi(blake, 'POST', '/api/cima/entities', {body: {legalName: 'Fabrikam Funds Ltd', licenceType: LICENCE_TYPE.corporateServices}})).body.entity.id;
    const danaB = (await callApi(blake, 'POST', '/api/people', {body: {name: 'Dana Leaver', email: 'dana@example.test'}})).body.person;
    expect((await callApi(blake, 'POST', `/api/cima/entities/${entityB}/risks`, {body: {title: 'Fabrikam hosting', ownerId: danaB.id}})).status).toBe(201);
    const snapshotB = (await callApi(blake, 'POST', `/api/cima/entities/${entityB}/report-snapshots`)).body.snapshot.id;
    expect((await callApi(bo, 'POST', `/api/cima/entities/${entityB}/report-snapshots/${snapshotB}/approve`)).status).toBe(200);
    expect(await kept(dana.id)).toBe(1);
  });

  it('edge: a person named twice in one snapshot is counted once', async () => {
    await addRisk('Backup restore untested', dana.id);
    await approved();
    expect(await kept(dana.id)).toBe(1);
  });

  it('edge: a name that is only part of another (Dana Lea in Dana Leaver) is not counted', async () => {
    await approved();
    const lea = await addPerson('Dana Lea', 'dana.lea@example.test');
    expect(await kept(lea.id)).toBe(0);
  });
});
