-- Hand-written inverse of drizzle/0063_off_registry_source.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0062_repository_packages's rollback (0062_repository_packages.down.sql).
-- [157] Drops where each direct and indirect package was downloaded from when not the npm registry (read again from the
-- lockfile on the next repository read or deploy report).
BEGIN;

ALTER TABLE "app_dependencies" DROP COLUMN IF EXISTS "source_host";
ALTER TABLE "app_indirect_packages" DROP COLUMN IF EXISTS "source_host";

-- Forget the migration (hash = sha256 of 0063_off_registry_source.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'bb27b0a2a419c24cf6b2578e870afeea28a5bd46947d5fc71d00901448c28c46';

COMMIT;
