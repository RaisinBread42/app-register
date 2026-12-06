// [83] Switch a workspace's plan (no payments yet: an operator does this once a customer has agreed to pay, or stopped).
//   npm run set-plan -- <workspace-id> free|paid --by "<label>"
// --by is required: who asked for the change or its ticket (e.g. "Sales ticket 1234"), recorded as the audit actor
// "Operator (<label>)" on the workspace.plan_changed event. Moving a workspace to free never hides or removes anything.
import {drizzle} from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {SET_PLAN_BY_FLAG} from '../src/lib/constants';
import * as schema from '../src/lib/db/schema';
import {operatorActor} from '../src/lib/services/actor';
import {setWorkspacePlan} from '../src/lib/services/plans';

const USAGE = `Usage: set-plan.ts <workspace-id> free|paid ${SET_PLAN_BY_FLAG} "<label>"`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const byAt = args.indexOf(SET_PLAN_BY_FLAG);
  const by = byAt === -1 ? undefined : args[byAt + 1];
  const [workspaceId, plan] = args.filter((_, index) => byAt === -1 || (index !== byAt && index !== byAt + 1));
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set (see .env.example)');
  }
  if (!workspaceId || !plan || !by) {
    throw new Error(USAGE);
  }
  const actor = operatorActor(by);
  const client = postgres(url, {max: 1, onnotice: () => {}});
  try {
    const db = drizzle(client, {schema});
    const saved = await setWorkspacePlan(db, workspaceId, plan, actor);
    console.log(`Workspace ${workspaceId} is on the ${saved} plan (recorded as ${actor.name})`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
