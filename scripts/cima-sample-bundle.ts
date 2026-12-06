// [107] The sample inspection bundle in docs/compliance/cima/sample-inspection-bundle, made from the fictional demo seed
// only: an in-memory database (PGlite) with the migrations, the demo data, two fictional users, and one snapshot the
// first generates and the second approves. Its bundle's files are written there unzipped, so they can be read in review.
//   npx tsx scripts/cima-sample-bundle.ts
// It needs no database and touches none. Run it again after a change to the reports or the seed.
import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import {migrate} from 'drizzle-orm/pglite/migrator';
import {ENTITY_ROLE, MEMBER_ROLE, REPORT_FORMAT} from '../src/lib/constants';
import {MIGRATIONS_FOLDER} from '../src/lib/db/client';
import * as schema from '../src/lib/db/schema';
import {legalEntities} from '../src/lib/db/schema';
import {DEMO_CIMA_ENTITY_NAME} from '../src/lib/seed/cima-demo-seed';
import {seedDemoData} from '../src/lib/seed/demo-seed';
import {SYSTEM_ACTOR, type Actor} from '../src/lib/services/actor';
import {approveSnapshot, createReportLink, downloadReport, generateSnapshot} from '../src/lib/services/cima-report-snapshots';
import {grantEntityRole} from '../src/lib/services/legal-entities';
import {addUser} from '../src/lib/services/users';
import {ensureDefaultWorkspace} from '../src/lib/services/workspaces';
import {readStoredZip} from '../src/lib/zip';

const OUT = path.join('docs', 'compliance', 'cima', 'sample-inspection-bundle');
const PASSWORD = 'a long enough password for the sample';

async function main(): Promise<void> {
  const client = new PGlite();
  try {
    const db = drizzle(client, {schema});
    await migrate(db, {migrationsFolder: MIGRATIONS_FOLDER});
    const workspaceId = await ensureDefaultWorkspace(db);
    await seedDemoData(db, workspaceId);
    const generatorId = await addUser(db, workspaceId, {name: 'Morgan Admin', email: 'morgan.admin@example.test', password: PASSWORD, role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const approverId = await addUser(db, workspaceId, {name: 'Riley Reviewer', email: 'riley.reviewer@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
    const generator: Actor = {name: 'Morgan Admin', keyId: null, userId: generatorId};
    const approver: Actor = {name: 'Riley Reviewer', keyId: null, userId: approverId};
    const [{id: entityId}] = await db.select({id: legalEntities.id}).from(legalEntities).where(eq(legalEntities.legalName, DEMO_CIMA_ENTITY_NAME));
    await grantEntityRole(db, workspaceId, entityId, {userId: approverId, role: ENTITY_ROLE.independentReviewer}, generator, {userId: generatorId, isTenantAdmin: true});
    const snapshot = await generateSnapshot(db, workspaceId, entityId, '{}', generator, {userId: generatorId, isTenantAdmin: true});
    await approveSnapshot(db, workspaceId, entityId, snapshot.id, approver, {userId: approverId, isTenantAdmin: false});
    const link = await createReportLink(db, workspaceId, entityId, JSON.stringify({format: REPORT_FORMAT.zip, snapshotId: snapshot.id}), approver);
    const bundle = await downloadReport(db, workspaceId, entityId, link.token, approver);

    rmSync(OUT, {recursive: true, force: true});
    for (const entry of readStoredZip(Buffer.from(bundle.bytes))) {
      const file = path.join(OUT, entry.name);
      mkdirSync(path.dirname(file), {recursive: true});
      writeFileSync(file, entry.content);
    }
    console.log(`Wrote the sample bundle (${bundle.fileName}) to ${OUT}`);
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
