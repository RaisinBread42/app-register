import {readFileSync} from 'node:fs';
import {createServer, type AddressInfo, type Server} from 'node:net';
import path from 'node:path';
import {and, eq} from 'drizzle-orm';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import CimaEvidencePage from '@/app/(register)/governance/cima/[entityId]/evidence/page';
import {GET as downloadPage} from '@/app/(register)/governance/cima/[entityId]/evidence/[evidenceId]/download/route';
import {
  API_HEADER,
  AUDIT_ACTION,
  CONTROL_STATUS,
  DATA_CLASSIFICATION,
  DOWNLOAD_CSP,
  ENTITY_ROLE,
  ENV,
  FETCH_SITE,
  EVIDENCE_DOWNLOAD_LINK_MS,
  EVIDENCE_DOWNLOAD_RATE_LIMIT,
  EVIDENCE_FILE_MAX_BYTES,
  EVIDENCE_GAP,
  EVIDENCE_STATE,
  EVIDENCE_UPLOAD_RATE_LIMIT,
  FINDING_CLOSURE,
  FINDING_SEVERITY,
  FINDING_STATUS,
  LICENCE_TYPE,
  MEMBER_ROLE,
  NOSNIFF,
  NO_STORE,
  OCTET_STREAM,
  PACK_KEY,
  REMOVED_PERSON_NAME,
  RETEST_RESULT,
  SCAN_STATUS,
  type EntityRole,
} from '@/lib/constants';
import {openApiSpec} from '@/lib/api/openapi';
import {callApi, fetchFromRoutes} from '@/lib/api/test/client';
import {todayIn} from '@/lib/contract-dates';
import {parseCsv} from '@/lib/csv';
import {newId} from '@/lib/db/ids';
import {auditEvents, evidenceVersions, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {addDaysIso} from '@/lib/notice-alerts';
import {SYSTEM_ACTOR, userActor} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createDownloadLink} from '@/lib/services/cima-evidence';
import {listEntityControls} from '@/lib/services/control-packs';
import {createPerson} from '@/lib/services/people';
import {removePersonalData} from '@/lib/services/personal-data';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin, removeUser} from '@/lib/services/users';
import {readStoredZip} from '@/lib/zip';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
let cookieToken = '';
vi.mock('next/headers', () => ({cookies: async () => ({get: () => ({value: cookieToken}), set: vi.fn(), delete: vi.fn()})}));

/** [95] The CIMA evidence vault and findings through the routes (PGlite), answers checked against the OpenAPI spec. Fictional names, files and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const REVIEW_NOTE = 'Checked every clause against the April 2023 PDFs.';
const TIME_ZONE = 'America/Cayman';
const DAY_MS = 86_400_000;
const CONTROL_REF = 'CIMA-R1-6.5.1';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Title (Harbour restore test, fictional) >> endobj\n%%EOF\n');
const PDF_V2 = Buffer.from('%PDF-1.7\n1 0 obj << /Title (Harbour restore test, second run) >> endobj\n%%EOF\n');
/** The fake scanner reports any file holding this marker as infected. */
const MALWARE_MARKER = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE';
const INFECTED_PDF = Buffer.from(`%PDF-1.7\n${MALWARE_MARKER}\n%%EOF\n`);
const LOG = Buffer.from('2026-11-30 restore of the client database completed in 42 minutes\n');

/** One stored part of a ZIP: its local file header (name length at byte 26, name from byte 30), then its content. */
function zipPart(name: string, content: string): Buffer {
  const header = Buffer.alloc(30);
  const body = Buffer.from(content);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt32LE(body.length, 18);
  header.writeUInt32LE(body.length, 22);
  header.writeUInt16LE(Buffer.byteLength(name), 26);
  return Buffer.concat([header, Buffer.from(name), body]);
}
/** A fictional DOCX: a ZIP holding [Content_Types].xml. A ZIP signature with anything after it is not one. */
const DOCX = Buffer.concat([zipPart('[Content_Types].xml', '<Types/>'), zipPart('word/document.xml', '<w:document>Restore policy, fictional</w:document>')]);
const ZIP_JUNK = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('MZ not really a document')]);
const INSTREAM = Buffer.from('zINSTREAM\0', 'latin1');
const NOT_FOUND_PAGE = 'NEXT_HTTP_ERROR_FALLBACK;404';
/** Words the vault never uses about an entity: it keeps records, it does not judge them. */
const VERDICTS = /compliant|certified|CIMA-approved/i;

type Holder = 'owner' | 'contributor' | 'reviewer' | 'auditor';
const HOLDERS: [Holder, EntityRole, string, string][] = [
  ['owner', ENTITY_ROLE.complianceOwner, 'Olive Owner', 'olive@example.test'],
  ['contributor', ENTITY_ROLE.contributor, 'Casey Contributor', 'casey@example.test'],
  ['reviewer', ENTITY_ROLE.independentReviewer, 'Ivy Reviewer', 'ivy@example.test'],
  ['auditor', ENTITY_ROLE.readOnlyAuditor, 'Ada Auditor', 'ada@example.test'],
];

/** The file one INSTREAM request carried, or null until its zero-length end has arrived. */
function instreamFile(data: Buffer): Buffer | null {
  let offset = INSTREAM.length;
  const parts: Buffer[] = [];
  while (offset + 4 <= data.length) {
    const length = data.readUInt32BE(offset);
    offset += 4;
    if (length === 0) {
      return Buffer.concat(parts);
    }
    if (offset + length > data.length) {
      return null;
    }
    parts.push(data.subarray(offset, offset + length));
    offset += length;
  }
  return null;
}

