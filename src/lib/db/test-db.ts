import {PGlite} from '@electric-sql/pglite';
import {afterEach, beforeAll} from 'vitest';
import {drizzle} from 'drizzle-orm/pglite';
import {migrate} from 'drizzle-orm/pglite/migrator';
import {ensureDefaultWorkspace} from '@/lib/services/workspaces';
import {MIGRATIONS_FOLDER, type AppDatabase} from './client';
import * as schema from './schema';

export type TestDb = {db: AppDatabase; client: PGlite; workspaceId: string};

/** The database after the real migrations, made once per test file and copied for each test. */
let migrated: Promise<Blob> | undefined;

async function migrateOnce(): Promise<Blob> {
  const client = new PGlite();
  await migrate(drizzle(client, {schema}), {migrationsFolder: MIGRATIONS_FOLDER});
  const dump = await client.dumpDataDir('none');
  await client.close();
  return dump;
}

// Every file that uses a test database migrates once before its tests, under the hook's time limit rather than the
// first test's, and closes each test's databases one test later (below).
beforeAll(async () => {
  migrated ??= migrateOnce();
  await migrated;
});

/** A fresh in-memory Postgres (PGlite) with the real migrations applied. */
export async function createTestDb(): Promise<TestDb> {
  migrated ??= migrateOnce();
  const client = new PGlite({loadDataDir: await migrated});
  thisTest.push(client);
  const db = drizzle(client, {schema});
  const workspaceId = await ensureDefaultWorkspace(db);
  return {db, client, workspaceId};
}

/**
 * Each database holds about 200 MB, so they are closed rather than left to garbage collection. A test can answer
 * while work it started is still querying (a route that fails fast on one of several reads), and closing a PGlite
 * under a running query never returns. So each test's databases are closed one test later, after that work is done.
 */
let thisTest: PGlite[] = [];
let lastTest: PGlite[] = [];

async function closeLastTestDbs(): Promise<void> {
  const closing = lastTest;
  lastTest = thisTest;
  thisTest = [];
  // Some tests close their own; closing one twice throws.
  await Promise.all(closing.filter((client) => !client.closed).map((client) => client.close()));
}

afterEach(closeLastTestDbs);
