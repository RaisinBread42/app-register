-- Hand-written inverse of drizzle/0021_weekly_digest.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0020's rollback.
-- Drops only the weekly digest ([40]): who gets it, the record of digests sent, and the workspace's digest settings.
-- Applications, people, notices and deadline reminders are untouched.
BEGIN;

DROP TABLE IF EXISTS "digest_deliveries";
DROP TABLE IF EXISTS "digest_recipients";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "digest_sending_enabled";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "digest_when_empty";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "digest_time_zone";

-- Forget the migration (hash = sha256 of 0021_weekly_digest.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '34f6a2e3a55771e83a33f6bc1f95ce13c65a7aeeaecad92fefd360f1bfe63f81';

COMMIT;
