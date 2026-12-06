// Load the fictional demo data into the default workspace (local and e2e only), and [107] the same demo into a second
// tenant, so tenant isolation can be checked against real-looking records (S01).
//   npm run db:seed
// It refuses a database that is not on this machine, a database with any workspace other than those two, and a
// workspace that already holds apps, people or legal entities it did not create, so it never mixes into real data.
import {drizzle} from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {isLocalDatabaseUrl} from '../src/lib/db/local-database';
import * as schema from '../src/lib/db/schema';
import {seedLocalDatabase, type SeedResult} from '../src/lib/seed/demo-seed';

function report(result: SeedResult): void {
  console.log(`Seeded demo data: ${result.peopleCreated} people, ${result.appsCreated} apps and ${result.entitiesCreated} legal entities added, ${result.appsSkipped} apps already there.`);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set (see .env.example)');
  }
  if (!isLocalDatabaseUrl(url)) {
    throw new Error('db:seed loads fictional demo data: point DATABASE_URL at a database on this machine (localhost)');
  }
  const client = postgres(url, {max: 1, onnotice: () => {}});
  try {
    const db = drizzle(client, {schema});
    for (const result of await seedLocalDatabase(db)) {
      report(result);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
