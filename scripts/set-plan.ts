// [83] Switch a workspace's plan (no payments yet: an operator does this once a customer has agreed to pay, or stopped).
//   npm run set-plan -- <workspace-id> free|paid
// Records a workspace.plan_changed audit event. Moving a workspace to free never hides or removes anything it has.
import {drizzle} from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/db/schema';
import {OPERATOR_ACTOR} from '../src/lib/services/actor';
import {setWorkspacePlan} from '../src/lib/services/plans';

async function main(): Promise<void> {
  const [workspaceId, plan] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set (see .env.example)');
  }
  if (!workspaceId || !plan) {
    throw new Error('Usage: set-plan.ts <workspace-id> free|paid');
  }
  const client = postgres(url, {max: 1, onnotice: () => {}});
  try {
    const db = drizzle(client, {schema});
    const saved = await setWorkspacePlan(db, workspaceId, plan, OPERATOR_ACTOR);
    console.log(`Workspace ${workspaceId} is on the ${saved} plan`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
