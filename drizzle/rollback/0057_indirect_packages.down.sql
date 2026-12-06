-- Hand-written inverse of drizzle/0057_indirect_packages.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0056_not_affected's rollback (0056_not_affected.down.sql).
-- [130] Drops the indirect runtime packages, the direct packages that bring each in, their advisories, the Not affected
-- records on those advisories and when a lockfile last gave them: their rows are lost, so export the workspace first;
-- the next import, repository read or deploy report reads the packages again, and a person marks Not affected again.
-- Change facts of the two new kinds and of the new source stay as rows; the checks are narrowed for new rows only
-- (NOT VALID).
BEGIN;

DROP TABLE IF EXISTS "indirect_not_affected";
DROP TABLE IF EXISTS "indirect_advisory_aliases";
DROP TABLE IF EXISTS "indirect_package_advisories";
DROP TABLE IF EXISTS "app_indirect_package_vias";
DROP TABLE IF EXISTS "app_indirect_packages";
DROP TABLE IF EXISTS "app_indirect_reads";

ALTER TABLE "change_log_entries" DROP CONSTRAINT IF EXISTS "change_log_entries_kind_allowed";
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_kind_allowed" CHECK ("change_log_entries"."kind" in ('package_added', 'package_removed', 'package_changed', 'notice_resolved', 'sign_in_people_changed', 'runtime_changed')) NOT VALID;
ALTER TABLE "change_log_entries" DROP CONSTRAINT IF EXISTS "change_log_entries_source_allowed";
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_source_allowed" CHECK ("change_log_entries"."source" in ('deploy_report', 'github', 'azure_devops', 'azure', 'entra_id')) NOT VALID;
ALTER TABLE "proposals" DROP CONSTRAINT IF EXISTS "proposals_source_allowed";
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_source_allowed" CHECK ("proposals"."source" in ('deploy_report', 'github', 'azure_devops', 'azure', 'entra_id')) NOT VALID;

-- Forget the migration (hash = sha256 of 0057_indirect_packages.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '992ed7e8914f79140b5f52c45c43fdcb36462884e92bd04f12c86192409fab66';

COMMIT;
