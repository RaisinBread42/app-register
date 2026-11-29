-- Hand-written inverse of drizzle/0024_azure_devops_sync.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0023's rollback.
-- Drops Azure DevOps from the code hosts ([43]): the project column, and the wider provider checks. Unlink Azure DevOps
-- repositories and delete their tokens first: while any remain, this stops before changing anything, so no Azure DevOps
-- link silently loses its project.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "app_repositories" WHERE "provider" = 'azure_devops')
     OR EXISTS (SELECT 1 FROM "source_credentials" WHERE "provider" = 'azure_devops') THEN
    RAISE EXCEPTION 'Azure DevOps repositories or tokens remain: unlink and delete them before rolling back 0024';
  END IF;
END $$;

ALTER TABLE "app_repositories" DROP COLUMN IF EXISTS "project";
ALTER TABLE "app_repositories" DROP CONSTRAINT IF EXISTS "app_repositories_provider_allowed";
ALTER TABLE "app_repositories" ADD CONSTRAINT "app_repositories_provider_allowed" CHECK ("app_repositories"."provider" in ('github')) NOT VALID;
ALTER TABLE "source_credentials" DROP CONSTRAINT IF EXISTS "source_credentials_provider_allowed";
ALTER TABLE "source_credentials" ADD CONSTRAINT "source_credentials_provider_allowed" CHECK ("source_credentials"."provider" in ('github')) NOT VALID;

-- Forget the migration (hash = sha256 of 0024_azure_devops_sync.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '29fd915f65709b785afc0d6e4a1456bd27edcfc0f2d9772a24bba23ce710193d';

COMMIT;
