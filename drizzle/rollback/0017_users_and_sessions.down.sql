-- Hand-written inverse of drizzle/0017_users_and_sessions.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0016's rollback.
-- Drops sign-in ([37]): users, their memberships and sessions, and which user acted on each audit event,
-- contract version and decision (the name stays in "actor", "created_by" and "decided_by"). Afterwards
-- the UI needs the shared UI_PASSWORD again: deploy the version before [37] with it. The audit history is append-only, so user.* events stay; the narrower checks
-- come back NOT VALID (new rows only).
BEGIN;

ALTER TABLE "audit_events" DROP COLUMN IF EXISTS "actor_user_id";
ALTER TABLE "app_contracts" DROP COLUMN IF EXISTS "created_by_user_id";
ALTER TABLE "contract_decisions" DROP COLUMN IF EXISTS "decided_by_user_id";
DROP TABLE IF EXISTS "user_sessions";
DROP TABLE IF EXISTS "memberships";
DROP TABLE IF EXISTS "users";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked')) NOT VALID;
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_subject_kind_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'api_key', 'notice_match', 'notice')) NOT VALID;

-- Forget the migration (hash = sha256 of 0017_users_and_sessions.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'e3a4bd7e52a42865c44ec8620b1d07c4816b5e369a2af7ff5eebbf2ce53ce34d';

COMMIT;
