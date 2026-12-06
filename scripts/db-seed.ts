// Load the fictional demo data into the default workspace (local and e2e only), and [107] the same demo into a second
// tenant, so tenant isolation can be checked against real-looking records (S01).
//   npm run db:seed
// It refuses a workspace that already holds apps it did not create, so it never mixes into real data.
import {drizzle} from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/db/schema';
import {ensureDemoSecondTenant, seedDemoData, type SeedResult} from '../src/lib/seed/demo-seed';
import {ensureDefaultWorkspace} from '../src/lib/services/workspaces';

function report(result: SeedResult): void {
  console.log(`Seeded demo data: ${result.peopleCreated} people, ${result.appsCreated} apps and ${result.entitiesCreated} legal entities added, ${result.appsSkipped} apps already there.`);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set (see .env.example)');
  }
  const client = postgres(url, {max: 1, onnotice: () => {}});
  try {
    const db = drizzle(client, {schema});
    report(await seedDemoData(db, await ensureDefaultWorkspace(db)));
    // Only once the default workspace took the demo: a database that holds real data stops above, with no second tenant.
    report(await seedDemoData(db, await ensureDemoSecondTenant(db)));
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
