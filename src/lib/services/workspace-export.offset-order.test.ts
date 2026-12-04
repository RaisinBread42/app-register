import {beforeEach, describe, expect, it, vi} from 'vitest';
import {drizzle} from 'drizzle-orm/pglite';
import {APP_KIND} from '@/lib/constants';
import * as schema from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {createApp} from './apps';
import {createPerson} from './people';

vi.mock('@/lib/constants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/constants')>();
  return {...actual, WORKSPACE_EXPORT_BATCH_SIZE: 2};
});

const {exportWorkspace} = await import('./workspace-export');

const ACTOR = {name: 'Morgan Admin', keyId: null};

describe('[55] adversarial: OFFSET batch order key', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
  });

  it('AC2: batch pages must not ORDER BY only workspace_id when using OFFSET', async () => {
    const sqlLog: string[] = [];
    const db = drizzle(t.client, {
      schema,
      logger: {
        logQuery(query) {
          sqlLog.push(query);
        },
      },
    });

    const owner = await createPerson(db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    await createApp(db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.saas, ownerId: owner.id});
    for (let i = 0; i < 5; i++) {
      const person = await createPerson(db, t.workspaceId, {name: `Recipient ${i}`, email: `r${i}@example.test`});
      await db.insert(schema.alertRecipients).values({workspaceId: t.workspaceId, personId: person.id});
    }

    await exportWorkspace(db, t.workspaceId, ACTOR);

    // Unsafe: the only ORDER BY key before LIMIT/OFFSET is workspace_id (tied for every row of this export).
    // On main (no OFFSET paging) this list stays empty and the assertion passes.
    const unsafe = sqlLog.filter((sql) => {
      const normalized = sql.replace(/\s+/g, ' ').toLowerCase();
      return /\boffset\b/.test(normalized) && /order by [^,]+workspace_id[^,]*?\s+(asc|desc)\s+(limit|offset)/.test(normalized);
    });

    expect(
      unsafe,
      `OFFSET pages ordered only by workspace_id (tied for every exported row):\n${unsafe.join('\n')}`,
    ).toEqual([]);
  }, 60_000);
});
