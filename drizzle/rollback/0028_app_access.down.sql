-- Hand-written inverse of drizzle/0028_app_access.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0027's rollback.
-- Drops the record of who has access to which application ([79]), and with it the history of access marked removed.
-- The audit trail is append-only, so the events that recorded access stay; the narrower checks come back NOT VALID
-- (new rows only). Idempotency keys that answered with access, an access import or a hand-over expire on their own.
BEGIN;

DROP TABLE IF EXISTS "app_access";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'notice.opened', 'notice.resolved')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_counts_only_for_import";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_counts_only_for_import" CHECK (num_nonnulls("idempotency_keys"."count_added", "idempotency_keys"."count_updated", "idempotency_keys"."count_unchanged", "idempotency_keys"."count_removed") = case when "idempotency_keys"."resource_kind" in ('dependency_import', 'app_import') then 4 else 0 end) NOT VALID;

-- Forget the migration (hash = sha256 of 0028_app_access.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '12335084417c5634d7d3be03cbd4e545c01b09ed0933a3de4ecbe8ef480e8b00';

COMMIT;
