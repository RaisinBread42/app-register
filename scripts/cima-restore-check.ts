// [107] S05: check a restored copy of the database. Every stored evidence file and every report snapshot's frozen CSV and
// PDF must still hash to the SHA-256 recorded with it, and every evidence version a snapshot cites must still be there.
//   DATABASE_URL=postgres://.../restored_copy npx tsx scripts/cima-restore-check.ts
// Read-only. It prints counts and a fingerprint (no file contents, no names), and exits 1 if anything does not match. Run
// it on the source and on the restored copy: a faithful copy gives the same fingerprint. How: docs/compliance/cima/operator-guide.md.
import {drizzle} from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/db/schema';
import {checkRestoredFiles} from '../src/lib/services/cima-restore-check';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set (see .env.example)');
  }
  const client = postgres(url, {max: 1, onnotice: () => {}});
  try {
    const check = await checkRestoredFiles(drizzle(client, {schema}));
    console.log(`Evidence files checked: ${check.evidenceFiles} (${check.evidenceNotHeld} more deleted past retention, checksum kept)`);
    console.log(`Report files checked: ${check.reportFiles}; evidence versions cited by snapshots: ${check.citations}`);
    console.log(`Fingerprint: ${check.fingerprint}`);
    for (const {problem, id} of check.problems) {
      console.log(`Problem: ${problem} ${id}`);
    }
    console.log(check.problems.length === 0 ? 'Restore check passed: every checksum and reference matches.' : `Restore check failed: ${check.problems.length} problems.`);
    process.exitCode = check.problems.length === 0 ? 0 : 1;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
