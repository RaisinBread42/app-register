import {readFileSync} from 'node:fs';
import {and, eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {AUDIT_ACTION, CIMA_REPORT_KIND, ENTITY_ROLE, LICENCE_TYPE, MEMBER_ROLE, REMOVED_PERSON_NAME} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {newId} from '@/lib/db/ids';
import {auditEvents, cimaReportSnapshotFiles, cimaReportSnapshotOwners, cimaReportSnapshots, legalEntities, memberships, users, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin, removeUser} from '@/lib/services/users';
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
  let morganUserId: string;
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
  const kept = async (personId: string, who: Who = 'morgan'): Promise<number> => {
    const call = await as(who, 'GET', `/api/people/${personId}/remove-personal-data`);
    expect(call.status, JSON.stringify(call.body)).toBe(200);
    return call.body.approvedReportSnapshots;
  };
  const remove = async (personId: string) => {
    const call = await as('morgan', 'POST', `/api/people/${personId}/remove-personal-data`);
    expect(call.status, JSON.stringify(call.body)).toBe(200);
    return call.body;
  };
  /**
   * An approved snapshot written straight to the database, without drawing its PDFs: who generated it, its cover owner and
   * one risk register row name `name`. For the cases about which snapshots are counted, not how one is made (AC4 is that).
   */
  const insertApproved = async (workspaceId: string, entityId: string, name: string): Promise<string> => {
    const id = newId();
    const now = new Date();
    await t.db.insert(cimaReportSnapshots).values({id, workspaceId, entityId, legalName: 'Fabrikam Funds Ltd', asOf: '2026-12-01', generatedByName: name, generatedAt: now});
    await t.db.insert(cimaReportSnapshotOwners).values({id: newId(), workspaceId, entityId, snapshotId: id, position: 0, name});
    const csv = Buffer.from(`Record id,Owner\nrisk-1,${name}\n`, 'utf8');
    await t.db.insert(cimaReportSnapshotFiles).values({id: newId(), workspaceId, entityId, snapshotId: id, reportKind: CIMA_REPORT_KIND.risks, rowCount: 1, csv, csvSha256: sha256Hex(csv)});
    await t.db.update(cimaReportSnapshots).set({approvedByName: 'Bo Approver', approvedAt: now}).where(eq(cimaReportSnapshots.id, id));
    return id;
  };
  /** Another workspace, Fabrikam, with one legal entity. */
  const otherWorkspace = async (): Promise<{workspaceId: string; entityId: string}> => {
    const workspaceId = newId();
    const entityId = newId();
    await t.db.insert(workspaces).values({id: workspaceId, name: 'Fabrikam', slug: 'fabrikam'});
    await t.db.insert(legalEntities).values({id: entityId, workspaceId, legalName: 'Fabrikam Funds Ltd', licenceType: LICENCE_TYPE.corporateServices});
    return {workspaceId, entityId};
  };
  const snapshotExists = async (id: string) => (await t.db.select({id: cimaReportSnapshots.id}).from(cimaReportSnapshots).where(eq(cimaReportSnapshots.id, id))).length === 1;
  const removalEvents = async (personId: string) =>
    t.db.select().from(auditEvents).where(and(eq(auditEvents.action, AUDIT_ACTION.personDataRemoved), eq(auditEvents.subjectId, personId)));

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceA = first.workspaceId;
    morganUserId = first.userId;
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
    // Named nowhere: "Dana Lea" is only part of "Dana Leaver", and a cell must be the whole name.
    const nobody = await addPerson('Dana Lea', 'dana.lea@example.test');
    expect({register: await kept(dana.id), coverOwner: await kept(morgan.id), approver: await kept(riley.id), nowhere: await kept(nobody.id)}).toEqual({
      register: 1,
      coverOwner: 1,
      approver: 1,
      nowhere: 0,
    });
    expect(removalDescription(1)).toContain('1 approved CIMA inspection report snapshot holds their current name. It keeps it: approved reports are the regulator’s record.');
    expect(removalDescription(3)).toContain('3 approved CIMA inspection report snapshots hold their current name. They keep it');
    expect(removalDescription(0)).not.toMatch(/approved|regulator/);
  });

  it('AC3: the removal answers with that count, and its audit event records the number, never a name; a repeat answers the same', async () => {
    await approved();
    await insertApproved(workspaceA, entity, 'Dana Leaver');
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
    await insertApproved(workspaceA, entity, 'Dana Leaver');
    const erin = await addPerson('Erin Draftonly', 'erin@example.test');
    await addRisk('Key person dependency', erin.id);
    const onlyDraft = await draft();
    expect(await kept(erin.id)).toBe(0);
    expect((await remove(erin.id)).approvedReportSnapshots).toBe(0);
    expect((await removalEvents(erin.id))[0].toValue).toBe('0');
    expect(await snapshotExists(onlyDraft)).toBe(false);
  });

  it('edge: an approved snapshot of another workspace naming someone of the same name is not counted', async () => {
    await insertApproved(workspaceA, entity, 'Dana Leaver');
    const fabrikam = await otherWorkspace();
    await insertApproved(fabrikam.workspaceId, fabrikam.entityId, 'Dana Leaver');
    expect(await kept(dana.id)).toBe(1);
  });

  it('security: the count never depends on a sign-in account that belongs only to another workspace', async () => {
    const fabrikam = await otherWorkspace();
    const quinn = newId();
    await t.db.insert(users).values({id: quinn, name: 'Quinn Hidden', email: 'quinn@fabrikam.test', passwordHash: 'not-a-password-hash'});
    await t.db.insert(memberships).values({id: newId(), workspaceId: fabrikam.workspaceId, userId: quinn, role: MEMBER_ROLE.admin});
    // Workspace A guesses the name: its approved snapshot names "Quinn Hidden", and a person of A gets Quinn's email.
    await insertApproved(workspaceA, entity, 'Quinn Hidden');
    const probe = await addPerson('Probe Person', 'quinn@fabrikam.test');
    // An account of this workspace is used: Casey signs in as "Casey Contributor", and People has them as "C. Contributor".
    await insertApproved(workspaceA, entity, 'Casey Contributor');
    const casey = await addPerson('C. Contributor', 'casey@example.test');
    expect({otherWorkspaceAccount: await kept(probe.id), thisWorkspaceAccount: await kept(casey.id)}).toEqual({otherWorkspaceAccount: 0, thisWorkspaceAccount: 1});
  });

  it('edge: a leaver whose sign-in access was removed first is still counted on the name they signed in with', async () => {
    // People has Morgan as "M. Admin"; Morgan signs in as "Morgan Admin", the name an approved snapshot's cover holds.
    const leaver = await addPerson('M. Admin', 'morgan@example.test');
    await insertApproved(workspaceA, entity, 'Morgan Admin');
    expect(await kept(leaver.id, 'casey')).toBe(1);
    // The usual leaver order: their sign-in access goes first, their personal data after.
    await removeUser(t.db, workspaceA, morganUserId, SYSTEM_ACTOR);
    expect(await kept(leaver.id, 'casey')).toBe(1);
  });

  it('edge: a person named twice in one snapshot is counted once', async () => {
    await addRisk('Backup restore untested', dana.id);
    await approved();
    expect(await kept(dana.id)).toBe(1);
  });

  it('edge: the count matches the person’s current name: a snapshot approved before they were renamed is not counted, and keeps the old name', async () => {
    const before = await insertApproved(workspaceA, entity, 'Dana Leaver');
    expect((await as('morgan', 'PATCH', `/api/people/${dana.id}`, {name: 'Dana Smith'})).status).toBe(200);
    expect(await kept(dana.id)).toBe(0);
    expect((await remove(dana.id)).approvedReportSnapshots).toBe(0);
    const [snapshot] = await t.db.select({name: cimaReportSnapshots.generatedByName}).from(cimaReportSnapshots).where(eq(cimaReportSnapshots.id, before));
    expect(snapshot.name).toBe('Dana Leaver');
  });
});
