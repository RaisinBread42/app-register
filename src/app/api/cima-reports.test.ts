import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  API_HEADER,
  APP_CRITICALITY,
  APP_KIND,
  ARRANGEMENT_GAP,
  AUDIT_ACTION,
  AUDIT_SUBJECT,
  CIMA_REPORT_KIND,
  CIMA_REPORT_KINDS,
  CONTROL_STATUS,
  DEFAULT_ENTITY_TIME_ZONE,
  ENTITY_ROLE,
  ENV,
  FETCH_SITE,
  FINDING_GAP,
  FINDING_SEVERITY,
  LICENCE_TYPE,
  MATERIALITY,
  MEMBER_ROLE,
  PACK_KEY,
  REDACTED,
  REPORT_BUNDLE_FILE,
  REPORT_CITATION_BATCH,
  REPORT_COLUMN,
  REPORT_EXPORT_RATE_LIMIT,
  REPORT_FORMAT,
  REPORT_MANIFEST_COLUMNS,
  REPORT_SNAPSHOT_LOCK,
  REPORT_STATUS,
  SCAN_STATUS,
} from '@/lib/constants';
import {callApi} from '@/lib/api/test/client';
import {todayIn} from '@/lib/contract-dates';
import {parseCsv, unescapeFormula} from '@/lib/csv';
import * as schema from '@/lib/db/schema';
import {auditEvents, cimaReportDownloadLinks, evidenceVersions, findings} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {addDaysIso} from '@/lib/notice-alerts';
import {SYSTEM_ACTOR} from '@/lib/services/actor';
import {createApiKey} from '@/lib/services/api-keys';
import {createPerson} from '@/lib/services/people';
import {removePersonalData} from '@/lib/services/personal-data';
import {signIn} from '@/lib/services/sessions';
import {addUser, createFirstAdmin} from '@/lib/services/users';
import {ARRANGEMENT_GAP_LABEL} from '@/lib/ui/cima-providers';
import {FINDING_GAP_LABEL} from '@/lib/ui/cima-evidence';
import {INSPECTION_AID_LABEL, NOT_HELD, NOT_USABLE, REPORT_DEFINITION} from '@/lib/ui/cima-reports';
import {CONTROL_STATUS_LABEL} from '@/lib/ui/cima';
import {readStoredZip} from '@/lib/zip';
import {GET as downloadPage} from '@/app/(register)/governance/cima/[entityId]/reports/download/route';

let t: TestDb;

vi.mock('@/lib/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/client')>()),
  getDb: () => t.db,
}));
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
vi.mock('next/headers', () => ({cookies: async () => ({get: () => undefined, set: vi.fn(), delete: vi.fn()})}));
// S07: a snapshot's citations are written REPORT_CITATION_BATCH at a time; 2 here, so a few cited versions take several inserts.
vi.mock('@/lib/constants', async (importOriginal) => ({...(await importOriginal<typeof import('@/lib/constants')>()), REPORT_CITATION_BATCH: 2}));

