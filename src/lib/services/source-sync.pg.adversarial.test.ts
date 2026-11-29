import {readdirSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {APP_KIND, AUDIT_ACTION, GITHUB_API_URL} from '@/lib/constants';
import {MIGRATIONS_FOLDER, type AppDatabase} from '@/lib/db/client';
import {newId} from '@/lib/db/ids';
import * as schema from '@/lib/db/schema';
import {createApp} from './apps';
import {createPerson} from './people';
import {addCredential, linkRepository, syncRepository} from './source-sync';

/**
 * ADV42 against real Postgres (PGlite runs one transaction at a time). Runs only with ADV42_PG_URL set to a throwaway
 * database (here: adv42 on the local Postgres 16, port 5433). GitHub is a fake; every token is fictional.
 */
const URL = process.env.ADV42_PG_URL;
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';
const ACTOR = {name: 'Morgan Admin', keyId: null};
const LOCK = JSON.stringify({lockfileVersion: 3, packages: {'': {dependencies: {react: '^19.0.0'}}, 'node_modules/react': {version: '19.1.0'}}});
/** Rollbacks run newest first (as each file says), down to and including 0023. */
const ROLLBACK_FILES = readdirSync(path.join(MIGRATIONS_FOLDER, 'rollback'))
  .filter((file) => file >= '0023_')
  .sort()
  .reverse();

function slowGitHub(delayMs: number) {
  return (async (input: string | URL) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const url = String(input).replace(GITHUB_API_URL, '');
    if (url === '/repos/octo-org/portal') return Response.json({default_branch: 'main', pushed_at: '2026-11-27T10:00:00Z', archived: false});
    if (url === '/repos/octo-org/portal/contents/package-lock.json?ref=main') return new Response(LOCK);
    return new Response('{"message":"Not Found"}', {status: 404});
  }) as typeof fetch;
}

describe.skipIf(!URL)('ADV42 real Postgres: migration 0023, its rollback, and two syncs at once', () => {
  const clients: postgres.Sql[] = [];
  const connect = () => {
    const client = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(client);
    return drizzle(client, {schema}) as unknown as AppDatabase;
  };
  let admin: postgres.Sql;
  let db: AppDatabase;
  let workspaceId: string;

  beforeAll(async () => {
    admin = postgres(URL!, {max: 2, onnotice: () => {}});
    db = connect();
    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
  });
  afterAll(async () => {
    await Promise.all([admin, ...clients].map((client) => client.end()));
  });
  beforeEach(async () => {
    vi.stubEnv('CREDENTIALS_KEY', randomBytes(32).toString('base64'));
    workspaceId = newId();
    await db.insert(schema.workspaces).values({id: workspaceId, name: `ADV42 ${workspaceId}`, slug: `adv42-${workspaceId}`});
  });
  afterEach(() => vi.unstubAllEnvs());

  const linkedApp = async () => {
    const owner = await createPerson(db, workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const appId = (await createApp(db, workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: owner.id})).id;
    const credential = await addCredential(db, workspaceId, {label: 'Read-only', token: TOKEN}, ACTOR);
    await linkRepository(db, workspaceId, appId, {owner: 'octo-org', name: 'portal', credentialId: credential.id});
    return appId;
  };

  it('holds: two syncs of one repository at the same moment both answer, and the dependency is imported once', async () => {
    const appId = await linkedApp();
    const [first, second] = await Promise.all([syncRepository(connect(), workspaceId, appId, slowGitHub(30)), syncRepository(connect(), workspaceId, appId, slowGitHub(30))]);
    expect([first.isOk, second.isOk]).toEqual([true, true]);
    const rows = await db.select({name: schema.appDependencies.name}).from(schema.appDependencies).where(eq(schema.appDependencies.appId, appId));
    expect(rows).toEqual([{name: 'react'}]);
  }, 60_000);

  it('holds: the rollback drops only the two new tables, keeps the audit trail, forgets the migration, and 0023 applies again over the kept rows', async () => {
    await linkedApp();
    const [{n: eventsBefore}] = await admin`select count(*)::int as n from audit_events where action = ${AUDIT_ACTION.sourceCredentialChanged}`;
    expect(eventsBefore).toBeGreaterThan(0);

    // As documented: run by hand (psql -f), so on one connection with its own BEGIN/COMMIT.
    const single = postgres(URL!, {max: 1, onnotice: () => {}});
    clients.push(single);
    for (const file of ROLLBACK_FILES) {
      await single.file(path.join(MIGRATIONS_FOLDER, 'rollback', file));
    }
    const [{tables}] = await admin`select count(*)::int as tables from information_schema.tables where table_name in ('source_credentials', 'app_repositories')`;
    expect(tables).toBe(0);
    const [{n: eventsKept}] = await admin`select count(*)::int as n from audit_events where action = ${AUDIT_ACTION.sourceCredentialChanged}`;
    expect(eventsKept).toBe(eventsBefore);

    await migrate(db as never, {migrationsFolder: MIGRATIONS_FOLDER});
    const [{again}] = await admin`select count(*)::int as again from information_schema.tables where table_name in ('source_credentials', 'app_repositories')`;
    expect(again).toBe(2);
    const [{valid}] = await admin`select convalidated as valid from pg_constraint where conname = 'audit_events_action_allowed'`;
    expect(valid).toBe(true);
  }, 60_000);
});
