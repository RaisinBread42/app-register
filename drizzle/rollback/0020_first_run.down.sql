-- Hand-written inverse of drizzle/0020_first_run.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0019's rollback.
-- Drops only when demo data was loaded and when the first-run checklist was dismissed ([38]). A workspace
-- that holds demo data then looks like any other: remove the demo data in the app before rolling back.
BEGIN;

ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "demo_loaded_at";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "checklist_dismissed_at";

-- Forget the migration (hash = sha256 of 0020_first_run.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'f984337cb94c56faf6dd399e986e233d13d182731b5dfd2790a9e8addb3d48ed';

COMMIT;
