-- Hand-written inverse of drizzle/0025_app_relationships.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0024's rollback.
-- Drops the verified relationships between apps, APIs, data stores and services ([44]). The audit trail is append-only,
-- so the events that recorded them stay; the narrower checks come back NOT VALID (new rows only). Idempotency keys
-- that answered with a relationship expire on their own.
BEGIN;

DROP TABLE IF EXISTS "app_relationships";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'notice.opened', 'notice.resolved')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user')) NOT VALID;

-- Forget the migration (hash = sha256 of 0025_app_relationships.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '9fd5791323133509b12f87cd07f91ec8abbb719f2481f8b6c873b99b1b07cf01';

COMMIT;
