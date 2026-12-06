import {count, eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  APP_KIND,
  AUDIT_ACTION,
  WORKSPACE_EXPORT_BATCH_SIZE,
  WORKSPACE_EXPORT_FAILED_MESSAGE,
  WORKSPACE_EXPORT_MAX_MS,
  WORKSPACE_EXPORT_STALL_MS,
  WORKSPACE_EXPORT_STOP,
  WORKSPACE_EXPORT_STREAM_HIGH_WATER_BYTES,
} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import type {AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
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

  it('AC2: the export is one consistent snapshot — app owner ids resolve in people.csv, and the export audit is recorded once', async () => {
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

/** Every byte a reader gets, and the error the stream ends with (null when it closes cleanly). */
async function readToEnd(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<{bytes: Buffer; error: Error | null}> {
  const parts: Buffer[] = [];
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) {
        return {bytes: Buffer.concat(parts), error: null};
      }
      parts.push(Buffer.from(value));
    }
  } catch (error) {
    return {bytes: Buffer.concat(parts), error: error as Error};
  }
}

describe('[55] workspace export: audit first, deadlines, redacted errors (review of dea63c1)', () => {
  let t: TestDb;
  const exportEvents = () => t.db.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, AUDIT_ACTION.workspaceExported));

  beforeEach(async () => {
    t = await createTestDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('the audit event is written before the first byte: a download dropped after one chunk is still recorded', async () => {
    const reader = exportWorkspaceStream(t.db, t.workspaceId, ACTOR).getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    expect(await exportEvents()).toHaveLength(1);
  }, 60_000);

  it('a failing audit write fails the export before any byte is sent; the reader and the log never see its message', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failingAudit = new Proxy(t.db, {
      get(target, prop) {
        if (prop === 'insert') {
          return () => {
            throw Object.assign(new Error(`Failed query: insert into audit_events params: ${ACTOR.name}`), {code: '57P01'});
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as unknown as AppDatabase;
    const {bytes, error} = await readToEnd(exportWorkspaceStream(failingAudit, t.workspaceId, ACTOR).getReader());
    expect(bytes.length).toBe(0);
    expect(error?.message).toBe(WORKSPACE_EXPORT_FAILED_MESSAGE);
    expect(await exportEvents()).toHaveLength(0);
    expect(errors).toHaveBeenCalledWith(WORKSPACE_EXPORT_FAILED_MESSAGE, {name: 'Error', code: '57P01'});
    expect(JSON.stringify(errors.mock.calls)).not.toContain(ACTOR.name);
  }, 60_000);

  it('a reader that reads nothing for the stall deadline: the snapshot rolls back, the database answers others, the stream errors', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    // More than the high-water mark, so the producer has to wait for the reader.
    await t.db.insert(schema.people).values(Array.from({length: 1200}, (_, i) => ({id: newId(), workspaceId: t.workspaceId, name: `Fictional Person ${i} ${'q'.repeat(60)}`, email: `p${i}@example.test`})));
    const reader = exportWorkspaceStream(t.db, t.workspaceId, ACTOR, new Date(), {stallMs: 50, maxMs: WORKSPACE_EXPORT_MAX_MS}).getReader();
    await reader.read();
    const otherRequest = t.db.select().from(schema.apps).then(() => 'answered');
    const blocked = new Promise((resolve) => setTimeout(() => resolve('blocked'), 3000));
    expect(await Promise.race([otherRequest, blocked])).toBe('answered');
    const {error} = await readToEnd(reader);
    expect(error?.message).toBe(WORKSPACE_EXPORT_FAILED_MESSAGE);
    expect(errors).toHaveBeenCalledWith(WORKSPACE_EXPORT_FAILED_MESSAGE, {name: WORKSPACE_EXPORT_STOP.stalled, code: undefined});
  }, 60_000);

  it('a slow but steady download is never cut off: every read is at most the high-water mark, so only a reader that stops stalls', async () => {
    await t.db.insert(schema.people).values(Array.from({length: 1200}, (_, i) => ({id: newId(), workspaceId: t.workspaceId, name: `Fictional Person ${i} ${'q'.repeat(60)}`, email: `p${i}@example.test`})));
    const stallMs = 100;
    // Sends a high-water mark's worth in half the stall deadline, but a whole 1000-row batch in more than the deadline.
    const bytesPerMs = WORKSPACE_EXPORT_STREAM_HIGH_WATER_BYTES / (stallMs / 2);
    const reader = exportWorkspaceStream(t.db, t.workspaceId, ACTOR, new Date(), {stallMs, maxMs: WORKSPACE_EXPORT_MAX_MS}).getReader();
    const parts: Buffer[] = [];
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      expect(read.value.byteLength).toBeLessThanOrEqual(WORKSPACE_EXPORT_STREAM_HIGH_WATER_BYTES);
      parts.push(Buffer.from(read.value));
      await new Promise((resolve) => setTimeout(resolve, read.value.byteLength / bytesPerMs));
    }
    const people = readStoredZip(Buffer.concat(parts)).find((entry) => entry.name === 'people.csv');
    expect(parseCsv(Buffer.from(people?.content ?? []).toString('utf8'))).toHaveLength(1201);
  }, 60_000);

  it('an export that runs past its total time cap stops with the generic error and never completes the ZIP', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const {bytes, error} = await readToEnd(exportWorkspaceStream(t.db, t.workspaceId, ACTOR, new Date(), {stallMs: WORKSPACE_EXPORT_STALL_MS, maxMs: 1}).getReader());
    expect(error?.message).toBe(WORKSPACE_EXPORT_FAILED_MESSAGE);
    expect(() => readStoredZip(bytes)).toThrow();
    expect(errors).toHaveBeenCalledWith(WORKSPACE_EXPORT_FAILED_MESSAGE, {name: WORKSPACE_EXPORT_STOP.tooLong, code: undefined});
  }, 60_000);
});
