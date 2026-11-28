-- Hand-written inverse of drizzle/0018_history_events.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0017's rollback.
-- 0018 widened the audit actions for owner changes and notices opened or resolved ([50]), and backfilled
-- opened and resolved events for the notices that existed. The audit history is append-only, so those
-- events stay: the narrower check comes back NOT VALID (new rows only).
BEGIN;

ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run')) NOT VALID;

-- Forget the migration (hash = sha256 of 0018_history_events.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '3d6dbeea8cb55730c932bcad07865865b89c884918394f8e5c0be8cb299c75cc';

COMMIT;
