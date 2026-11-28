-- Hand-written inverse of drizzle/0012_workspace_scoring_version.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0011's rollback.
-- Drops only the workspace's choice of health scoring; every workspace then scores with v1, the default.
-- Workspaces, applications and their findings are untouched.
BEGIN;

ALTER TABLE "workspaces" DROP CONSTRAINT IF EXISTS "workspaces_scoring_version_allowed";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "scoring_version";

-- Forget the migration (hash = sha256 of 0012_workspace_scoring_version.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '721404a910ff8b9a44a5c880224b7caae1736848fff81c51deed8fa67c01f758';

COMMIT;
