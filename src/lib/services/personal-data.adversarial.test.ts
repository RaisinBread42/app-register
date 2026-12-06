import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {and, count, eq, getTableName} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, DELIVERY_STATUS, NOTICE_CATEGORY, NOTICE_SEVERITY, PERSON_STATUS, REMOVED_PERSON_NAME, WORKSPACE_EXPORT_MEMORY_BUDGET_BYTES} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import * as schema from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {readStoredZip} from '@/lib/zip';
import {createApiKey} from './api-keys';
import {archiveApp, createApp, getApp, unarchiveApp} from './apps';
import {enterNotice} from './entered-notices';
import {applyRetention, removePersonalData} from './personal-data';
import {createPerson, getPerson, listPeopleWhoLeft, updatePerson} from './people';
import {exportWorkspace, exportWorkspaceStream} from './workspace-export';

/**
 * ADV41 (adversarial, [41]): retention boundaries, removal keyed on the address alone, removal and unarchive,
 * export completeness against the real database catalogue, export validity for standard tools, and export cost.
 * Fictional data only.
 */

const ACTOR = {name: 'Morgan Admin', keyId: null};
const TODAY = '2026-11-29';

describe('ADV41 personal data, retention and export', () => {
  let t: TestDb;
  let avery: {id: string};
  let blake: {id: string};
  let portal: {id: string};

  beforeEach(async () => {
    t = await createTestDb();
    avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    blake = await createPerson(t.db, t.workspaceId, {name: 'Blake Backup', email: 'blake@example.test'});
    portal = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: avery.id, renewalDate: '2027-06-30', noticeDeadline: '2027-05-31'});
  });

  async function deliveryCreatedAt(createdAt: Date, key: string) {
    const [alert] = await t.db.select({id: schema.noticeAlerts.id}).from(schema.noticeAlerts).where(eq(schema.noticeAlerts.appId, portal.id));
    await t.db.insert(schema.alertDeliveries).values({workspaceId: t.workspaceId, id: crypto.randomUUID(), alertId: alert.id, appId: portal.id, personId: avery.id, deadline: '2026-05-31', offsetDays: 30, deliveryKey: key, status: DELIVERY_STATUS.sent, createdAt});
  }

  it('ADV41-1 retention on 29 Feb 2028 keeps a reminder delivery that is not yet two years old (created 1 Mar 2026)', async () => {
    // Created 2026-03-01 00:00 UTC: two years old only on 2028-03-01. On 2028-02-29 05:00 it is a day short of that.
    await deliveryCreatedAt(new Date('2026-03-01T00:00:00Z'), 'not-yet-two-years-old');
    const result = await applyRetention(t.db, t.workspaceId, new Date('2028-02-29T05:00:00Z'));
    expect({removed: result.alertDeliveries, before: result.before}).toEqual({removed: 0, before: '2026-02-28T05:00:00.000Z'});
  }, 60_000);

  it('ADV41-2 a removed person whose name was typed back in can never be removed again, and drops off the Data list', async () => {
    await updatePerson(t.db, t.workspaceId, blake.id, {status: PERSON_STATUS.left, leftOn: '2026-11-01'});
    await removePersonalData(t.db, t.workspaceId, blake.id, ACTOR, TODAY);
    // Decided after the review: a removed record cannot be edited, so the old name can never be typed back in.
    await expect(updatePerson(t.db, t.workspaceId, blake.id, {name: 'Blake Backup'})).rejects.toThrow(/personal data was removed/);
    const {person: again} = await removePersonalData(t.db, t.workspaceId, blake.id, ACTOR, TODAY);
    const listed = (await listPeopleWhoLeft(t.db, t.workspaceId)).map((person) => person.id);
    expect({name: again.name, isListedForRemoval: listed.includes(blake.id)}).toEqual({name: REMOVED_PERSON_NAME, isListedForRemoval: false});
  }, 60_000);

  it('ADV41-3 a leaver given an address of the form removed-<id>@removed.invalid keeps their name: removal treats them as already removed', async () => {
    const casey = await createPerson(t.db, t.workspaceId, {name: 'Casey Leaver', email: 'casey@example.test'});
    // Decided after the review: the reserved domain is refused for anyone, so no leaver can be given such an address.
    await expect(updatePerson(t.db, t.workspaceId, casey.id, {email: `removed-${casey.id}@removed.invalid`, status: PERSON_STATUS.left, leftOn: '2026-11-01'})).rejects.toThrow(/valid email/);
    await updatePerson(t.db, t.workspaceId, casey.id, {status: PERSON_STATUS.left, leftOn: '2026-11-01'});
    const {person: removed} = await removePersonalData(t.db, t.workspaceId, casey.id, ACTOR, TODAY);
    expect(removed.name).toBe(REMOVED_PERSON_NAME);
  }, 60_000);

  it('ADV41-5 the export has a file for every table the database holds for a workspace, and every column of each (bar the documented exclusions)', async () => {
    const files = new Map(readStoredZip(await exportWorkspace(t.db, t.workspaceId, ACTOR)).map((entry) => [entry.name, Buffer.from(entry.content).toString('utf8')]));
    const catalogue = await t.client.query<{table_name: string; column_name: string}>(
      `select c.table_name, c.column_name from information_schema.columns c
       where c.table_schema = 'public' and c.table_name in (select table_name from information_schema.columns where table_schema = 'public' and column_name = 'workspace_id')
       order by c.table_name, c.ordinal_position`,
    );
    // [95] evidence_download_links: single-use, five-minute download tokens, transient like sessions; each download is in audit_events.
    // [106] cima_report_download_links: the same, for report downloads; each export is in audit_events.
    const documentedExclusions = new Set(['user_sessions', 'idempotency_keys', 'memberships', 'agent_connections', 'evidence_download_links', 'cima_report_download_links']);
    const secret = new Set(['key_hash', 'password_hash', 'token_hash', 'secret_ciphertext', 'secret_iv', 'secret_tag']);
    // [95] Evidence file bytes: a file may be unscanned or infected, and up to 4 MB each would sit in the in-memory ZIP; name, size and SHA-256 are exported.
    // [106] A report snapshot's frozen CSV and PDF bytes: downloaded from the Reports tab; row counts and SHA-256 are exported.
    const withheld = new Set(['evidence_versions.bytes', 'cima_report_snapshot_files.csv', 'cima_report_snapshot_files.pdf']);
    const missing: string[] = [];
    for (const {table_name, column_name} of catalogue.rows) {
      if (documentedExclusions.has(table_name) || secret.has(column_name) || withheld.has(`${table_name}.${column_name}`)) {
        continue;
      }
      const csv = files.get(`${table_name}.csv`);
      if (csv === undefined || !parseCsv(csv)[0].includes(column_name)) {
        missing.push(`${table_name}.${column_name}`);
      }
    }
    expect(missing).toEqual([]);
  }, 60_000);

  it('ADV41-6 the export of a workspace full of odd values opens with Python zipfile, and every CSV row has as many cells as its header', async () => {
    const odd = await createPerson(t.db, t.workspaceId, {name: '=HYPERLINK("https://evil.example","x"), Zoë "the" Ünïcode\r\nsecond line', email: 'zoe@example.test'});
    await createApp(t.db, t.workspaceId, {name: 'Café ✓ 日本語, "quoted"', kind: APP_KIND.inHouse, ownerId: odd.id, description: '@SUM(1+1)\n-2\t+3', vendor: "'already quoted"});
    await enterNotice(t.db, t.workspaceId, {category: NOTICE_CATEGORY.pricing, severity: NOTICE_SEVERITY.high, title: '+cmd|" /C calc"!A0', summary: 'line\rbreak', effectiveOn: '2027-01-01', sourceUrl: 'https://supplier.example/notice', appIds: [portal.id]}, ACTOR);
    await createApiKey(t.db, t.workspaceId, 'Daily job ✓');
    const dir = mkdtempSync(join(tmpdir(), 'adv41-zip-'));
    const path = join(dir, 'export.zip');
    writeFileSync(path, await exportWorkspace(t.db, t.workspaceId, ACTOR));
    const script = [
      'import sys, zipfile, csv, io',
      'z = zipfile.ZipFile(sys.argv[1])',
      'bad = z.testzip()',
      'problems = [] if bad is None else ["crc " + bad]',
      'for n in z.namelist():',
      '    if not n.endswith(".csv"): continue',
      '    rows = list(csv.reader(io.StringIO(z.read(n).decode("utf-8-sig"), newline="")))',
      '    problems += [n + " row " + str(i) for i, r in enumerate(rows) if len(r) != len(rows[0])]',
      'print(len(z.namelist()), problems)',
    ].join('\n');
    const out = execFileSync('python3', ['-I', '-c', script, path], {encoding: 'utf8'}).trim();
    expect(out).toMatch(/^\d+ \[\]$/);
    // Info-ZIP's unzip too, when this machine has it.
    let unzip = 'No errors detected';
    try {
      unzip = execFileSync('unzip', ['-t', path], {encoding: 'utf8'});
    } catch (error) {
      unzip = (error as {code?: string}).code === 'ENOENT' ? unzip : String((error as {stdout?: string}).stdout);
    }
    expect(unzip).toContain('No errors detected');
  }, 60_000);

  it('ADV41-7 the export is not recorded anywhere in the audit trail: an Admin can take every name and email without a trace', async () => {
    const before = (await t.db.select({n: count()}).from(schema.auditEvents).where(eq(schema.auditEvents.workspaceId, t.workspaceId)))[0].n;
    await exportWorkspace(t.db, t.workspaceId, ACTOR);
    const after = (await t.db.select({n: count()}).from(schema.auditEvents).where(eq(schema.auditEvents.workspaceId, t.workspaceId)))[0].n;
    expect(after).toBe(before + 1);
  }, 60_000);

  it('ADV41-8 [55] peak JS heap while streaming 60,000 audit events stays under the stated budget', async () => {
    // 60,000 audit events: a workspace a couple of years old with a few hundred applications reaches this.
    await t.client.exec(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id, from_value, to_value, note)
      select gen_random_uuid(), '${t.workspaceId}', now(), 'System', 'app.score_changed', 'app', '${portal.id}', '${portal.id}', '80', '75', 'Dependencies: 2 known advisories (lodash, minimist); hosting: end of support in 60 days'
      from generate_series(1, 60000)`);
    globalThis.gc?.();
    const start = process.memoryUsage();
    let peak = 0;
    let bytes = 0;
    const sample = () => {
      // JS heap only: PGlite's WASM arrayBuffers grow with the audit trail and are not the export's buffers.
      peak = Math.max(peak, process.memoryUsage().heapUsed - start.heapUsed);
    };
    const timer = setInterval(sample, 5);
    const reader = exportWorkspaceStream(t.db, t.workspaceId, ACTOR).getReader();
    for (;;) {
      const {done, value} = await reader.read();
      if (done) {
        break;
      }
      bytes += value.byteLength;
      sample();
    }
    clearInterval(timer);
    sample();
    console.info(`ADV41-8 streamed ${(bytes / 1e6).toFixed(1)} MB; peak JS heap ${(peak / 1e6).toFixed(0)} MB (budget ${(WORKSPACE_EXPORT_MEMORY_BUDGET_BYTES / 1e6).toFixed(0)} MB)`);
    expect(bytes).toBeGreaterThan(0);
    expect(peak).toBeLessThan(WORKSPACE_EXPORT_MEMORY_BUDGET_BYTES);
  }, 120_000);

  it('ADV41-9 retention in one workspace never touches another workspace in the same database (control)', async () => {
    const otherId = crypto.randomUUID();
    await t.db.insert(schema.workspaces).values({id: otherId, name: 'Fabrikam', slug: 'fabrikam'});
    const dana = await createPerson(t.db, otherId, {name: 'Dana Other', email: 'dana@example.test'});
    await t.db.insert(schema.digestDeliveries).values({id: crypto.randomUUID(), workspaceId: otherId, personId: dana.id, weekStart: '2020-01-06', status: DELIVERY_STATUS.sent, createdAt: new Date('2020-01-06T05:00:00Z')});
    expect(await applyRetention(t.db, t.workspaceId, new Date('2026-11-29T05:00:00Z'))).toMatchObject({digestDeliveries: 0});
    const [{n}] = await t.db.select({n: count()}).from(schema.digestDeliveries).where(and(eq(schema.digestDeliveries.workspaceId, otherId)));
    expect({table: getTableName(schema.digestDeliveries), kept: n}).toEqual({table: 'digest_deliveries', kept: 1});
    expect((await getPerson(t.db, t.workspaceId, avery.id)).name).toBe('Avery Owner');
  }, 60_000);
});
