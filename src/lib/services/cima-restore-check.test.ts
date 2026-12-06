import {PGlite} from '@electric-sql/pglite';
import {and, eq} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import {describe, expect, it} from 'vitest';
import {ENTITY_ROLE, EVIDENCE_KIND, MEMBER_ROLE, REPORT_BUNDLE_FILE, REPORT_FORMAT, RESTORE_PROBLEM, SCAN_STATUS} from '@/lib/constants';
import {parseCsv} from '@/lib/csv';
import * as schema from '@/lib/db/schema';
import {cimaReportSnapshotEvidence, evidenceVersions, legalEntities} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {DEMO_CIMA_ENTITY_NAME} from '@/lib/seed/cima-demo-seed';
import {seedDemoData} from '@/lib/seed/demo-seed';
import {SYSTEM_ACTOR, type Actor} from './actor';
import {approveSnapshot, createReportLink, downloadReport, generateSnapshot} from './cima-report-snapshots';
import {checkRestoredFiles} from './cima-restore-check';
import {grantEntityRole} from './legal-entities';
import {addUser, createFirstAdmin} from './users';
import {readStoredZip} from '@/lib/zip';

/** [107] S05: a restored copy of the fixture database keeps every evidence checksum and every report reference valid. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const PASSWORD = 'a long enough password';

type Fixture = {t: TestDb; entityId: string; snapshotId: string; reviewer: Actor; fileVersionId: string};

/**
 * The CIMA demo seed with its synthetic file scanned clean, and a snapshot one person generated and another approved,
 * so the database holds an evidence file, frozen CSVs and PDFs, and a citation of the file.
 */
async function fixture(): Promise<Fixture> {
  const t = await createTestDb();
  await seedDemoData(t.db, t.workspaceId);
  const {userId: adminId} = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: PASSWORD}, SETUP);
  const reviewerId = await addUser(t.db, t.workspaceId, {name: 'Riley Reviewer', email: 'riley@example.test', password: PASSWORD, role: MEMBER_ROLE.member}, SYSTEM_ACTOR);
  const admin: Actor = {name: 'Morgan Admin', keyId: null, userId: adminId};
  const reviewer: Actor = {name: 'Riley Reviewer', keyId: null, userId: reviewerId};
  const [{id: entityId}] = await t.db.select({id: legalEntities.id}).from(legalEntities).where(eq(legalEntities.legalName, DEMO_CIMA_ENTITY_NAME));
  await grantEntityRole(t.db, t.workspaceId, entityId, {userId: reviewerId, role: ENTITY_ROLE.independentReviewer}, admin, {userId: adminId, isTenantAdmin: true});
  const [file] = await t.db.update(evidenceVersions).set({scanStatus: SCAN_STATUS.clean}).where(and(eq(evidenceVersions.entityId, entityId), eq(evidenceVersions.kind, EVIDENCE_KIND.file))).returning({id: evidenceVersions.id});
  const snapshot = await generateSnapshot(t.db, t.workspaceId, entityId, '{}', admin, {userId: adminId, isTenantAdmin: true});
  await approveSnapshot(t.db, t.workspaceId, entityId, snapshot.id, reviewer, {userId: reviewerId, isTenantAdmin: false});
  return {t, entityId, snapshotId: snapshot.id, reviewer, fileVersionId: file.id};
}

/** A copy of the database as a restore from its backup makes it, run through `check` and closed after. */
async function restoredCopy<T>(t: TestDb, check: (copy: PGlite) => Promise<T>): Promise<T> {
  const copy = new PGlite({loadDataDir: await t.client.dumpDataDir('none')});
  try {
    return await check(copy);
  } finally {
    await copy.close();
  }
}

/** Writes to a copy as a damaged restore would: with triggers and foreign keys off, as a data-only restore runs. */
async function damage(copy: PGlite, statement: string, params: unknown[]): Promise<void> {
  await copy.exec('set session_replication_role = replica');
  await copy.query(statement, params);
  await copy.exec('set session_replication_role = origin');
}

