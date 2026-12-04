import {count, eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, WORKSPACE_EXPORT_BATCH_SIZE} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import * as schema from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {readStoredZip} from '@/lib/zip';
import {createApp} from './apps';
import {createPerson} from './people';
import {exportWorkspace, exportWorkspaceStream} from './workspace-export';

/** [55] Stream the workspace export: batches into the ZIP, one snapshot, same CSV shape, bounded memory. */

const ACTOR = {name: 'Morgan Admin', keyId: null};

async function drain(stream: ReadableStream<Uint8Array>): Promise<{chunks: number; bytes: number}> {
  const reader = stream.getReader();
  let chunks = 0;
  let bytes = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) {
      return {chunks, bytes};
    }
    chunks++;
    bytes += value.byteLength;
  }
}

describe('[55] workspace export streaming', () => {
  let t: TestDb;
  let owner: {id: string};
  let portal: {id: string};

  beforeEach(async () => {
    t = await createTestDb();
    owner = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    portal = await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: owner.id});
  });

  it('AC1: the export streams — many chunks for a large table, and the stream is a ReadableStream', async () => {
    const rows = WORKSPACE_EXPORT_BATCH_SIZE + 200;
    await t.client.exec(`insert into audit_events (id, workspace_id, occurred_at, actor, action, subject_kind, subject_id, app_id, from_value, to_value, note)
      select gen_random_uuid(), '${t.workspaceId}', now(), 'System', 'app.score_changed', 'app', '${portal.id}', '${portal.id}', '80', '75', 'batch streaming check'
      from generate_series(1, ${rows})`);
    const stream = exportWorkspaceStream(t.db, t.workspaceId, ACTOR);
    expect(stream).toBeInstanceOf(ReadableStream);
    const {chunks, bytes} = await drain(stream);
    expect(chunks).toBeGreaterThan(1);
    expect(bytes).toBeGreaterThan(0);
  }, 60_000);

  it('AC2: the export is one consistent snapshot — app owner ids resolve in people.csv, and the export audit is recorded once after', async () => {
    const before = (await t.db.select({n: count()}).from(schema.auditEvents).where(eq(schema.auditEvents.workspaceId, t.workspaceId)))[0].n;
    const files = new Map(readStoredZip(await exportWorkspace(t.db, t.workspaceId, ACTOR)).map((entry) => [entry.name, Buffer.from(entry.content).toString('utf8')]));
    const peopleRows = parseCsv(files.get('people.csv') ?? '');
    const peopleIdIndex = peopleRows[0].indexOf('id');
    const peopleIds = new Set(peopleRows.slice(1).map((row) => row[peopleIdIndex]));
    const appsRows = parseCsv(files.get('apps.csv') ?? '');
    const ownerIndex = appsRows[0].indexOf('owner_id');
    const ownerIds = appsRows.slice(1).map((row) => row[ownerIndex]);
    expect(ownerIds.length).toBeGreaterThan(0);
    expect(ownerIds.every((id) => peopleIds.has(id))).toBe(true);
    const after = (await t.db.select({n: count()}).from(schema.auditEvents).where(eq(schema.auditEvents.action, AUDIT_ACTION.workspaceExported)))[0].n;
    expect(after).toBe(1);
    expect((await t.db.select({n: count()}).from(schema.auditEvents).where(eq(schema.auditEvents.workspaceId, t.workspaceId)))[0].n).toBe(before + 1);
  }, 60_000);

  it('AC3: file names, columns and formula escaping are unchanged from [41]', async () => {
    await createPerson(t.db, t.workspaceId, {name: '=HYPERLINK("https://evil.example","x")', email: 'zoe@example.test'});
    const files = new Map(readStoredZip(await exportWorkspace(t.db, t.workspaceId, ACTOR)).map((entry) => [entry.name, Buffer.from(entry.content).toString('utf8')]));
    expect(files.has('README.txt')).toBe(true);
    expect(files.has('workspace.csv')).toBe(true);
    expect(files.has('users.csv')).toBe(true);
    expect(files.has('people.csv')).toBe(true);
    expect(files.has('apps.csv')).toBe(true);
    expect(files.has('audit_events.csv')).toBe(true);
    const people = files.get('people.csv') ?? '';
    expect(people.startsWith('\uFEFF')).toBe(true);
    expect(people).toContain("'=HYPERLINK");
    expect(parseCsv(people)[0]).toEqual(expect.arrayContaining(['id', 'workspace_id', 'name', 'email']));
  }, 60_000);

  it('an empty table still gets a header-only CSV in the archive', async () => {
    const files = new Map(readStoredZip(await exportWorkspace(t.db, t.workspaceId, ACTOR)).map((entry) => [entry.name, Buffer.from(entry.content).toString('utf8')]));
    const [header, ...rows] = parseCsv(files.get('app_icons.csv') ?? '');
    expect(header).toContain('workspace_id');
    expect(rows).toEqual([]);
  }, 60_000);
});
