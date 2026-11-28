-- Hand-written inverse of drizzle/0015_alert_deliveries.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0014's rollback.
-- Drops the alert delivery records and extra recipients this migration added, and the workspace's alert settings.
-- notice_alerts (the scheduled checkpoints) are untouched. The audit history is append-only, so
-- 'workspace.notifications_changed' events stay; the narrower check comes back NOT VALID (new rows only).
BEGIN;

DROP TABLE IF EXISTS "alert_deliveries";
DROP TABLE IF EXISTS "alert_recipients";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_to_owner";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_to_backup";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_sending_enabled";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "alerts_dry_run_at";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed')) NOT VALID;

-- Forget the migration (hash = sha256 of 0015_alert_deliveries.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '30dc3626433166e9c23e94790324ab534e0544fa9fb9b8fedde5d8ed1fe683de';

COMMIT;
