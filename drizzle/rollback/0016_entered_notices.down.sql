-- Hand-written inverse of drizzle/0016_entered_notices.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0015's rollback.
-- 0016 only widened three checks for entered licensing and pricing notices ([36]); the notices and
-- their matches live in tables that already existed, so nothing is dropped. The audit history is
-- append-only and stored keys and score snapshots are history too, so their rows stay: the narrower
-- checks come back NOT VALID (new rows only).
BEGIN;

ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'api_key', 'notice_match')) NOT VALID;
ALTER TABLE "score_snapshots" DROP CONSTRAINT IF EXISTS "score_snapshots_cause_allowed";
ALTER TABLE "score_snapshots" ADD CONSTRAINT "score_snapshots_cause_allowed" CHECK ("score_snapshots"."cause" in ('dependency_check', 'hosting_check', 'daily_check', 'app_edit', 'dependency_edit', 'hosting_edit', 'contract_edit', 'scoring_change', 'time_passed')) NOT VALID;

-- Forget the migration (hash = sha256 of 0016_entered_notices.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '65be560dd57900854531990b5c2bc68cb9984ee0c83021f4aca121c761f469ca';

COMMIT;
