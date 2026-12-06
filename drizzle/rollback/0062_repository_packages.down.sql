-- Hand-written inverse of drizzle/0062_repository_packages.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0061_code_link's rollback (0061_code_link.down.sql).
-- [150] Drops the repository's package versions (re-read from the repository on its next read), the advisories' fixed
-- versions (found again by the next check) and the deploy reports' branch (only the branch names reported since are lost).
BEGIN;

DROP TABLE IF EXISTS "app_repository_packages";
ALTER TABLE "dependency_advisories" DROP COLUMN IF EXISTS "fixed_version";
ALTER TABLE "deploy_reports" DROP COLUMN IF EXISTS "branch";

-- Forget the migration (hash = sha256 of 0062_repository_packages.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '97b6eba8a2001264d44c2499d36f12c148759194ced9c1a468c2ea25a1cfef4c';

COMMIT;