/** A fake clamd on 127.0.0.1: it answers INSTREAM as clamd does, FOUND for a file with the marker, and keeps what it was sent. */
async function fakeClamd(): Promise<{address: string; scanned: Buffer[]; commands: string[]; server: Server}> {
  const scanned: Buffer[] = [];
  const commands: string[] = [];
  const server = createServer((socket) => {
    let data = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      if (data.length < INSTREAM.length) return;
      const command = data.subarray(0, INSTREAM.length);
      if (!command.equals(INSTREAM)) {
        socket.end('UNKNOWN COMMAND\0');
        return;
      }
      const file = instreamFile(data);
      if (file) {
        commands.push(command.toString('latin1'));
        scanned.push(file);
        socket.end(file.includes(MALWARE_MARKER) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {address: `127.0.0.1:${(server.address() as AddressInfo).port}`, scanned, commands, server};
}

describe('[95] CIMA evidence vault and findings', () => {
  let workspaceA: string;
  let tokens: Record<Holder | 'admin' | 'otherAdmin', string>;
  let userIds: Record<Holder, string>;
  let keyA: string;
  let harbour: string;
  let today: string;
  let clamd: Awaited<ReturnType<typeof fakeClamd>> | null;

  const base = (entity = harbour) => `/api/cima/entities/${entity}`;
  const controls = async (token = tokens.owner) => (await callApi(token, 'GET', `${base()}/controls`)).body.controls as {id: string; controlRef: string; status: string; evidence: string; linkedEvidence: unknown[]; openFindings: unknown[]}[];
  const control = async (ref = CONTROL_REF) => (await controls()).find((row) => row.controlRef === ref)!;
  /** Loads, reviews and publishes the CIMA pack as the compliance owner; every control that asks for something becomes applicable. */
  const activate = async () => {
    const packId = (await callApi(tokens.owner, 'POST', `${base()}/packs`, {body: {packKey: PACK_KEY.cimaCyber2023}})).body.pack.id;
    expect((await callApi(tokens.owner, 'POST', `${base()}/packs/${packId}/review`, {body: {note: REVIEW_NOTE}})).status).toBe(200);
    expect((await callApi(tokens.owner, 'POST', `${base()}/packs/${packId}/publish`, {body: {markObligationsApplicable: true}})).status).toBe(200);
    return (await control()).id;
  };
  const fileOf = (name: string, bytes: Buffer) => ({name, contentBase64: bytes.toString('base64')});
  const add = (body: object, token = tokens.contributor) =>
    callApi(token, 'POST', `${base()}/evidence`, {body: {title: 'Backup restore test', collectedOn: today, expiresOn: addDaysIso(today, 365), ...body}});
  const evidence = async (id: string, token = tokens.owner) => (await callApi(token, 'GET', `${base()}/evidence/${id}`)).body.evidence;
  const scanWithClamd = async () => {
    clamd = await fakeClamd();
    vi.stubEnv(ENV.clamavAddress, clamd.address);
  };
  const linkFor = (id: string, token = tokens.auditor, body: object = {}) => callApi(token, 'POST', `${base()}/evidence/${id}/download-links`, {body});
  const openFinding = (body: object = {}, token = tokens.contributor) =>
    callApi(token, 'POST', `${base()}/findings`, {body: {title: 'Restore took longer than the RTO', severity: FINDING_SEVERITY.high, source: 'Internal audit', ...body}});
  const signInPagesAs = (token: string) => {
    vi.stubEnv(ENV.appUrl, 'http://register.test');
    vi.stubGlobal('fetch', fetchFromRoutes);
    cookieToken = token;
  };
  const page = (query: Record<string, string> = {}) => CimaEvidencePage({params: Promise.resolve({entityId: harbour}), searchParams: Promise.resolve(query)});
  const eventsOf = async (subjectId: string) =>
    (await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, subjectId)).orderBy(auditEvents.occurredAt, auditEvents.id)).map(({action, fromValue, toValue, note, actor}) => ({action, fromValue, toValue, note, actor}));

  beforeEach(async () => {
    t = await createTestDb();
    clamd = null;
    today = todayIn(TIME_ZONE, new Date());
    ({workspaceId: workspaceA} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP));
    userIds = {} as Record<Holder, string>;
    for (const [holder, , name, email] of HOLDERS) {
      userIds[holder] = await addUser(t.db, workspaceA, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    }
    const workspaceB = newId();
    await t.db.insert(workspaces).values({id: workspaceB, name: 'Fabrikam', slug: 'fabrikam'});
    await addUser(t.db, workspaceB, {name: 'Blake Admin', email: 'blake@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {admin: await token('morgan@example.test'), otherAdmin: await token('blake@example.test')} as typeof tokens;
    for (const [holder, , , email] of HOLDERS) {
      tokens[holder] = await token(email);
    }
    keyA = (await createApiKey(t.db, workspaceA, 'Admin script')).key;
    harbour = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: userIds.owner}})).body.entity.id;
    for (const [holder, role] of HOLDERS.slice(1)) {
      expect((await callApi(tokens.admin, 'POST', `${base()}/roles`, {body: {userId: userIds[holder], role}})).status).toBe(201);
    }
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await new Promise<void>((resolve) => (clamd ? clamd.server.close(() => resolve()) : resolve()));
  });

  it('AC1: evidence records its title, source, scope, owner, collection date, expiry, SHA-256 checksum, version, classification and reviewer; it is a file (kept as bytes) or a link, linked to controls and assets', async () => {
    const controlId = await activate();
    const person = await createPerson(t.db, workspaceA, {name: 'Avery Owner', email: 'avery@example.test'});
    const app = (await callApi(keyA, 'POST', '/api/apps', {body: {name: 'Harbour Backup Vault', kind: 'saas', ownerId: person.id}})).body.app;
    const asset = (await callApi(tokens.contributor, 'POST', `${base()}/assets`, {body: {appId: app.id}})).body.asset;
    const added = await add({
      title: 'Quarterly restore test',
      source: 'Backup tool report',
      scope: 'Client database, production',
      ownerUserId: userIds.contributor,
      classification: DATA_CLASSIFICATION.confidential,
      collectedOn: addDaysIso(today, -2),
      expiresOn: addDaysIso(today, 90),
      file: fileOf('restore-test.pdf', PDF),
      controlIds: [controlId],
      assetIds: [asset.id],
    });
    expect(added.status).toBe(201);
    expect(added.body.evidence).toMatchObject({
      title: 'Quarterly restore test',
      source: 'Backup tool report',
      scope: 'Client database, production',
      owner: {id: userIds.contributor, name: 'Casey Contributor'},
      classification: DATA_CLASSIFICATION.confidential,
      controlRefs: [CONTROL_REF],
      assets: [{id: asset.id, name: 'Harbour Backup Vault'}],
      current: {version: 1, kind: 'file', collectedOn: addDaysIso(today, -2), expiresOn: addDaysIso(today, 90), fileName: 'restore-test.pdf', contentType: 'application/pdf', sizeBytes: PDF.length, sha256: sha256Hex(PDF), addedByName: 'Casey Contributor', reviewedByName: null},
    });
    const [stored] = await t.db.select({bytes: evidenceVersions.bytes}).from(evidenceVersions).where(eq(evidenceVersions.evidenceId, added.body.evidence.id));
    expect(Buffer.from(stored.bytes!).equals(PDF)).toBe(true);

    const link = await add({title: 'Access review in the HR system', url: 'https://hr.example.test/reviews/2026-q4', controlIds: [controlId]}, tokens.owner);
    expect(link.body.evidence).toMatchObject({current: {kind: 'link', url: 'https://hr.example.test/reviews/2026-q4', sha256: null, scanStatus: null}, gaps: expect.arrayContaining([EVIDENCE_GAP.owner, EVIDENCE_GAP.source, EVIDENCE_GAP.review])});
    const listed = (await callApi(tokens.auditor, 'GET', `${base()}/evidence`)).body;
    expect(listed.evidence.map((row: {title: string}) => row.title).sort()).toEqual(['Access review in the HR system', 'Quarterly restore test']);
    expect(listed.isScannerSetUp).toBe(false);
    expect((await control()).linkedEvidence).toHaveLength(2);
  });

  it('T10 (AC2): replacing evidence makes a new version, and the old version still resolves its original checksum and file', async () => {
    await scanWithClamd();
    const id = (await add({file: fileOf('restore-test.pdf', PDF)})).body.evidence.id;
    const replaced = await callApi(tokens.contributor, 'POST', `${base()}/evidence/${id}/versions`, {body: {collectedOn: today, expiresOn: addDaysIso(today, 365), file: fileOf('restore-test-2.pdf', PDF_V2)}});
    expect(replaced.status).toBe(201);
    const view = await evidence(id);
    expect(view.versions.map((row: {version: number; sha256: string}) => [row.version, row.sha256])).toEqual([
      [2, sha256Hex(PDF_V2)],
      [1, sha256Hex(PDF)],
    ]);
    expect(view.current.version).toBe(2);
    const old = await linkFor(id, tokens.auditor, {version: 1});
    expect(old.body.link.version).toBe(1);
    const file = await callApi(tokens.auditor, 'GET', old.body.link.url);
    expect(sha256Hex(file.body)).toBe(sha256Hex(PDF));
    expect((await eventsOf(id)).filter((event) => event.action === AUDIT_ACTION.evidenceReplaced)).toEqual([{action: AUDIT_ACTION.evidenceReplaced, fromValue: '1', toValue: '2', note: null, actor: 'Casey Contributor'}]);
  });

  it('T10 (AC2): expired evidence reopens its control: a verified control reads stale evidence once its evidence expires', async () => {
    const controlId = await activate();
    const id = (await add({url: 'https://hr.example.test/reviews/2026-q4', expiresOn: addDaysIso(today, 30), controlIds: [controlId]})).body.evidence.id;
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${id}/review`, {body: {version: 1}})).status).toBe(200);
    expect(await control()).toMatchObject({status: CONTROL_STATUS.verified, evidence: EVIDENCE_STATE.current});
    const later = new Date(Date.now() + 40 * DAY_MS);
    const view = await listEntityControls(t.db, workspaceA, harbour, undefined, later);
    expect(view.controls.find((row) => row.controlRef === CONTROL_REF)).toMatchObject({status: CONTROL_STATUS.staleEvidence, evidence: EVIDENCE_STATE.stale});
    // Replacing it with current evidence needs a fresh review before the control is verified again.
    await callApi(tokens.contributor, 'POST', `${base()}/evidence/${id}/versions`, {body: {collectedOn: today, expiresOn: addDaysIso(today, 365), url: 'https://hr.example.test/reviews/2027-q1'}});
    expect((await control()).status).toBe(CONTROL_STATUS.pendingReview);
  });

  it('T10 (AC2): a file that fails the malware scan is never downloadable, never reviewed and never counts for its control', async () => {
    const controlId = await activate();
    await scanWithClamd();
    const id = (await add({file: fileOf('restore-test.pdf', INFECTED_PDF), controlIds: [controlId]})).body.evidence.id;
    const view = await evidence(id);
    expect(view.current).toMatchObject({scanStatus: SCAN_STATUS.infected, isDownloadable: false, state: EVIDENCE_STATE.missing});
    expect(view.gaps).toContain(EVIDENCE_GAP.infected);
    for (const token of [tokens.auditor, tokens.owner, keyA]) {
      const refused = await linkFor(id, token);
      expect(refused.status).toBe(400);
      expect(refused.body.error).toMatch(/failed the malware scan/);
    }
    // A link made before the verdict (as if raced) is refused at download too.
    await t.db.update(evidenceVersions).set({scanStatus: SCAN_STATUS.clean}).where(eq(evidenceVersions.evidenceId, id));
    const raced = await createDownloadLink(t.db, workspaceA, harbour, id, {}, userActor('Ada Auditor', userIds.auditor));
    await t.db.update(evidenceVersions).set({scanStatus: SCAN_STATUS.infected}).where(eq(evidenceVersions.evidenceId, id));
    expect((await callApi(tokens.auditor, 'GET', raced.url)).status).toBe(400);
    expect((await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${id}/review`, {body: {version: 1}})).status).toBe(400);
    expect(await control()).toMatchObject({status: CONTROL_STATUS.missingEvidence, evidence: EVIDENCE_STATE.missing});
    expect((await eventsOf(id)).find((event) => event.action === AUDIT_ACTION.evidenceScanned)).toMatchObject({toValue: SCAN_STATUS.infected, actor: 'System'});
  });

  it('T10 (AC2, AC7): legal hold blocks deleting the files, and so does any measure the evidence was ever linked to (unlinking keeps it); past its retention and off hold they can be deleted, and the checksum stays', async () => {
    const controlId = await activate();
    await scanWithClamd();
    // ADV-2: evidence never linked to a control has no retention period, so its files are kept.
    const unlinked = (await add({file: fileOf('restore-2025.pdf', PDF), collectedOn: '2024-01-01', expiresOn: '2024-06-01'})).body.evidence.id;
    const unlinkedDelete = await callApi(tokens.owner, 'POST', `${base()}/evidence/${unlinked}/delete-files`);
    expect(unlinkedDelete.status).toBe(400);
    expect(unlinkedDelete.body.error).toMatch(/never been linked to a control/);
    const id = (await add({file: fileOf('restore-2024.pdf', PDF), collectedOn: '2024-01-01', expiresOn: '2024-06-01', controlIds: [controlId]})).body.evidence.id;
    const deleteFiles = () => callApi(tokens.owner, 'POST', `${base()}/evidence/${id}/delete-files`);
    // No retention period for R1 yet: nothing is assumed, so the files are kept.
    expect((await deleteFiles()).body.error).toMatch(/Set how long evidence is kept for R1/);
    // ADV-1: removing the link does not shorten it: R1 still covers the files.
    expect((await callApi(tokens.owner, 'PATCH', `${base()}/evidence/${id}`, {body: {controlIds: []}})).body.evidence.retention).toEqual({measures: ['R1'], unset: ['R1'], keptUntil: null});
    expect((await deleteFiles()).body.error).toMatch(/Set how long evidence is kept for R1/);
    expect((await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R1', retentionMonths: 1}})).status).toBe(200);
    expect((await evidence(id)).retention).toEqual({measures: ['R1'], unset: [], keptUntil: '2024-07-01'});
    const hold = await callApi(tokens.owner, 'POST', `${base()}/evidence/${id}/legal-hold`, {body: {isOnHold: true, reason: 'Fictional dispute with a former client'}});
    expect(hold.body.evidence).toMatchObject({isOnLegalHold: true, legalHoldByName: 'Olive Owner'});
    const refused = await deleteFiles();
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/legal hold/);
    expect((await callApi(tokens.owner, 'POST', `${base()}/evidence/${id}/legal-hold`, {body: {isOnHold: false}})).status).toBe(200);
    const deleted = await deleteFiles();
    expect(deleted.status).toBe(200);
    expect(deleted.body.evidence.current).toMatchObject({sha256: sha256Hex(PDF), isDownloadable: false, filesDeletedAt: expect.any(String)});
    expect(deleted.body.evidence.archivedAt).not.toBeNull();
    const [stored] = await t.db.select({bytes: evidenceVersions.bytes}).from(evidenceVersions).where(eq(evidenceVersions.evidenceId, id));
    expect(stored.bytes).toBeNull();
    expect((await deleteFiles()).status).toBe(400);
  });

  it('T10: a finding cannot close without a passing retest or a rationale, nor by the person who recorded the retest or wrote the rationale; while open its control is failed', async () => {
    const controlId = await activate();
    const finding = (await openFinding({controlIds: [controlId]})).body.finding;
    expect(await control()).toMatchObject({status: CONTROL_STATUS.failed, openFindings: [{id: finding.id, title: 'Restore took longer than the RTO'}]});
    // ADV-6: while it is open a contributor cannot take its control off (the control would stop reading failed); the compliance owner can, and the history keeps both values.
    const setControls = (token: string, controlIds: string[]) => callApi(token, 'PATCH', `${base()}/findings/${finding.id}`, {body: {controlIds}});
    expect((await setControls(tokens.contributor, [])).status).toBe(403);
    expect((await control()).status).toBe(CONTROL_STATUS.failed);
    expect((await setControls(tokens.owner, [])).status).toBe(200);
    expect((await eventsOf(finding.id)).at(-1)).toMatchObject({action: AUDIT_ACTION.findingChanged, note: 'controlRefs', fromValue: CONTROL_REF, toValue: null});
    expect((await setControls(tokens.contributor, [controlId])).status).toBe(200);
    expect((await control()).status).toBe(CONTROL_STATUS.failed);
    const close = (token: string, id = finding.id) => callApi(token, 'POST', `${base()}/findings/${id}/close`);
    expect((await close(tokens.reviewer)).status).toBe(400);
    // ADV-4: a retest is part of the trail a person signs: an API key cannot record one (so no Admin closes on a retest they recorded through a key).
    expect((await callApi(keyA, 'POST', `${base()}/findings/${finding.id}/retests`, {body: {result: RETEST_RESULT.pass, testedOn: today}})).status).toBe(403);
    const retest = (result: string) => callApi(tokens.owner, 'POST', `${base()}/findings/${finding.id}/retests`, {body: {result, testedOn: today, note: 'Restore re-run'}});
    expect((await retest(RETEST_RESULT.fail)).status).toBe(201);
    expect((await close(tokens.reviewer)).status).toBe(400);
    expect((await retest(RETEST_RESULT.pass)).status).toBe(201);
    expect((await close(tokens.owner)).status).toBe(403);
    expect((await close(keyA)).status).toBe(403);
    expect((await close(tokens.contributor)).status).toBe(403);
    const closed = await close(tokens.reviewer);
    expect(closed.body.finding).toMatchObject({status: FINDING_STATUS.closed, closureBasis: FINDING_CLOSURE.retest, closedByName: 'Ivy Reviewer'});
    expect((await control()).status).toBe(CONTROL_STATUS.missingEvidence);
    // Closed means closed: no change, retest or second close.
    expect((await close(tokens.owner)).status).toBe(400);
    expect((await callApi(tokens.owner, 'PATCH', `${base()}/findings/${finding.id}`, {body: {severity: FINDING_SEVERITY.low}})).status).toBe(400);

    // On a rationale: never closed by its writer.
    const second = (await openFinding({title: 'Offsite copy not encrypted'})).body.finding;
    const rationale = await callApi(tokens.owner, 'PATCH', `${base()}/findings/${second.id}`, {body: {closureRationale: 'The offsite copy was retired on 1 December.'}});
    expect(rationale.body.finding).toMatchObject({rationaleByUserId: userIds.owner, rationaleByName: 'Olive Owner'});
    expect((await close(tokens.owner, second.id)).status).toBe(403);
    expect((await close(tokens.reviewer, second.id)).body.finding).toMatchObject({status: FINDING_STATUS.closed, closureBasis: FINDING_CLOSURE.rationale});
    expect((await eventsOf(second.id)).at(-1)).toMatchObject({action: AUDIT_ACTION.findingClosed, fromValue: FINDING_STATUS.open, toValue: FINDING_STATUS.closed, note: FINDING_CLOSURE.rationale});
  });

  it('S03 (AC3): an upload over the size cap, of a type not allowed, or whose content is not its type is refused; a path in its name is cut off', async () => {
    const tooBig = Buffer.concat([PDF, Buffer.alloc(EVIDENCE_FILE_MAX_BYTES)]);
    expect((await add({file: fileOf('big.pdf', tooBig)})).body.error).toMatch(/larger than 4 MB/);
    expect((await add({file: fileOf('setup.exe', Buffer.from('MZ fictional'))})).status).toBe(400);
    expect((await add({file: fileOf('report.html', Buffer.from('<script>alert(1)</script>'))})).status).toBe(400);
    expect((await add({file: fileOf('photo.png', PDF)})).body.error).toMatch(/not a PNG file/);
    expect((await add({file: fileOf('notes.txt', Buffer.from([0x00, 0x01, 0x02]))})).status).toBe(400);
    expect((await add({file: {name: 'notes.txt', contentBase64: 'not base64!'}})).status).toBe(400);
    const traversal = await add({file: fileOf('../../etc/passwd/..\\restore "q4"\r\n.pdf', PDF)});
    expect(traversal.status).toBe(201);
    expect(traversal.body.evidence.current.fileName).toBe('restore _q4_.pdf');
    // ADV-8: a name that cleans down to nothing keeps the file, as evidence.<ext>.
    expect((await add({file: fileOf('合规报告.pdf', PDF)})).body.evidence.current.fileName).toBe('evidence.pdf');
    // A DOCX or XLSX is a ZIP holding [Content_Types].xml: a bare ZIP signature is not enough.
    expect((await add({file: fileOf('policy.docx', ZIP_JUNK)})).body.error).toMatch(/not a DOCX file/);
    expect((await add({file: fileOf('policy.docx', DOCX)})).status).toBe(201);
    expect((await add({file: fileOf('restore-log.txt', LOG)})).body.evidence.current).toMatchObject({contentType: 'text/plain', scanStatus: SCAN_STATUS.pending});
  });

  it('S03 (AC3): until a scanner is set up every upload waits for its scan and cannot be downloaded; ClamAV then scans it over TCP with INSTREAM at the address in CLAMAV_ADDRESS', async () => {
    const id = (await add({file: fileOf('restore-test.pdf', PDF)})).body.evidence.id;
    expect((await evidence(id)).current).toMatchObject({scanStatus: SCAN_STATUS.pending, isDownloadable: false});
    expect((await evidence(id)).gaps).toContain(EVIDENCE_GAP.scan);
    expect((await linkFor(id)).body.error).toMatch(/waiting for its malware scan/);
    const unscanned = await callApi(tokens.contributor, 'POST', `${base()}/evidence-scans`);
    expect(unscanned.body.scan).toEqual({isScannerSetUp: false, scanned: 0, clean: 0, infected: 0, failed: 0, waiting: 1});

    // A scanner that does not answer as clamd leaves the file waiting.
    await scanWithClamd();
    vi.stubEnv(ENV.clamavAddress, '127.0.0.1:1');
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence-scans`)).body.scan).toMatchObject({isScannerSetUp: true, failed: 1, waiting: 1});
    vi.stubEnv(ENV.clamavAddress, clamd!.address);
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence-scans`)).body.scan).toEqual({isScannerSetUp: true, scanned: 1, clean: 1, infected: 0, failed: 0, waiting: 0});
    expect(clamd!.commands).toEqual([INSTREAM.toString('latin1')]);
    expect(clamd!.scanned.map((file) => sha256Hex(file))).toEqual([sha256Hex(PDF)]);
    expect((await evidence(id)).current).toMatchObject({scanStatus: SCAN_STATUS.clean, isDownloadable: true});
    // Scanning again finds nothing waiting and records nothing twice.
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence-scans`)).body.scan.scanned).toBe(0);
    expect((await eventsOf(id)).filter((event) => event.action === AUDIT_ACTION.evidenceScanned)).toHaveLength(1);
  });

  it('AC4: anyone with a role downloads through a short-lived, single-use link of their own, as an attachment with nosniff; each download is an audit event', async () => {
    await scanWithClamd();
    const id = (await add({file: fileOf('restore-test.pdf', PDF)})).body.evidence.id;
    const link = (await linkFor(id, tokens.auditor)).body.link;
    expect(new Date(link.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(EVIDENCE_DOWNLOAD_LINK_MS);
    // Only the person it was made for can use it.
    expect((await callApi(tokens.contributor, 'GET', link.url)).status).toBe(404);
    expect((await callApi(tokens.otherAdmin, 'GET', link.url.replace(harbour, newId()))).status).toBe(404);
    const file = await callApi(tokens.auditor, 'GET', link.url);
    expect(file.status).toBe(200);
    expect(Buffer.from(file.body).equals(PDF)).toBe(true);
    expect(Object.fromEntries(file.headers)).toMatchObject({
      [API_HEADER.contentType]: OCTET_STREAM,
      [API_HEADER.contentDisposition]: 'attachment; filename="restore-test.pdf"',
      [API_HEADER.contentTypeOptions]: NOSNIFF,
      [API_HEADER.cacheControl]: NO_STORE,
      [API_HEADER.contentSecurityPolicy]: DOWNLOAD_CSP,
    });
    expect((await callApi(tokens.auditor, 'GET', link.url)).status).toBe(404);
    const expired = await createDownloadLink(t.db, workspaceA, harbour, id, {}, userActor('Ada Auditor', userIds.auditor), new Date(Date.now() - EVIDENCE_DOWNLOAD_LINK_MS - 60_000));
    expect((await callApi(tokens.auditor, 'GET', expired.url)).status).toBe(404);
    // Someone without a role on the entity gets no link at all.
    expect((await linkFor(id, tokens.otherAdmin)).status).toBe(404);
    expect((await eventsOf(id)).filter((event) => event.action === AUDIT_ACTION.evidenceDownloaded)).toEqual([{action: AUDIT_ACTION.evidenceDownloaded, fromValue: null, toValue: '1', note: null, actor: 'Ada Auditor'}]);
    expect(JSON.stringify(await t.db.select().from(auditEvents))).not.toContain(link.url.split('/').at(-1));
  });

  it('security: an evidence download another site asks for is refused before any link is made', async () => {
    vi.stubEnv(ENV.appUrl, 'http://app.example.test');
    const send = vi.fn(async () => Response.json({error: 'Not found'}, {status: 404}));
    vi.stubGlobal('fetch', send);
    const evidenceId = newId();
    const ask = (site: string) =>
      downloadPage(new Request(`http://app.example.test/governance/cima/${harbour}/evidence/${evidenceId}/download`, {headers: {[API_HEADER.secFetchSite]: site}}), {params: Promise.resolve({entityId: harbour, evidenceId})});
    for (const site of ['cross-site', 'same-site']) {
      expect((await ask(site)).status, site).toBe(403);
    }
    expect(send).not.toHaveBeenCalled();
    expect((await ask(FETCH_SITE.none)).status).toBe(404);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('AC5: an uploaded file alone never verifies a control: a person other than who added it, with the right role, must review the current version, for every control it is linked to', async () => {
    const controlId = await activate();
    await scanWithClamd();
    // ADV-3: evidence is added by a person signed in: an Admin's API key cannot add it (and then review it as someone else).
    expect((await callApi(keyA, 'POST', `${base()}/evidence`, {body: {title: 'Backup restore test', collectedOn: today, expiresOn: addDaysIso(today, 365), url: 'https://hr.example.test/reviews/2026-q4'}})).status).toBe(403);
    const id = (await add({file: fileOf('restore-test.pdf', PDF), controlIds: [controlId]})).body.evidence.id;
    expect((await callApi(keyA, 'POST', `${base()}/evidence/${id}/versions`, {body: {collectedOn: today, expiresOn: addDaysIso(today, 365), url: 'https://hr.example.test/reviews/2026-q4'}})).status).toBe(403);
    expect(await control()).toMatchObject({status: CONTROL_STATUS.pendingReview, evidence: EVIDENCE_STATE.current});
    const review = (token: string, version = 1) => callApi(token, 'POST', `${base()}/evidence/${id}/review`, {body: {version}});
    expect((await review(tokens.contributor)).status).toBe(403);
    expect((await review(tokens.auditor)).status).toBe(403);
    expect((await review(keyA)).status).toBe(403);
    expect((await review(tokens.reviewer)).body.evidence.current).toMatchObject({reviewedByName: 'Ivy Reviewer'});
    expect((await control()).status).toBe(CONTROL_STATUS.verified);
    // The compliance owner adds a new version: it waits for a review, and its adder cannot give it.
    await callApi(tokens.owner, 'POST', `${base()}/evidence/${id}/versions`, {body: {collectedOn: today, expiresOn: addDaysIso(today, 365), file: fileOf('restore-test-2.pdf', PDF_V2)}});
    expect((await control()).status).toBe(CONTROL_STATUS.pendingReview);
    expect((await review(tokens.owner, 2)).status).toBe(403);
    expect((await review(tokens.reviewer, 1)).body.error).toMatch(/Review the current version: version 2/);
    expect((await review(tokens.reviewer, 2)).status).toBe(200);
    expect((await review(tokens.reviewer, 2)).status).toBe(400);
    // ADV-5: a review covers the controls it was given for. Linking another control clears it: both wait for a new review.
    const other = (await controls()).find((row) => row.controlRef !== CONTROL_REF && row.status === CONTROL_STATUS.missingEvidence)!;
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/evidence/${id}`, {body: {controlIds: [controlId, other.id]}})).body.evidence.current.reviewedAt).toBeNull();
    expect([(await control()).status, (await control(other.controlRef)).status]).toEqual([CONTROL_STATUS.pendingReview, CONTROL_STATUS.pendingReview]);
    expect(await eventsOf(id)).toContainEqual(expect.objectContaining({action: AUDIT_ACTION.evidenceChanged, note: 'review', fromValue: '2', toValue: null}));
    expect((await review(tokens.reviewer, 2)).status).toBe(200);
    expect([(await control()).status, (await control(other.controlRef)).status]).toEqual([CONTROL_STATUS.verified, CONTROL_STATUS.verified]);
    // Removing a link keeps the review.
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/evidence/${id}`, {body: {controlIds: [controlId]}})).body.evidence.current.reviewedByName).toBe('Ivy Reviewer');
    expect((await control()).status).toBe(CONTROL_STATUS.verified);
  });

  it('AC6: adding, changing, replacing, reviewing and archiving evidence, retention, exports and access changes are audit events; a field keeps its earlier and new value, free text only its name', async () => {
    await activate();
    const id = (await add({url: 'https://hr.example.test/reviews/2026-q4', ownerUserId: userIds.contributor})).body.evidence.id;
    const changed = await callApi(tokens.contributor, 'PATCH', `${base()}/evidence/${id}`, {body: {title: 'Access review Q4', source: 'HR system', ownerUserId: userIds.owner, classification: DATA_CLASSIFICATION.internal}});
    expect(changed.status).toBe(200);
    // Sending the same values again changes nothing and records nothing.
    await callApi(tokens.contributor, 'PATCH', `${base()}/evidence/${id}`, {body: {title: 'Access review Q4', ownerUserId: userIds.owner}});
    await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${id}/review`, {body: {version: 1}});
    await callApi(tokens.contributor, 'POST', `${base()}/evidence/${id}/archive`);
    // One change saves its events at the same moment, in no fixed order.
    const events = await eventsOf(id);
    expect(events).toHaveLength(6);
    expect(events).toEqual(expect.arrayContaining([
      {action: AUDIT_ACTION.evidenceAdded, fromValue: null, toValue: 'link', note: null, actor: 'Casey Contributor'},
      {action: AUDIT_ACTION.evidenceChanged, fromValue: userIds.contributor, toValue: userIds.owner, note: 'ownerUserId', actor: 'Casey Contributor'},
      {action: AUDIT_ACTION.evidenceChanged, fromValue: null, toValue: DATA_CLASSIFICATION.internal, note: 'classification', actor: 'Casey Contributor'},
      {action: AUDIT_ACTION.evidenceChanged, fromValue: null, toValue: null, note: 'title, source', actor: 'Casey Contributor'},
      {action: AUDIT_ACTION.evidenceReviewed, fromValue: null, toValue: '1', note: null, actor: 'Ivy Reviewer'},
      {action: AUDIT_ACTION.evidenceArchived, fromValue: null, toValue: null, note: null, actor: 'Casey Contributor'},
    ]));
    await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R2', retentionMonths: 84}});
    await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R2', retentionMonths: 96}});
    const retention = (await eventsOf(harbour)).filter((event) => event.action === AUDIT_ACTION.evidenceRetentionChanged);
    expect(retention.map(({fromValue, toValue, note}) => [fromValue, toValue, note])).toEqual([
      [null, '84', 'R2'],
      ['84', '96', 'R2'],
    ]);
    expect((await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.entityRoleGranted))).length).toBe(HOLDERS.length);
    const exported = await callApi(tokens.admin, 'GET', '/api/workspace/export');
    expect(exported.status).toBe(200);
    expect((await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.workspaceExported))).length).toBe(1);
    // The export accounts for every version (its checksum, size and scan result) without the file bytes, which come in [107]'s evidence bundle.
    const versionsCsv = readStoredZip(Buffer.from(exported.body)).find((entry) => entry.name === 'evidence_versions.csv')!;
    const [header, ...rows] = parseCsv(Buffer.from(versionsCsv.content).toString('utf8'));
    expect(header).toEqual(expect.arrayContaining(['version', 'file_name', 'size_bytes', 'sha256', 'scan_status']));
    expect(header).not.toContain('bytes');
    expect(rows).toHaveLength(1);
  });

  it('AC7: retention is set per measure by the compliance owner, signed in; evidence is kept until its expiry plus that period, and nothing claims a fixed "five years"', async () => {
    const controlId = await activate();
    const r2 = (await control('CIMA-R2-7.2.4')).id;
    const id = (await add({url: 'https://hr.example.test/reviews/2026-q4', collectedOn: '2026-01-15', expiresOn: '2026-01-31', controlIds: [controlId, r2]})).body.evidence.id;
    expect((await evidence(id)).retention).toEqual({measures: ['R1', 'R2'], unset: ['R1', 'R2'], keptUntil: null});
    expect((await callApi(keyA, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R1', retentionMonths: 12}})).status).toBe(403);
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R1', retentionMonths: 12}})).status).toBe(403);
    for (const months of [0, 1.5, 1201]) {
      expect((await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R1', retentionMonths: months}})).status).toBe(400);
    }
    expect((await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R3', retentionMonths: 12}})).status).toBe(400);
    const set = await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R1', retentionMonths: 1}});
    expect(set.body.retention).toEqual([
      {measure: 'R1', retentionMonths: 1, setByName: 'Olive Owner', updatedAt: expect.any(String)},
      {measure: 'R2', retentionMonths: null, setByName: null, updatedAt: null},
    ]);
    await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R2', retentionMonths: 120}});
    // The longest period of its measures counts; 31 January plus a month is the last day of February.
    expect((await evidence(id)).retention).toEqual({measures: ['R1', 'R2'], unset: [], keptUntil: '2036-01-31'});
    const early = await callApi(tokens.owner, 'POST', `${base()}/evidence/${id}/delete-files`);
    expect(early.body.error).toMatch(/kept until 2036-01-31/);
    await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R2', retentionMonths: 1}});
    expect((await evidence(id)).retention.keptUntil).toBe('2026-02-28');

    const fiveYears = /five[ -]years|5[ -]years/i;
    expect(JSON.stringify(openApiSpec)).not.toMatch(fiveYears);
    const evidenceTab = 'src/app/(register)/governance/cima/[entityId]/evidence';
    for (const file of ['src/lib/services/cima-evidence.ts', `${evidenceTab}/EvidenceView.tsx`, `${evidenceTab}/EvidenceFields.tsx`, `${evidenceTab}/FindingsPanel.tsx`, 'src/lib/ui/cima-evidence.ts']) {
      expect(readFileSync(path.join(process.cwd(), file), 'utf8'), file).not.toMatch(fiveYears);
    }
  });

  it('AC8: uploads and downloads are rate-limited per person, refused uploads included: past the limit a 429 with Retry-After, while someone else can still upload', async () => {
    // ADV-7: an upload counts before its file is decoded or checked, so a refused one counts too.
    expect((await add({file: fileOf('scan.pdf', LOG)})).status).toBe(400);
    for (let upload = 1; upload < EVIDENCE_UPLOAD_RATE_LIMIT; upload += 1) {
      expect((await add({file: fileOf(`log-${upload}.txt`, LOG)})).status).toBe(201);
    }
    const limited = await add({file: fileOf('one-more.txt', LOG)});
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get(API_HEADER.retryAfter))).toBeGreaterThan(0);
    // A link is not an upload, and another person has their own allowance.
    expect((await add({url: 'https://hr.example.test/reviews/2026-q4'})).status).toBe(201);
    expect((await add({file: fileOf('owner.txt', LOG)}, tokens.owner)).status).toBe(201);

    await scanWithClamd();
    const id = (await add({file: fileOf('restore-test.pdf', PDF)}, tokens.owner)).body.evidence.id;
    let status = 200;
    let links = 0;
    while (status === 200) {
      status = (await linkFor(id, tokens.auditor)).status;
      links += 1;
    }
    expect({status, links: links - 1}).toEqual({status: 429, links: EVIDENCE_DOWNLOAD_RATE_LIMIT});
    expect((await linkFor(id, tokens.reviewer)).status).toBe(200);
  });

  it('edge: dates are strict calendar days: collected in the future, an impossible date, or an expiry not after collection are refused, as is a file and a link together', async () => {
    expect((await add({url: 'https://hr.example.test/a', collectedOn: addDaysIso(today, 2)})).body.error).toMatch(/cannot be in the future/);
    expect((await add({url: 'https://hr.example.test/a', collectedOn: '2026-02-30'})).status).toBe(400);
    expect((await add({url: 'https://hr.example.test/a', collectedOn: '2026-1-5'})).status).toBe(400);
    expect((await add({url: 'https://hr.example.test/a', expiresOn: today})).body.error).toMatch(/after collectedOn/);
    expect((await add({url: 'https://hr.example.test/a', file: fileOf('restore-test.pdf', PDF)})).body.error).toMatch(/either a file or a url/);
    expect((await add({url: 'javascript:alert(1)'})).status).toBe(400);
    expect((await add({title: '   ', url: 'https://hr.example.test/a'})).status).toBe(400);
    const finding = (await openFinding()).body.finding;
    const retest = (testedOn: string) => callApi(tokens.contributor, 'POST', `${base()}/findings/${finding.id}/retests`, {body: {result: RETEST_RESULT.pass, testedOn}});
    expect((await retest(addDaysIso(today, 1))).status).toBe(400);
    expect((await retest(addDaysIso(today, -10))).status).toBe(400);
    expect((await openFinding({dueOn: addDaysIso(today, -1)})).status).toBe(400);
  });

  it('edge: archived evidence is closed: it refuses changes and new versions, archiving again is a 400, and it stops counting for its control', async () => {
    const controlId = await activate();
    const id = (await add({url: 'https://hr.example.test/reviews/2026-q4', controlIds: [controlId]})).body.evidence.id;
    await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${id}/review`, {body: {version: 1}});
    expect((await control()).status).toBe(CONTROL_STATUS.verified);
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence/${id}/archive`)).status).toBe(200);
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence/${id}/archive`)).status).toBe(400);
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/evidence/${id}`, {body: {title: 'Changed'}})).status).toBe(400);
    expect((await callApi(tokens.contributor, 'POST', `${base()}/evidence/${id}/versions`, {body: {collectedOn: today, expiresOn: addDaysIso(today, 9), url: 'https://hr.example.test/b'}})).status).toBe(400);
    expect(await control()).toMatchObject({status: CONTROL_STATUS.missingEvidence, linkedEvidence: []});
  });

  it('edge: an owner who has left the workspace is a gap ("no accountable owner"), and saving another field still works', async () => {
    const id = (await add({url: 'https://hr.example.test/reviews/2026-q4', ownerUserId: userIds.auditor})).body.evidence.id;
    await removeUser(t.db, workspaceA, userIds.auditor, SYSTEM_ACTOR);
    const view = await evidence(id);
    expect(view.owner).toBeNull();
    expect(view.gaps).toContain(EVIDENCE_GAP.owner);
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/evidence/${id}`, {body: {scope: 'All staff accounts'}})).status).toBe(200);
    expect((await callApi(tokens.contributor, 'PATCH', `${base()}/evidence/${id}`, {body: {ownerUserId: userIds.auditor}})).status).toBe(400);
    const finding = (await openFinding({ownerUserId: userIds.owner})).body.finding;
    await removeUser(t.db, workspaceA, userIds.owner, SYSTEM_ACTOR);
    expect((await callApi(tokens.contributor, 'GET', `${base()}/findings`)).body.findings[0]).toMatchObject({id: finding.id, owner: null, gaps: expect.arrayContaining(['owner', 'action', 'due_date'])});
  });

  it("S01, S02: workspace B cannot reach A's evidence or findings, a read-only auditor changes nothing, and an evidence id of another entity is not found through this one", async () => {
    const id = (await add({url: 'https://hr.example.test/reviews/2026-q4'})).body.evidence.id;
    const finding = (await openFinding()).body.finding;
    expect((await callApi(tokens.otherAdmin, 'GET', `${base()}/evidence`)).status).toBe(404);
    expect((await callApi(tokens.otherAdmin, 'GET', `${base()}/evidence/${id}`)).status).toBe(404);
    expect((await callApi(tokens.otherAdmin, 'POST', `${base()}/findings/${finding.id}/close`)).status).toBe(404);
    expect((await callApi(tokens.auditor, 'PATCH', `${base()}/evidence/${id}`, {body: {title: 'Changed'}})).status).toBe(403);
    expect((await callApi(tokens.auditor, 'POST', `${base()}/findings`, {body: {title: 'x', severity: FINDING_SEVERITY.low, source: 'x'}})).status).toBe(403);
    const cedar = (await callApi(tokens.admin, 'POST', '/api/cima/entities', {body: {legalName: 'Cedar Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: userIds.owner}})).body.entity.id;
    expect((await callApi(tokens.owner, 'GET', `${base(cedar)}/evidence/${id}`)).status).toBe(404);
    expect((await callApi(tokens.owner, 'POST', `${base(cedar)}/findings/${finding.id}/retests`, {body: {result: RETEST_RESULT.pass, testedOn: today}})).status).toBe(404);
    // A control or asset of another entity cannot be linked.
    const cedarPack = (await callApi(tokens.owner, 'POST', `${base(cedar)}/packs`, {body: {packKey: PACK_KEY.cimaCyber2023}})).body.pack;
    const cedarControl = (await callApi(tokens.owner, 'GET', `${base(cedar)}/controls`)).body.controls[0].id;
    expect(cedarPack.id).toBeDefined();
    expect((await add({url: 'https://hr.example.test/a', controlIds: [cedarControl]})).body.error).toMatch(/controls of this legal entity/);
    expect((await add({url: 'https://hr.example.test/a', assetIds: [newId()]})).status).toBe(400);
    signInPagesAs(tokens.otherAdmin);
    await expect(page()).rejects.toThrow(NOT_FOUND_PAGE);
  });

  it('the Evidence & Findings tab leads with what is missing, says when files wait for a scanner, and offers each person only the steps their role allows', async () => {
    await activate();
    const id = (await add({title: 'Penetration test report', url: 'https://hr.example.test/pentest-2026', controlIds: [(await control()).id]})).body.evidence.id;
    await openFinding();
    signInPagesAs(tokens.auditor);
    const asAuditor = await page();
    expect(asAuditor.props).toMatchObject({mayRecord: false, mayApprove: false, mayManage: false, owners: []});
    expect(asAuditor.props.vault.isScannerSetUp).toBe(false);
    const html = renderToStaticMarkup(asAuditor);
    expect(html).toContain('1 evidence record has gaps, of 1');
    expect(html).toContain('1 open finding');
    expect(html).toContain('Uploaded files wait for their malware scan');
    expect(html).toContain('No accountable owner');
    expect(html).not.toContain('Add evidence');
    expect(html).not.toContain('Open a finding');
    expect(html).not.toMatch(VERDICTS);

    signInPagesAs(tokens.reviewer);
    const asReviewer = await page({evidence: id});
    expect(asReviewer.props).toMatchObject({mayRecord: false, mayApprove: true, mayManage: false, openEvidenceId: id, userId: userIds.reviewer});
    signInPagesAs(tokens.owner);
    const asOwner = await page();
    expect(asOwner.props).toMatchObject({mayRecord: true, mayApprove: true, mayManage: true});
    expect(asOwner.props.controls.find((row: {controlRef: string}) => row.controlRef === CONTROL_REF).label).toMatch(/^Rule 6\.5\.1 · /);
    expect(asOwner.props.owners.map((person: {name: string}) => person.name).sort()).toEqual(HOLDERS.map(([, , name]) => name).sort());
    expect(renderToStaticMarkup(asOwner)).toContain('Add evidence');
  });

  it("[41] removing a person's personal data replaces their copied name on evidence, retention and findings, and keeps the user ids", async () => {
    await activate();
    await scanWithClamd();
    const id = (await add({file: fileOf('restore-test.pdf', PDF)})).body.evidence.id;
    await callApi(tokens.reviewer, 'POST', `${base()}/evidence/${id}/review`, {body: {version: 1}});
    await callApi(tokens.owner, 'POST', `${base()}/evidence/${id}/legal-hold`, {body: {isOnHold: true, reason: 'Fictional dispute'}});
    await callApi(tokens.owner, 'POST', `${base()}/evidence-retention`, {body: {measure: 'R1', retentionMonths: 24}});
    const finding = (await openFinding()).body.finding;
    await callApi(tokens.contributor, 'POST', `${base()}/findings/${finding.id}/retests`, {body: {result: RETEST_RESULT.pass, testedOn: today}});
    await callApi(tokens.reviewer, 'POST', `${base()}/findings/${finding.id}/close`);
    for (const [, , name, email] of HOLDERS.slice(0, 3)) {
      const person = await createPerson(t.db, workspaceA, {name, email});
      await removePersonalData(t.db, workspaceA, person.id, SYSTEM_ACTOR);
    }
    const everything = JSON.stringify([
      (await callApi(tokens.admin, 'GET', `${base()}/evidence`)).body,
      (await callApi(tokens.admin, 'GET', `${base()}/findings`)).body,
    ]);
    for (const [, , name] of HOLDERS.slice(0, 3)) {
      expect(everything).not.toContain(name);
    }
    const [version] = await t.db.select().from(evidenceVersions).where(and(eq(evidenceVersions.evidenceId, id), eq(evidenceVersions.version, 1)));
    expect(version).toMatchObject({addedByUserId: userIds.contributor, addedByName: REMOVED_PERSON_NAME, reviewedByUserId: userIds.reviewer, reviewedByName: REMOVED_PERSON_NAME});
  });
});
