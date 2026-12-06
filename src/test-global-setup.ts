import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {migrate} from 'drizzle-orm/pglite/migrator';
import type {TestProject} from 'vitest/node';
import {MIGRATED_TEST_DB_KEY} from '@/lib/constants';
import {MIGRATIONS_FOLDER} from '@/lib/db/client';
import * as schema from '@/lib/db/schema';

declare module 'vitest' {
  export interface ProvidedContext {
    [MIGRATED_TEST_DB_KEY]: string;
  }
}

/**
 * Runs the real migrations once per test run and saves the result, so each test file copies a migrated database
 * (src/lib/db/test-db.ts) instead of replaying every migration itself.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const client = new PGlite();
  await migrate(drizzle(client, {schema}), {migrationsFolder: MIGRATIONS_FOLDER});
  const dump = await client.dumpDataDir('none');
  await client.close();
  const folder = await mkdtemp(path.join(os.tmpdir(), 'app-register-test-db-'));
  const file = path.join(folder, 'migrated.tar');
  await writeFile(file, Buffer.from(await dump.arrayBuffer()));
  project.provide(MIGRATED_TEST_DB_KEY, file);
  return () => rm(folder, {recursive: true, force: true});
}
