-- Hand-written inverse of drizzle/0056_indirect_packages.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0055_demo_entities's rollback (0055_demo_entities.down.sql).
-- [130] Drops the indirect runtime packages, the direct packages that bring each in, their advisories and when a
-- lockfile last gave them: their rows are lost, so export the workspace first; the next import, repository read or
-- deploy report reads them again. Change facts of the two new kinds stay as rows; the check is narrowed for new rows
-- only (NOT VALID).
BEGIN;

DROP TABLE IF EXISTS "indirect_advisory_aliases";
DROP TABLE IF EXISTS "indirect_package_advisories";
DROP TABLE IF EXISTS "app_indirect_package_vias";
DROP TABLE IF EXISTS "app_indirect_packages";
DROP TABLE IF EXISTS "app_indirect_reads";

ALTER TABLE "change_log_entries" DROP CONSTRAINT IF EXISTS "change_log_entries_kind_allowed";
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_kind_allowed" CHECK ("change_log_entries"."kind" in ('package_added', 'package_removed', 'package_changed', 'notice_resolved', 'sign_in_people_changed', 'runtime_changed')) NOT VALID;

-- Forget the migration (hash = sha256 of 0056_indirect_packages.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '16e1e2279da84421e3487bfe3ef10546731083375ce90abb32f70036faa4e5b1';

COMMIT;