/** [106] CIMA reports, snapshots and the inspection bundle through the routes (PGlite), checked against the OpenAPI spec. Fictional names and example.test addresses only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';
const REVIEW_NOTE = 'Checked every clause against the April 2023 PDFs.';
const VERDICTS = /compliant|certified|CIMA-approved/i;
const RESTORE_NOTES = Buffer.from('Restore of the client portal finished in 3 hours on the standby site.\n');

type Who = 'owner' | 'contributor' | 'reviewer' | 'auditor' | 'outsider';
type Link = {format: string; kind?: string; snapshotId?: string; isRedacted?: boolean};

const rowsOf = (csv: string) => parseCsv(csv).map((cells) => cells.map(unescapeFormula));

describe('[106] CIMA reports, snapshots and the inspection bundle API', () => {
  let tokens: Record<Who, string>;
  let workspaceA: string;
  let keyA: string;
  let entity: string;
  let otherEntity: string;
  let today: string;
  let findingId: string;
  let crmAsset: string;
  let evidenceId: string;

  const base = (id = entity) => `/api/cima/entities/${id}`;
  const as = (who: Who, method: string, url: string, body?: unknown) => callApi(tokens[who], method, url, {body});
  const generate = async (who: Who = 'contributor') => {
    const call = await as(who, 'POST', `${base()}/report-snapshots`);
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    return call.body.snapshot;
  };
  const link = (who: Who, body: Link) => as(who, 'POST', `${base()}/report-links`, body);
  const download = async (who: Who, body: Link) => {
    const made = await link(who, body);
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const call = await as(who, 'GET', made.body.link.url);
    expect(call.status, String(call.body)).toBe(200);
    return call;
  };
  const csvOf = async (kind: string, extra: Partial<Link> = {}) => rowsOf(String((await download('auditor', {format: REPORT_FORMAT.csv, kind, ...extra})).body));
  const bundle = async (extra: Partial<Link> = {}) => readStoredZip((await download('auditor', {format: REPORT_FORMAT.zip, ...extra})).body as Buffer);
  const preview = async (kind: string, query = '') => (await as('auditor', 'GET', `${base()}/reports/${kind}${query}`)).body;
  const coverValue = (report: {cover: {label: string; value: string}[]}, label: string) => report.cover.find((line) => line.label === label)?.value;
  const approve = async (snapshotId: string) => expect((await as('reviewer', 'POST', `${base()}/report-snapshots/${snapshotId}/approve`)).status).toBe(200);
  const manifestOf = (entries: {name: string; content: unknown}[]) => rowsOf(String(entries.find((entry) => entry.name === REPORT_BUNDLE_FILE.manifest)?.content));
  const attachmentsOf = (entries: {name: string}[]) => entries.map((entry) => entry.name).filter((name) => name.startsWith(`${REPORT_BUNDLE_FILE.attachments}/`));
  const rowsIn = async (table: string, column: string, id: string) => (await t.client.query(`select 1 from ${table} where ${column} = $1`, [id])).rows;

  beforeEach(async () => {
    t = await createTestDb();
    today = todayIn(DEFAULT_ENTITY_TIME_ZONE, new Date());
    const {workspaceId, userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
    workspaceA = workspaceId;
    const member = (name: string, email: string) => addUser(t.db, workspaceId, {name, email, password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const ids = {
      contributor: await member('Casey Contributor', 'casey@example.test'),
      reviewer: await member('Riley Reviewer', 'riley@example.test'),
      auditor: await member('Ada Auditor', 'ada@example.test'),
    };
    await member('Owen Outsider', 'owen@example.test');
    const token = async (email: string) => (await signIn(t.db, {email, password: PASSWORD})).token;
    tokens = {
      owner: await token('morgan@example.test'),
      contributor: await token('casey@example.test'),
      reviewer: await token('riley@example.test'),
      auditor: await token('ada@example.test'),
      outsider: await token('owen@example.test'),
    };
    keyA = (await createApiKey(t.db, workspaceId, 'Harbour scripts')).key;
    entity = (await as('owner', 'POST', '/api/cima/entities', {legalName: 'Harbour Trust Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: adminId})).body.entity.id;
    otherEntity = (await as('owner', 'POST', '/api/cima/entities', {legalName: 'Lagoon Funds Ltd', licenceType: LICENCE_TYPE.corporateServices, complianceOwnerUserId: adminId})).body.entity.id;
    for (const [userId, role] of [
      [ids.contributor, ENTITY_ROLE.contributor],
      [ids.reviewer, ENTITY_ROLE.independentReviewer],
      [ids.auditor, ENTITY_ROLE.readOnlyAuditor],
    ] as const) {
      expect((await as('owner', 'POST', `${base()}/roles`, {userId, role})).status).toBe(201);
    }

    // The active pack: every obligation applicable, none evidenced yet.
    const packId = (await as('owner', 'POST', `${base()}/packs`, {packKey: PACK_KEY.cimaCyber2023})).body.pack.id;
    expect((await as('owner', 'POST', `${base()}/packs/${packId}/review`, {note: REVIEW_NOTE})).status).toBe(200);
    expect((await as('owner', 'POST', `${base()}/packs/${packId}/publish`, {markObligationsApplicable: true})).status).toBe(200);

    // Two apps on the entity, one archived since; a provider with an open and a terminated arrangement.
    const ownerId = (await createPerson(t.db, workspaceId, {name: 'Priya Natarajan', email: 'priya@example.test'})).id;
    for (const name of ['Harbour CRM', 'Old Fax Gateway']) {
      const appId = (await as('owner', 'POST', '/api/apps', {name, kind: APP_KIND.saas, ownerId, criticality: APP_CRITICALITY.critical})).body.app.id;
      const asset = await as('contributor', 'POST', `${base()}/assets`, {appId, businessFunction: 'Client onboarding and KYC files'});
      expect(asset.status, JSON.stringify(asset.body)).toBe(201);
      if (name === 'Harbour CRM') {
        crmAsset = asset.body.asset.id;
      }
      if (name === 'Old Fax Gateway') {
        expect((await as('owner', 'POST', `/api/apps/${appId}/archive`)).status).toBe(200);
      }
    }
    const northwind = (await as('contributor', 'POST', `${base()}/providers`, {legalName: 'Northwind Cloud Ltd', services: 'Hosting'})).body.provider.id;
    for (const service of ['Cloud hosting of the client portal', 'Fax relay']) {
      const arrangement = (await as('contributor', 'POST', `${base()}/providers/${northwind}/arrangements`, {service, materiality: MATERIALITY.material, materialityRationale: 'Client data', ownerId})).body.arrangement;
      if (service === 'Fax relay') {
        expect((await as('contributor', 'POST', `${base()}/arrangements/${arrangement.id}/terminate`, {terminatedOn: today, exitEvidence: 'Exit memo', dataReturnEvidence: 'Return letter'})).status).toBe(200);
      }
    }
    expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'Single hosting region'})).status).toBe(201);
    // A finding past its due date: an overdue task.
    findingId = (await as('contributor', 'POST', `${base()}/findings`, {title: 'Restore took longer than the RTO', severity: FINDING_SEVERITY.high, source: 'Internal audit', dueOn: today})).body.finding.id;
    await t.db.update(findings).set({dueOn: addDaysIso(today, -10), createdAt: new Date(Date.now() - 20 * 86_400_000)}).where(eq(findings.id, findingId));
    // An evidence file, clean, for the bundle's attachments.
    const evidence = await as('contributor', 'POST', `${base()}/evidence`, {
      title: 'Standby site restore notes',
      collectedOn: today,
      expiresOn: addDaysIso(today, 365),
      assetIds: [crmAsset],
      file: {name: 'restore-notes.txt', contentBase64: RESTORE_NOTES.toString('base64')},
    });
    expect(evidence.status, JSON.stringify(evidence.body)).toBe(201);
    evidenceId = evidence.body.evidence.id;
    await t.db.update(evidenceVersions).set({scanStatus: SCAN_STATUS.clean}).where(eq(evidenceVersions.evidenceId, evidenceId));
    // Another entity's record, which no report of Harbour may carry.
    expect((await as('owner', 'POST', `${base(otherEntity)}/providers`, {legalName: 'Contoso Lagoon Hosting', services: 'Hosting'})).status).toBe(201);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('AC1, T12: the seeded entity exports all nine reports, as a snapshot and in the bundle, each as PDF and CSV', async () => {
    const summaries = (await as('auditor', 'GET', `${base()}/reports`)).body;
    expect(summaries.reports.map((report: {kind: string}) => report.kind)).toEqual(CIMA_REPORT_KINDS);
    expect(summaries.reports.map((report: {title: string}) => report.title)).toEqual([
      'Outsourcing and critical provider register',
      'Asset inventory',
      'Risk register',
      'Contract obligations and renewal schedule',
      'Control assessment and gaps',
      'Board oversight pack',
      'Audit findings and remediation',
      'Continuity and testing',
      'Incident chronology and notification history',
    ]);
    const snapshot = await generate();
    expect(snapshot).toMatchObject({status: REPORT_STATUS.draft, generatedByName: 'Casey Contributor', asOf: today});
    expect(snapshot.files.map((file: {kind: string}) => file.kind)).toEqual(CIMA_REPORT_KINDS);

    // Each report's file names its day and state, so one taken out of the bundle still says it is a draft.
    const names = (await bundle({snapshotId: snapshot.id})).map((entry) => entry.name);
    CIMA_REPORT_KINDS.forEach((kind, index) => {
      const stem = `${REPORT_BUNDLE_FILE.reports}/${String(index + 1).padStart(2, '0')}-${kind}-${today}-draft`;
      expect(names).toEqual(expect.arrayContaining([`${stem}.pdf`, `${stem}.csv`]));
    });
    const pdf = await download('auditor', {format: REPORT_FORMAT.pdf, kind: CIMA_REPORT_KIND.risks, snapshotId: snapshot.id});
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('AC2: each report carries the legal entity, as-of date, pack version, scope, owner, approval status, source clauses, exclusions, unresolved gaps and evidence references, labelled an inspection aid', async () => {
    for (const kind of CIMA_REPORT_KINDS) {
      const {report, status} = await preview(kind);
      expect(status).toBe(REPORT_STATUS.draft);
      expect(Object.fromEntries(report.cover.map((line: {label: string; value: string}) => [line.label, line.value]))).toMatchObject({
        'Legal entity': 'Harbour Trust Ltd',
        Report: REPORT_DEFINITION[kind as keyof typeof REPORT_DEFINITION].title,
        'As of': today,
        'Control pack': expect.stringMatching(/version 1$/),
        Scope: REPORT_DEFINITION[kind as keyof typeof REPORT_DEFINITION].scope,
        Owner: 'Morgan Admin',
        'Approval status': 'Draft: not approved',
        'This document': INSPECTION_AID_LABEL,
      });
      expect(report.sections.map((section: {title: string}) => section.title)).toEqual(['Register', 'Unresolved gaps', 'Evidence references', 'Source clauses', 'Exclusions']);
      expect(JSON.stringify(report)).not.toMatch(VERDICTS);
    }
    // The clauses come from the active pack, by the report's feature; the controls report cites each control's own clause.
    const clauses = (await preview(CIMA_REPORT_KIND.controls)).report.sections[3].blocks[0].lines;
    expect(clauses.length).toBeGreaterThan(0);
    expect((await preview(CIMA_REPORT_KIND.assets)).report.sections[4].blocks[0].lines).toContain('Archived applications are left out.');
    // The evidence reference: its id, version, state and SHA-256; its title is the detail.
    const assets = await csvOf(CIMA_REPORT_KIND.assets);
    const crm = assets.find((row) => row[0] === crmAsset)!;
    expect(crm[assets[0].indexOf(REPORT_COLUMN.evidence)]).toBe(`${evidenceId} v1 (current) SHA-256 ${sha256Hex(RESTORE_NOTES)}`);
    expect(crm[assets[0].indexOf(REPORT_COLUMN.evidenceDetail)]).toBe('Standby site restore notes');
    expect((await preview(CIMA_REPORT_KIND.assets)).report.sections[2].blocks[0].table.rows).toEqual([['Harbour CRM', expect.stringContaining(evidenceId), 'Standby site restore notes']]);
  });

  it('T12: CSV row counts match the filtered register: open arrangements only, archived apps left out, every risk and finding', async () => {
    const providers = (await as('auditor', 'GET', `${base()}/providers`)).body.providers;
    const openArrangements = providers.flatMap((provider: {arrangements: {status: string; terminatedOn: string | null}[]}) => provider.arrangements).filter((arrangement: {terminatedOn: string | null}) => !arrangement.terminatedOn);
    const assets = (await as('auditor', 'GET', `${base()}/assets`)).body.assets.filter((asset: {app: {archivedAt: string | null}}) => asset.app.archivedAt === null);
    const risks = (await as('auditor', 'GET', `${base()}/risks`)).body.risks;
    const findingRows = (await as('auditor', 'GET', `${base()}/findings`)).body.findings;
    const expected: Record<string, number> = {
      [CIMA_REPORT_KIND.providers]: openArrangements.length,
      [CIMA_REPORT_KIND.assets]: assets.length,
      [CIMA_REPORT_KIND.risks]: risks.length,
      [CIMA_REPORT_KIND.findings]: findingRows.length,
    };
    expect(expected).toEqual({providers: 1, assets: 1, risks: 1, findings: 1});
    const summaries = (await as('auditor', 'GET', `${base()}/reports`)).body.reports;
    for (const [kind, count] of Object.entries(expected)) {
      const rows = await csvOf(kind);
      expect(rows.length - 1, kind).toBe(count);
      expect(summaries.find((summary: {kind: string}) => summary.kind === kind).rowCount).toBe(count);
    }
    expect((await csvOf(CIMA_REPORT_KIND.assets)).flat()).not.toContain('Old Fax Gateway');
    expect((await csvOf(CIMA_REPORT_KIND.providers)).flat()).not.toContain('Fax relay');
  });

  it('T12, AC4: the ZIP manifest lists every file with its SHA-256, size and record ids, every hash verifies, and it holds no secret and no other entity’s records', async () => {
    const snapshot = await generate();
    const entries = await bundle({snapshotId: snapshot.id});
    const manifest = entries.find((entry) => entry.name === REPORT_BUNDLE_FILE.manifest);
    const [header, ...lines] = rowsOf(String(manifest?.content));
    expect(header).toEqual([...REPORT_MANIFEST_COLUMNS]);
    const listed = new Map(lines.map(([file, sha256, size, records, recordIds]) => [file, {sha256, size, records, recordIds}]));
    expect(listed.size).toBe(entries.length - 1);
    for (const entry of entries.filter((item) => item.name !== REPORT_BUNDLE_FILE.manifest)) {
      const bytes = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content);
      expect(listed.get(entry.name), entry.name).toMatchObject({sha256: sha256Hex(bytes), size: String(bytes.length)});
    }
    // Each report's record ids are its CSV's, and its CSV is the snapshot's frozen one.
    const risks = listed.get(`${REPORT_BUNDLE_FILE.reports}/03-risks-${today}-draft.csv`);
    expect(risks?.sha256).toBe(snapshot.files.find((file: {kind: string}) => file.kind === CIMA_REPORT_KIND.risks).csvSha256);
    const riskIds = (await as('auditor', 'GET', `${base()}/risks`)).body.risks.map((risk: {id: string}) => risk.id);
    expect(risks?.recordIds).toBe(riskIds.join(' '));
    // The clean evidence file is attached, under its id.
    const attachment = entries.find((entry) => entry.name.startsWith(`${REPORT_BUNDLE_FILE.attachments}/`));
    expect(attachment?.name).toMatch(/-v1-restore-notes\.txt$/);
    expect(Buffer.from(attachment!.content as Buffer).equals(RESTORE_NOTES)).toBe(true);
    // No token hash, no key, no other entity's provider.
    const everything = entries.map((entry) => Buffer.from(entry.content as Buffer).toString('latin1')).join('\n');
    const hashes = (await t.db.select({tokenHash: cimaReportDownloadLinks.tokenHash}).from(cimaReportDownloadLinks)).map((row) => row.tokenHash);
    expect(hashes.length).toBeGreaterThan(0);
    for (const secret of [...hashes, keyA, 'Contoso Lagoon Hosting', 'Lagoon Funds Ltd']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('T12, AC4: a report made before an edit stays unchanged; the current state is exported separately; an approved snapshot never changes', async () => {
    const snapshot = await generate();
    const frozen = await csvOf(CIMA_REPORT_KIND.risks, {snapshotId: snapshot.id});
    expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'Key person dependency'})).status).toBe(201);
    expect(await csvOf(CIMA_REPORT_KIND.risks, {snapshotId: snapshot.id})).toEqual(frozen);
    expect(await csvOf(CIMA_REPORT_KIND.risks)).toHaveLength(frozen.length + 1);

    expect((await as('reviewer', 'POST', `${base()}/report-snapshots/${snapshot.id}/approve`)).status).toBe(200);
    const approved = (await as('auditor', 'GET', `${base()}/report-snapshots`)).body.snapshots[0];
    const pdf = approved.files.find((file: {kind: string}) => file.kind === CIMA_REPORT_KIND.risks);
    expect(pdf.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    const first = (await download('auditor', {format: REPORT_FORMAT.pdf, kind: CIMA_REPORT_KIND.risks, snapshotId: snapshot.id})).body as Buffer;
    expect(sha256Hex(first)).toBe(pdf.pdfSha256);
    // The database refuses any change to it, its files or a delete.
    await expect(t.client.query(`update cima_report_snapshots set as_of = '2020-01-01' where id = '${snapshot.id}'`)).rejects.toThrow(/never changed/);
    await expect(t.client.query(`update cima_report_snapshot_files set row_count = 0 where snapshot_id = '${snapshot.id}'`)).rejects.toThrow(/never changed/);
    await expect(t.client.query(`delete from cima_report_snapshots where id = '${snapshot.id}'`)).rejects.toThrow(/never changed/);
  });

  it('T12: an unapproved report says Draft; only someone other than its generator approves it, signed in, once', async () => {
    const snapshot = await generate('owner');
    expect(coverValue((await preview(CIMA_REPORT_KIND.risks, `?snapshot=${snapshot.id}`)).report, 'Approval status')).toBe('Draft: not approved');
    const approve = (who: Who | 'key') => callApi(who === 'key' ? keyA : tokens[who], 'POST', `${base()}/report-snapshots/${snapshot.id}/approve`);
    const own = await approve('owner');
    expect(own.status).toBe(403);
    expect(own.body.error).toMatch(/someone else must approve it/);
    expect((await approve('key')).status).toBe(403);
    expect((await approve('contributor')).status).toBe(403);
    expect((await approve('reviewer')).status).toBe(200);
    expect((await approve('reviewer')).status).toBe(400);
    const approved = await preview(CIMA_REPORT_KIND.risks, `?snapshot=${snapshot.id}`);
    expect(approved.status).toBe(REPORT_STATUS.approved);
    expect(coverValue(approved.report, 'Approval status')).toMatch(/^Approved by Riley Reviewer on \d{4}-\d{2}-\d{2}$/);
    // The current state is never approved.
    expect(coverValue((await preview(CIMA_REPORT_KIND.risks)).report, 'Approval status')).toBe('Draft: not approved');
    expect((await t.db.select().from(auditEvents).where(eq(auditEvents.subjectId, snapshot.id))).map((event) => event.action).sort()).toEqual(
      [AUDIT_ACTION.reportSnapshotApproved, AUDIT_ACTION.reportSnapshotGenerated].sort(),
    );
  });

  it('security: removing a person’s data deletes every draft snapshot with its files, owners, cited evidence and links; an approved snapshot stays as it was', async () => {
    const dana = await createPerson(t.db, workspaceA, {name: 'Dana Draftowner', email: 'dana@example.test'});
    expect((await as('contributor', 'POST', `${base()}/risks`, {title: 'Vendor lock-in', ownerId: dana.id})).status).toBe(201);
    const approved = await generate();
    await approve(approved.id);
    const frozen = await csvOf(CIMA_REPORT_KIND.risks, {snapshotId: approved.id});
    const draft = await generate();
    expect((await link('auditor', {format: REPORT_FORMAT.zip, snapshotId: draft.id})).status).toBe(200);
    expect(await rowsIn('cima_report_snapshot_evidence', 'snapshot_id', draft.id)).toHaveLength(1);
    await removePersonalData(t.db, workspaceA, dana.id, SYSTEM_ACTOR);
    expect((await csvOf(CIMA_REPORT_KIND.risks)).flat()).not.toContain('Dana Draftowner');
    expect(await rowsIn('cima_report_snapshots', 'id', draft.id)).toHaveLength(0);
    for (const table of ['cima_report_snapshot_files', 'cima_report_snapshot_owners', 'cima_report_snapshot_evidence', 'cima_report_download_links']) {
      expect(await rowsIn(table, 'snapshot_id', draft.id), table).toHaveLength(0);
    }
    const listed = (await callApi(tokens.owner, 'GET', `${base()}/report-snapshots`)).body.snapshots as {id: string; generatedByName: string}[];
    expect(listed).toEqual([expect.objectContaining({id: approved.id, generatedByName: 'Casey Contributor'})]);
    expect(await csvOf(CIMA_REPORT_KIND.risks, {snapshotId: approved.id})).toEqual(frozen);
  });

  it('T10, AC4: a snapshot’s bundle attaches the evidence versions its reports cite, never a later one; a file no longer held is listed with its SHA-256', async () => {
    const snapshot = await generate();
    await approve(snapshot.id);
    const first = await bundle({snapshotId: snapshot.id});
    expect(attachmentsOf(first)).toEqual([`${REPORT_BUNDLE_FILE.attachments}/${evidenceId}-v1-restore-notes.txt`]);
    // A file on its own says what it is: the snapshot's day and status, downloaded alone or taken out of the bundle.
    expect((await link('auditor', {format: REPORT_FORMAT.csv, kind: CIMA_REPORT_KIND.risks, snapshotId: snapshot.id})).body.link.fileName).toBe(`03-risks-${today}-approved.csv`);
    const csvNames = (entries: {name: string}[]) => entries.map((entry) => entry.name).filter((name) => name.startsWith(`${REPORT_BUNDLE_FILE.reports}/03-risks`));
    expect(csvNames(first)).toEqual([`${REPORT_BUNDLE_FILE.reports}/03-risks-${today}-approved.pdf`, `${REPORT_BUNDLE_FILE.reports}/03-risks-${today}-approved.csv`]);
    // A new version of the cited evidence, and new evidence, after the snapshot.
    const file = (name: string, text: string) => ({name, contentBase64: Buffer.from(text).toString('base64')});
    const replaced = await as('contributor', 'POST', `${base()}/evidence/${evidenceId}/versions`, {collectedOn: today, expiresOn: addDaysIso(today, 365), file: file('restore-notes-v2.txt', 'Second restore, 5 hours.\n')});
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(201);
    const added = await as('contributor', 'POST', `${base()}/evidence`, {title: 'Backup policy', collectedOn: today, expiresOn: addDaysIso(today, 365), assetIds: [crmAsset], file: file('backup-policy.txt', 'Nightly backups.\n')});
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    await t.db.update(evidenceVersions).set({scanStatus: SCAN_STATUS.clean});
    const second = await bundle({snapshotId: snapshot.id});
    expect(attachmentsOf(second)).toEqual(attachmentsOf(first));
    expect(manifestOf(second)).toEqual(manifestOf(first));
    // The current state attaches what is current today, and its reports say so.
    const currentBundle = await bundle();
    expect(csvNames(currentBundle)).toContain(`${REPORT_BUNDLE_FILE.reports}/03-risks-${today}-current.csv`);
    const current = attachmentsOf(currentBundle);
    expect(current).toHaveLength(2);
    expect(current).toEqual(expect.arrayContaining([`${REPORT_BUNDLE_FILE.attachments}/${evidenceId}-v2-restore-notes-v2.txt`, `${REPORT_BUNDLE_FILE.attachments}/${added.body.evidence.id}-v1-backup-policy.txt`]));
    // Retention removed the cited version's bytes: the manifest still names it, with the SHA-256 recorded when it was added.
    await t.db.update(evidenceVersions).set({bytes: null, filesDeletedAt: new Date()}).where(and(eq(evidenceVersions.evidenceId, evidenceId), eq(evidenceVersions.version, 1)));
    const gone = await bundle({snapshotId: snapshot.id});
    expect(attachmentsOf(gone)).toEqual([]);
    expect(manifestOf(gone)).toContainEqual([`${REPORT_BUNDLE_FILE.attachments}/${evidenceId}-v1-restore-notes.txt`, sha256Hex(RESTORE_NOTES), '', '1', evidenceId, NOT_HELD]);
  }, 15_000);

  it('T10, AC4: evidence a snapshot cites that was not usable when it was made is never attached, even once clean; the manifest lists every cited file', async () => {
    // A second file on the CRM asset, still waiting for its scan when the snapshot is made.
    const waiting = await as('contributor', 'POST', `${base()}/evidence`, {title: 'Backup policy', collectedOn: today, expiresOn: addDaysIso(today, 365), assetIds: [crmAsset], file: {name: 'backup-policy.txt', contentBase64: Buffer.from('Nightly backups.\n').toString('base64')}});
    expect(waiting.status, JSON.stringify(waiting.body)).toBe(201);
    const snapshot = await generate();
    // The scan comes back clean before approval: still not attached.
    await t.db.update(evidenceVersions).set({scanStatus: SCAN_STATUS.clean});
    await approve(snapshot.id);
    const entries = await bundle({snapshotId: snapshot.id});
    const waitingId = waiting.body.evidence.id;
    expect(attachmentsOf(entries)).toEqual([`${REPORT_BUNDLE_FILE.attachments}/${evidenceId}-v1-restore-notes.txt`]);
    expect(manifestOf(entries)).toContainEqual([`${REPORT_BUNDLE_FILE.attachments}/${waitingId}-v1-backup-policy.txt`, sha256Hex(Buffer.from('Nightly backups.\n')), '', '1', waitingId, NOT_USABLE]);
    // Every version the frozen reports cite is in the manifest, attached or listed.
    const assets = await csvOf(CIMA_REPORT_KIND.assets, {snapshotId: snapshot.id});
    const cited = assets.slice(1).flatMap((row) => row[assets[0].indexOf(REPORT_COLUMN.evidence)].split('; ').filter(Boolean));
    expect(cited).toHaveLength(2);
    const files = manifestOf(entries).map((row) => row[0]);
    for (const reference of cited) {
      const [id, version] = reference.split(' ');
      expect(files.some((file) => file.startsWith(`${REPORT_BUNDLE_FILE.attachments}/${id}-${version}-`)), reference).toBe(true);
    }
  });

  it('security: generating a snapshot and removing a person’s data each take the workspace’s snapshot lock first, so a draft made while a name is removed is deleted with it', async () => {
    const transactions: {query: string; params: unknown[]}[][] = [];
    let current: {query: string; params: unknown[]}[] = [];
    t = {
      ...t,
      db: drizzle(t.client, {
        schema,
        logger: {
          logQuery: (query, params) => {
            current.push({query, params});
          },
        },
      }),
    };
    const transaction = t.client.transaction.bind(t.client);
    vi.spyOn(t.client, 'transaction').mockImplementation(((work) => {
      current = [];
      transactions.push(current);
      return transaction(work);
    }) as typeof t.client.transaction);
    const snapshot = await generate();
    const dana = await createPerson(t.db, workspaceA, {name: 'Dana Draftowner', email: 'dana@example.test'});
    await removePersonalData(t.db, workspaceA, dana.id, SYSTEM_ACTOR);
    const lock = {query: 'select pg_advisory_xact_lock(hashtext($1))', params: [`${REPORT_SNAPSHOT_LOCK}:${workspaceA}`]};
    const doing = (statement: string) => transactions.find((queries) => queries.some((sent) => sent.query.startsWith(statement))) ?? [];
    // Generating: the lock opens the service's own transaction (a savepoint inside the route's idempotency one), so every
    // register is read after it; only the idempotency bookkeeping comes before.
    const generating = doing('insert into "cima_report_snapshots"');
    const lockedAt = generating.findIndex((sent) => sent.query === lock.query);
    expect(generating[lockedAt]).toEqual(lock);
    expect(generating[lockedAt - 1].query).toMatch(/^savepoint /);
    expect(generating.slice(0, lockedAt - 1).every((sent) => sent.query.includes('"idempotency_keys"'))).toBe(true);
    // Removing: the lock is the first statement, before the person's row is locked and the drafts are deleted.
    expect(doing('delete from "cima_report_snapshots"')[0]).toEqual(lock);
    expect(await rowsIn('cima_report_snapshots', 'id', snapshot.id)).toHaveLength(0);
  });

  it('S07: a snapshot citing more evidence versions than one insert may hold is written in batches in one transaction: every citation is kept, or none and no snapshot', async () => {
    for (const title of ['Backup job log', 'Access review', 'Patch report', 'Restore drill notes']) {
      const added = await as('contributor', 'POST', `${base()}/evidence`, {title, collectedOn: today, expiresOn: addDaysIso(today, 365), assetIds: [crmAsset], url: 'https://docs.example.test/evidence'});
      expect(added.status, JSON.stringify(added.body)).toBe(201);
    }
    // Postgres's parameter limit, made small: an insert of more citations than one batch is refused.
    await t.client.exec(`
      create function one_batch_per_insert() returns trigger language plpgsql as $$
      begin
        if (select count(*) from inserted) > ${REPORT_CITATION_BATCH} then raise exception 'more citations than one batch in one insert'; end if;
        return null;
      end $$;
      create trigger one_batch_per_insert after insert on cima_report_snapshot_evidence referencing new table as inserted for each statement execute function one_batch_per_insert();`);
    const snapshot = await generate();
    expect((await rowsIn('cima_report_snapshot_evidence', 'snapshot_id', snapshot.id)).length).toBe(5);

    // A later batch refused: the transaction leaves no snapshot, file, owner or citation behind.
    await t.client.exec(`
      create function refuse_second_batch() returns trigger language plpgsql as $$
      begin
        if (select count(*) from cima_report_snapshot_evidence where snapshot_id = new.snapshot_id) >= ${REPORT_CITATION_BATCH} then raise exception 'second batch refused'; end if;
        return new;
      end $$;
      create trigger refuse_second_batch before insert on cima_report_snapshot_evidence for each row execute function refuse_second_batch();`);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await as('contributor', 'POST', `${base()}/report-snapshots`)).status).toBe(500);
    quiet.mockRestore();
    const countOf = async (query: string) => (await t.client.query<{n: number}>(query)).rows[0].n;
    expect(await countOf('select count(*)::int as n from cima_report_snapshots')).toBe(1);
    for (const table of ['cima_report_snapshot_files', 'cima_report_snapshot_owners', 'cima_report_snapshot_evidence']) {
      expect(await countOf(`select count(distinct snapshot_id)::int as n from ${table}`), table).toBe(1);
    }
  });

  it('S07: the Reports tab counts each report without the evidence vault, and its counts are the report’s own: the records and the records with gaps in its CSV', async () => {
    const summaries = (await as('auditor', 'GET', `${base()}/reports`)).body.reports;
    for (const kind of CIMA_REPORT_KINDS) {
      const [header, ...records] = await csvOf(kind);
      const gapsAt = header.indexOf(REPORT_COLUMN.gaps);
      const summary = summaries.find((row: {kind: string}) => row.kind === kind);
      expect({rowCount: summary.rowCount, gapCount: summary.gapCount}, kind).toEqual({rowCount: records.length, gapCount: records.filter((record) => record[gapsAt] !== '').length});
    }
    expect(summaries.some((row: {gapCount: number}) => row.gapCount > 0)).toBe(true);
  });

  it('T12: a draft’s owners and cited evidence never change either; only its files take their PDF', async () => {
    const draft = await generate();
    const refused = /never changed/;
    await expect(t.client.query(`update cima_report_snapshot_owners set name = 'Someone Else' where snapshot_id = $1`, [draft.id])).rejects.toThrow(refused);
    await expect(t.client.query(`update cima_report_snapshot_evidence set is_usable = false where snapshot_id = $1`, [draft.id])).rejects.toThrow(refused);
    await expect(t.client.query(`update cima_report_snapshot_files set row_count = 0 where snapshot_id = $1`, [draft.id])).rejects.toThrow(refused);
  });

  it('T12: nothing is added to an approved snapshot, no snapshot table is emptied, and an approved snapshot goes only with its legal entity or workspace', async () => {
    const snapshot = await generate();
    await approve(snapshot.id);
    const refused = /never changed/;
    await expect(t.client.query(`insert into cima_report_snapshot_owners (id, workspace_id, entity_id, snapshot_id, position, name) values (gen_random_uuid(), $1, $2, $3, 99, 'Mallory Inserted')`, [workspaceA, entity, snapshot.id])).rejects.toThrow(refused);
    await expect(
      t.client.query(`insert into cima_report_snapshot_files (id, workspace_id, entity_id, snapshot_id, report_kind, row_count, csv, csv_sha256) select gen_random_uuid(), workspace_id, entity_id, snapshot_id, report_kind, 0, csv, csv_sha256 from cima_report_snapshot_files where snapshot_id = $1 limit 1`, [snapshot.id]),
    ).rejects.toThrow(refused);
    await expect(
      t.client.query(`insert into cima_report_snapshot_evidence (id, workspace_id, entity_id, snapshot_id, evidence_version_id) select gen_random_uuid(), workspace_id, entity_id, $1, id from evidence_versions where evidence_id = $2`, [snapshot.id, evidenceId]),
    ).rejects.toThrow(refused);
    for (const table of ['cima_report_snapshot_owners', 'cima_report_snapshot_evidence', 'cima_report_snapshots cascade']) {
      await expect(t.client.query(`truncate ${table}`), table).rejects.toThrow(refused);
    }
    expect(coverValue((await preview(CIMA_REPORT_KIND.risks, `?snapshot=${snapshot.id}`)).report, 'Owner')).toBe('Morgan Admin');
    await expect(t.client.query(`delete from cima_report_snapshots where id = $1`, [snapshot.id])).rejects.toThrow(refused);
    // Another entity's approved snapshot, to go with the workspace.
    const lagoon = (await callApi(tokens.owner, 'POST', `${base(otherEntity)}/report-snapshots`)).body.snapshot;
    await t.client.query(`update cima_report_snapshots set approved_at = now(), approved_by_name = 'Riley Reviewer' where id = $1`, [lagoon.id]);
    await t.client.query(`delete from legal_entities where id = $1`, [entity]);
    expect(await rowsIn('cima_report_snapshots', 'id', snapshot.id)).toHaveLength(0);
    expect(await rowsIn('cima_report_snapshots', 'id', lagoon.id)).toHaveLength(1);
    await t.client.query(`delete from workspaces where id = $1`, [workspaceA]);
    expect((await t.client.query(`select 1 from cima_report_snapshots`)).rows).toHaveLength(0);
  });

  it('security: a report download another site asks for is refused before any link is made', async () => {
    vi.stubEnv(ENV.appUrl, 'http://app.example.test');
    const send = vi.fn(async () => Response.json({error: 'Not found'}, {status: 404}));
    vi.stubGlobal('fetch', send);
    const ask = (site: string) => downloadPage(new Request(`http://app.example.test/governance/cima/${entity}/reports/download?format=zip`, {headers: {[API_HEADER.secFetchSite]: site}}), {params: Promise.resolve({entityId: entity})});
    for (const site of ['cross-site', 'same-site']) {
      expect((await ask(site)).status, site).toBe(403);
    }
    expect(send).not.toHaveBeenCalled();
    expect((await ask(FETCH_SITE.sameOrigin)).status).toBe(404);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('T12: missing evidence and overdue tasks appear as unresolved gaps', async () => {
    const controls = await csvOf(CIMA_REPORT_KIND.controls);
    const gapsAt = controls[0].indexOf(REPORT_COLUMN.gaps);
    expect(controls.slice(1).some((row) => row[gapsAt].includes(CONTROL_STATUS_LABEL[CONTROL_STATUS.missingEvidence]))).toBe(true);
    const findingRows = await csvOf(CIMA_REPORT_KIND.findings);
    expect(findingRows[1][0]).toBe(findingId);
    expect(findingRows[1][findingRows[0].indexOf(REPORT_COLUMN.gaps)]).toContain(FINDING_GAP_LABEL[FINDING_GAP.overdue]);
    const gaps = (await preview(CIMA_REPORT_KIND.findings)).report.sections[1].blocks[0].table.rows;
    expect(gaps).toEqual([['Restore took longer than the RTO', expect.stringContaining(FINDING_GAP_LABEL[FINDING_GAP.overdue])]]);
    // A provider's unknown facts are gaps too, never a pass.
    const providers = await csvOf(CIMA_REPORT_KIND.providers);
    expect(providers[1][providers[0].indexOf(REPORT_COLUMN.gaps)]).toContain(ARRANGEMENT_GAP_LABEL[ARRANGEMENT_GAP.contractMissing]);
  });

  it('T12: a redacted export leaves out sensitive values and attachments', async () => {
    const snapshot = await generate();
    const redacted = await csvOf(CIMA_REPORT_KIND.assets, {snapshotId: snapshot.id, isRedacted: true});
    const plain = await csvOf(CIMA_REPORT_KIND.assets, {snapshotId: snapshot.id});
    expect(plain.flat()).toEqual(expect.arrayContaining(['Client onboarding and KYC files', 'Priya Natarajan']));
    expect(redacted.flat()).not.toEqual(expect.arrayContaining(['Client onboarding and KYC files']));
    expect(redacted.flat()).not.toContain('Priya Natarajan');
    expect(redacted[1]).toContain(REDACTED);
    expect(redacted[1][0]).toBe(plain[1][0]);
    const entries = await bundle({snapshotId: snapshot.id, isRedacted: true});
    expect(entries.some((entry) => entry.name.startsWith(`${REPORT_BUNDLE_FILE.attachments}/`))).toBe(false);
    expect(entries.map((entry) => entry.name)).toContain(`${REPORT_BUNDLE_FILE.reports}/03-risks-${today}-draft-redacted.csv`);
    const everything = entries.map((entry) => Buffer.from(entry.content as Buffer).toString('latin1')).join('\n');
    for (const sensitive of ['Priya Natarajan', 'Morgan Admin', 'Casey Contributor', 'Client onboarding and KYC files', 'Standby site restore notes', 'Restore took longer', 'Cloud hosting of the client portal', 'Fax relay']) {
      expect(everything).not.toContain(sensitive);
    }
    const cover = (await preview(CIMA_REPORT_KIND.assets, `?snapshot=${snapshot.id}&redacted=true`)).report;
    expect(coverValue(cover, 'Owner')).toBe(REDACTED);
  });

  it('T12, S02: an unauthorised user is refused: no role reads nothing, an auditor or a key cannot generate, and a link works only for who asked', async () => {
    for (const url of [`${base()}/reports`, `${base()}/reports/${CIMA_REPORT_KIND.risks}`, `${base()}/report-snapshots`]) {
      expect((await as('outsider', 'GET', url)).status).toBe(404);
    }
    expect((await link('outsider', {format: REPORT_FORMAT.zip})).status).toBe(404);
    expect((await as('auditor', 'POST', `${base()}/report-snapshots`)).status).toBe(403);
    const byKey = await callApi(keyA, 'POST', `${base()}/report-snapshots`);
    expect(byKey.status).toBe(403);
    expect(byKey.body.error).toMatch(/signed in/);
    const made = (await link('auditor', {format: REPORT_FORMAT.csv, kind: CIMA_REPORT_KIND.risks})).body.link;
    expect((await as('contributor', 'GET', made.url)).status).toBe(404);
    expect((await as('auditor', 'GET', made.url)).status).toBe(200);
  });

  it('AC4: a download link is short-lived and works once; each export is an audit event naming the file and its SHA-256', async () => {
    const made = (await link('auditor', {format: REPORT_FORMAT.csv, kind: CIMA_REPORT_KIND.providers})).body.link;
    expect(new Date(made.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000);
    const first = await as('auditor', 'GET', made.url);
    expect(first.headers.get(API_HEADER.contentDisposition)).toBe(`attachment; filename="${made.fileName}"`);
    expect(first.headers.get(API_HEADER.contentTypeOptions)).toBe('nosniff');
    expect((await as('auditor', 'GET', made.url)).status).toBe(404);
    const [event] = await t.db.select().from(auditEvents).where(and(eq(auditEvents.action, AUDIT_ACTION.reportExported), eq(auditEvents.subjectId, entity)));
    // The file's bytes start with the byte order mark, which reading the answer as text drops.
    expect(event).toMatchObject({subjectKind: AUDIT_SUBJECT.legalEntity, note: made.fileName, toValue: sha256Hex(Buffer.from(`\uFEFF${String(first.body)}`))});
    // An expired link is refused.
    const late = (await link('auditor', {format: REPORT_FORMAT.zip})).body.link;
    await t.db.update(cimaReportDownloadLinks).set({expiresAt: new Date(Date.now() - 1000)});
    expect((await as('auditor', 'GET', late.url)).status).toBe(404);
  });

  it('AC4: download links are rate-limited per person, counted before the request is checked', async () => {
    for (let index = 0; index < REPORT_EXPORT_RATE_LIMIT; index++) {
      expect((await link('reviewer', {format: 'docx'})).status).toBe(400);
    }
    const refused = await link('reviewer', {format: REPORT_FORMAT.zip});
    expect(refused.status).toBe(429);
    expect(refused.headers.get(API_HEADER.retryAfter)).toMatch(/^\d+$/);
    expect((await link('auditor', {format: REPORT_FORMAT.zip})).status).toBe(200);
  });

  it('edge: an entity with nothing recorded says so in every report, never a pass, and names the missing pack as a gap', async () => {
    const empty = await preview(CIMA_REPORT_KIND.risks, '');
    expect(empty.rowCount).toBe(1);
    const lagoon = (await callApi(tokens.owner, 'GET', `${base(otherEntity)}/reports/${CIMA_REPORT_KIND.risks}`)).body;
    expect(lagoon.rowCount).toBe(0);
    expect(coverValue(lagoon.report, 'Control pack')).toBe('No active control pack: a gap');
    expect(lagoon.report.sections[0].blocks[0]).toMatchObject({table: {rows: []}, empty: expect.stringMatching(/not that nothing is needed/)});
    expect(lagoon.report.sections[3].blocks[0].empty).toMatch(/No clause is cited/);
  });

  it('edge: a bundle or a report is asked for in the right shape; a snapshot of another entity is not found', async () => {
    expect((await link('auditor', {format: REPORT_FORMAT.zip, kind: CIMA_REPORT_KIND.risks})).status).toBe(400);
    expect((await link('auditor', {format: REPORT_FORMAT.pdf})).status).toBe(400);
    expect((await link('auditor', {format: REPORT_FORMAT.pdf, kind: 'payroll'})).status).toBe(404);
    const snapshot = await generate();
    const elsewhere = await callApi(tokens.owner, 'POST', `${base(otherEntity)}/report-links`, {body: {format: REPORT_FORMAT.zip, snapshotId: snapshot.id}});
    expect(elsewhere.status).toBe(404);
    expect((await callApi(tokens.owner, 'GET', `${base(otherEntity)}/reports/${CIMA_REPORT_KIND.risks}?snapshot=${snapshot.id}`)).status).toBe(404);
  });
});
