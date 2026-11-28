-- Hand-written inverse of drizzle/0015_alert_deliveries.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0014's rollback.
-- Drops the alert delivery records and extra recipients this migration added, and the workspace's alert settings.
-- notice_alerts (the scheduled checkpoints) are untouched.
BEGIN;

DROP TABLE IF EXISTS "alert_deliveries";
DROP TABLE IF EXISTS "alert_recipients";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_to_owner";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_to_backup";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_sending_enabled";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_dry_run_at";

-- Forget the migration (hash = sha256 of 0015_alert_deliveries.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '72aa076834bff4b1a94ab0dd0fd5b129406e1c251c2678669156341cd8e06591';

COMMIT;
