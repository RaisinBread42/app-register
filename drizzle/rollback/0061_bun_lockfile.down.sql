-- Hand-written inverse of drizzle/0061_bun_lockfile.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0060_score_snapshot_seq's rollback (0060_score_snapshot_seq.down.sql).
-- [134] Narrows the package file names (without npm-shrinkwrap.json and bun.lock) and the kinds of what a read left
-- aside (without binary_lockfile), for new rows only (NOT VALID): no row is changed or deleted.
BEGIN;

ALTER TABLE "app_package_files" DROP CONSTRAINT IF EXISTS "app_package_files_file_name_allowed";
ALTER TABLE "app_package_files" ADD CONSTRAINT "app_package_files_file_name_allowed" CHECK ("app_package_files"."file_name" in ('package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'package.json')) NOT VALID;
ALTER TABLE "app_package_file_skips" DROP CONSTRAINT IF EXISTS "app_package_file_skips_kind_allowed";
ALTER TABLE "app_package_file_skips" ADD CONSTRAINT "app_package_file_skips_kind_allowed" CHECK ("app_package_file_skips"."kind" in ('other_lockfile', 'unread_importer')) NOT VALID;

-- Forget the migration (hash = sha256 of 0061_bun_lockfile.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'f8a895d966dd8e086e9ecc32dccf9a010d10183cec62b2b49be8ab980f787d90';

COMMIT;