describe('[107] S05 restore check', () => {
  it('S05: a restore of the fixture database and its evidence keeps every checksum and report reference valid, and the approved snapshot’s bundle rebuilt from it verifies', async () => {
    const {t, entityId, snapshotId, reviewer, fileVersionId} = await fixture();
    const source = await checkRestoredFiles(t.db);
    expect(source.problems).toEqual([]);
    // The synthetic file, nine frozen CSVs and their nine approved PDFs, and the file the snapshot cites.
    expect(source).toMatchObject({evidenceFiles: 1, evidenceNotHeld: 0, reportFiles: 18, citations: expect.any(Number)});
    expect(source.citations).toBeGreaterThan(0);

    await restoredCopy(t, async (copy) => {
      const db = drizzle(copy, {schema});
      // Same files, same ids, same recorded checksums, and every one still matches its bytes.
      expect(await checkRestoredFiles(db)).toEqual(source);
      expect(await db.select({id: cimaReportSnapshotEvidence.evidenceVersionId}).from(cimaReportSnapshotEvidence).where(eq(cimaReportSnapshotEvidence.evidenceVersionId, fileVersionId))).toHaveLength(1);

      // The approved snapshot's bundle, built from the copy: every file the manifest lists is in it with that SHA-256.
      const link = await createReportLink(db, t.workspaceId, entityId, JSON.stringify({format: REPORT_FORMAT.zip, snapshotId}), reviewer);
      const entries = readStoredZip(Buffer.from((await downloadReport(db, t.workspaceId, entityId, link.token, reviewer)).bytes));
      const [, ...manifest] = parseCsv(String(entries.find((entry) => entry.name === REPORT_BUNDLE_FILE.manifest)!.content));
      const attached = manifest.filter(([, , size]) => size !== '');
      expect(attached.length).toBe(entries.length - 1);
      for (const [name, sha256] of attached) {
        const entry = entries.find((candidate) => candidate.name === name)!;
        expect(sha256Hex(Buffer.from(entry.content)), name).toBe(sha256);
      }
      const [file] = await db.select({sha256: evidenceVersions.sha256}).from(evidenceVersions).where(eq(evidenceVersions.id, fileVersionId));
      expect(attached.filter(([name]) => name.startsWith(`${REPORT_BUNDLE_FILE.attachments}/`)).map(([, sha256]) => sha256)).toEqual([file.sha256]);
    });
  }, 60_000);

  it('edge: a byte changed in a restored evidence file or a frozen report is reported by id, while a file deleted past retention (files_deleted_at kept in the copy) is only counted as not held', async () => {
    const {t, fileVersionId} = await fixture();
    const source = await checkRestoredFiles(t.db);
    const [{id: csvId}] = (await t.client.query<{id: string}>(`select id from cima_report_snapshot_files order by id limit 1`)).rows;
    await restoredCopy(t, async (copy) => {
      await damage(copy, `update evidence_versions set bytes = $2 where id = $1`, [fileVersionId, Buffer.from('Synthetic demo file: changed after the backup\n')]);
      await damage(copy, `update cima_report_snapshot_files set csv = $2 where id = $1`, [csvId, Buffer.from('Record id\nnot the frozen report\n')]);
      const check = await checkRestoredFiles(drizzle(copy, {schema}));
      expect(check.problems).toEqual(expect.arrayContaining([{problem: RESTORE_PROBLEM.evidenceChecksum, id: fileVersionId}, {problem: RESTORE_PROBLEM.reportCsvChecksum, id: csvId}]));
      expect(check.problems).toHaveLength(2);
      // The recorded checksums themselves are unchanged: it is the bytes that no longer match them.
      expect(check.fingerprint).toBe(source.fingerprint);
    });
    // Deleted past retention before the backup, as deleteEvidenceFiles does: the copy keeps when, and only the checksum.
    await t.db.update(evidenceVersions).set({bytes: null, filesDeletedAt: new Date()}).where(eq(evidenceVersions.id, fileVersionId));
    const retained = await checkRestoredFiles(t.db);
    expect(retained).toMatchObject({problems: [], evidenceFiles: 0, evidenceNotHeld: 1});
    // When the bytes were deleted is part of the fingerprint.
    expect(retained.fingerprint).not.toBe(source.fingerprint);
    await restoredCopy(t, async (copy) => {
      expect(await checkRestoredFiles(drizzle(copy, {schema}))).toEqual(retained);
    });
  }, 60_000);

  it('S05: a restored copy that lost an evidence file, never deleted past retention (no files_deleted_at), is reported by id as a missing file, not counted as not held', async () => {
    const {t, fileVersionId} = await fixture();
    await restoredCopy(t, async (copy) => {
      // A data-only restore that dropped the file's bytes; retention never ran on this version.
      await damage(copy, `update evidence_versions set bytes = null where id = $1`, [fileVersionId]);
      const check = await checkRestoredFiles(drizzle(copy, {schema}));
      expect(check).toMatchObject({problems: [{problem: RESTORE_PROBLEM.evidenceFileMissing, id: fileVersionId}], evidenceFiles: 0, evidenceNotHeld: 0});
    });
  }, 60_000);

  it('edge: a copy that lost an evidence version a snapshot cites (a data-only restore, its constraints unchecked) is reported', async () => {
    const {t, fileVersionId} = await fixture();
    await restoredCopy(t, async (copy) => {
      await damage(copy, `delete from evidence_versions where id = $1`, [fileVersionId]);
      const check = await checkRestoredFiles(drizzle(copy, {schema}));
      const [{id: citationId}] = (await copy.query<{id: string}>(`select id from cima_report_snapshot_evidence where evidence_version_id = $1`, [fileVersionId])).rows;
      expect(check.problems).toEqual([{problem: RESTORE_PROBLEM.missingCitedVersion, id: citationId}]);
    });
  }, 60_000);
});
