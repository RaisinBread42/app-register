-- Hand-written inverse of drizzle/0059_yarn_lockfile.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0058_package_files' rollback (0058_package_files.down.sql).
-- [133] Narrows the package file names back to those before yarn.lock, for new rows only (NOT VALID): an app last read
-- from a yarn.lock keeps its row, and no row is changed or deleted.
BEGIN;

ALTER TABLE "app_package_files" DROP CONSTRAINT IF EXISTS "app_package_files_file_name_allowed";
ALTER TABLE "app_package_files" ADD CONSTRAINT "app_package_files_file_name_allowed" CHECK ("app_package_files"."file_name" in ('package-lock.json', 'pnpm-lock.yaml', 'package.json')) NOT VALID;

-- Forget the migration (hash = sha256 of 0059_yarn_lockfile.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '116dd3fa5a2e4add3d0c586168d9cc299f4af97bb4984dbf35f321710d177c10';

COMMIT;
