import {and, asc, eq, gt, isNotNull} from 'drizzle-orm';
import {RESTORE_CHECK_BATCH, RESTORE_PROBLEM, type RestoreProblem} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {cimaReportSnapshotEvidence, cimaReportSnapshotFiles, evidenceVersions} from '@/lib/db/schema';
import {sha256Hex} from '@/lib/hash';

/**
 * [107] S05: the check an operator runs on a restored copy of the database (docs/compliance/cima/operator-guide.md). It
 * reads every stored evidence file and every report snapshot's frozen CSV and PDF, and says whether each still hashes to
 * the SHA-256 recorded with it, and whether every evidence version a snapshot cites is still there. Read-only, across every
 * workspace: an operator tool, never reachable through the API.
 */

export type RestoreFinding = {problem: RestoreProblem; id: string};

export type RestoreCheck = {
  /** Evidence versions whose bytes are kept, each hashed and compared. */
  evidenceFiles: number;
  /**
   * Evidence versions whose bytes were deleted past retention (files_deleted_at set): only their recorded SHA-256 is kept,
   * as designed. A version with no bytes and no such date lost its file in the copy: a problem, not counted here.
   */
  evidenceNotHeld: number;
  /** Report snapshots' frozen CSVs and approved PDFs, each hashed and compared. */
  reportFiles: number;
  /** Evidence versions the snapshots cite. */
  citations: number;
  problems: RestoreFinding[];
  /** The SHA-256 of every checked id with its recorded SHA-256: the source and a faithful copy of it give the same value. */
  fingerprint: string;
};

/** Before every uuid, so the first batch starts at the beginning. */
const FIRST_ID = '00000000-0000-0000-0000-000000000000';

export async function checkRestoredFiles(db: AppDatabase): Promise<RestoreCheck> {
  const result: RestoreCheck = {evidenceFiles: 0, evidenceNotHeld: 0, reportFiles: 0, citations: 0, problems: [], fingerprint: ''};
  const recorded: string[] = [];
  await checkEvidenceFiles(db, result, recorded);
  await checkReportFiles(db, result, recorded);
  await checkCitations(db, result, recorded);
  result.fingerprint = sha256Hex(recorded.sort().join('\n'));
  return result;
}

async function checkEvidenceFiles(db: AppDatabase, result: RestoreCheck, recorded: string[]): Promise<void> {
  for (let after = FIRST_ID; ; ) {
    const rows = await db
      .select({id: evidenceVersions.id, sha256: evidenceVersions.sha256, bytes: evidenceVersions.bytes, filesDeletedAt: evidenceVersions.filesDeletedAt})
      .from(evidenceVersions)
      .where(and(gt(evidenceVersions.id, after), isNotNull(evidenceVersions.sha256)))
      .orderBy(asc(evidenceVersions.id))
      .limit(RESTORE_CHECK_BATCH);
    for (const row of rows) {
      // When its bytes were deleted is part of what a faithful copy keeps.
      recorded.push(`${RESTORE_PROBLEM.evidenceChecksum} ${row.id} ${row.sha256} ${row.filesDeletedAt?.toISOString() ?? ''}`);
      if (!row.bytes && row.filesDeletedAt) {
        result.evidenceNotHeld += 1;
        continue;
      }
      if (!row.bytes) {
        result.problems.push({problem: RESTORE_PROBLEM.evidenceFileMissing, id: row.id});
        continue;
      }
      result.evidenceFiles += 1;
      if (sha256Hex(row.bytes) !== row.sha256) {
        result.problems.push({problem: RESTORE_PROBLEM.evidenceChecksum, id: row.id});
      }
    }
    if (rows.length < RESTORE_CHECK_BATCH) return;
    after = rows[rows.length - 1].id;
  }
}

async function checkReportFiles(db: AppDatabase, result: RestoreCheck, recorded: string[]): Promise<void> {
  for (let after = FIRST_ID; ; ) {
    const rows = await db
      .select({id: cimaReportSnapshotFiles.id, csv: cimaReportSnapshotFiles.csv, csvSha256: cimaReportSnapshotFiles.csvSha256, pdf: cimaReportSnapshotFiles.pdf, pdfSha256: cimaReportSnapshotFiles.pdfSha256})
      .from(cimaReportSnapshotFiles)
      .where(gt(cimaReportSnapshotFiles.id, after))
      .orderBy(asc(cimaReportSnapshotFiles.id))
      .limit(RESTORE_CHECK_BATCH);
    for (const row of rows) {
      compareFile(result, recorded, RESTORE_PROBLEM.reportCsvChecksum, row.id, row.csv, row.csvSha256);
      if (row.pdf && row.pdfSha256) {
        compareFile(result, recorded, RESTORE_PROBLEM.reportPdfChecksum, row.id, row.pdf, row.pdfSha256);
      }
    }
    if (rows.length < RESTORE_CHECK_BATCH) return;
    after = rows[rows.length - 1].id;
  }
}

function compareFile(result: RestoreCheck, recorded: string[], problem: RestoreProblem, id: string, bytes: Uint8Array, sha256: string): void {
  recorded.push(`${problem} ${id} ${sha256}`);
  result.reportFiles += 1;
  if (sha256Hex(bytes) !== sha256) {
    result.problems.push({problem, id});
  }
}

/** A copy restored without its constraints checked (a data-only restore) can lose a cited version: each one is looked up. */
async function checkCitations(db: AppDatabase, result: RestoreCheck, recorded: string[]): Promise<void> {
  const rows = await db
    .select({id: cimaReportSnapshotEvidence.id, versionId: cimaReportSnapshotEvidence.evidenceVersionId, found: evidenceVersions.id})
    .from(cimaReportSnapshotEvidence)
    .leftJoin(evidenceVersions, eq(evidenceVersions.id, cimaReportSnapshotEvidence.evidenceVersionId));
  for (const row of rows) {
    recorded.push(`${RESTORE_PROBLEM.missingCitedVersion} ${row.id} ${row.versionId}`);
    result.citations += 1;
    if (!row.found) {
      result.problems.push({problem: RESTORE_PROBLEM.missingCitedVersion, id: row.id});
    }
  }
}
