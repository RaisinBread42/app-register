-- Hand-written inverse of drizzle/0052_cima_reports.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0051_cima_assessments' rollback (0051_cima_assessments.down.sql), and before
-- 0043_cima_controls', whose control packs snapshots name.
-- [106] Drops the CIMA report snapshots (their owners, files and cited evidence versions, approved ones included) and the
-- report download links, with the triggers that keep snapshots from changing. Their rows are lost, so export the
-- workspace and download every approved bundle first. Audit events are append-only and kept: the [106] actions and
-- subject stay allowed, so no row breaks the check; the idempotency resource kind stays allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "cima_report_download_links";
DROP TABLE IF EXISTS "cima_report_snapshot_evidence";
DROP TABLE IF EXISTS "cima_report_snapshot_files";
DROP TABLE IF EXISTS "cima_report_snapshot_owners";
DROP TABLE IF EXISTS "cima_report_snapshots";
DROP FUNCTION IF EXISTS "cima_report_snapshot_refuse_change"();

-- Forget the migration (hash = sha256 of 0052_cima_reports.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'cbc1a18139f4f2fedaac4fe11da65e5ce63f41132945cedca8da3428d17cf518';

COMMIT;
