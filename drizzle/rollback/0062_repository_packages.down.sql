-- Hand-written inverse of drizzle/0062_repository_packages.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0061_code_link's rollback (0061_code_link.down.sql).
-- [150] Drops the repository's package versions (re-read from the repository on its next read), the advisories' fixed and
-- highest fixed versions (found again by the next check) and the deploy reports' branch (only the branch names reported since are lost).
BEGIN;

DROP TABLE IF EXISTS "app_repository_packages";
ALTER TABLE "dependency_advisories" DROP COLUMN IF EXISTS "fixed_version";
ALTER TABLE "dependency_advisories" DROP COLUMN IF EXISTS "highest_fixed_version";
ALTER TABLE "indirect_package_advisories" DROP COLUMN IF EXISTS "highest_fixed_version";
ALTER TABLE "deploy_reports" DROP COLUMN IF EXISTS "branch";

-- Forget the migration (hash = sha256 of 0062_repository_packages.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '9bdca611638628b79518a61ee4940275dffcbf70ab5a7ad121b75fa4e8793419';

COMMIT;
