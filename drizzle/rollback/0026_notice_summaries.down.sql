-- Hand-written inverse of drizzle/0026_notice_summaries.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0025's rollback.
-- Drops the generated notice summaries setting ([46]); summaries were never stored, so no notice changes. The audit
-- trail is append-only, so the events that turned them on or off stay; the narrower check comes back NOT VALID.
BEGIN;

ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "notice_summaries_enabled";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'notice.opened', 'notice.resolved')) NOT VALID;

-- Forget the migration (hash = sha256 of 0026_notice_summaries.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '423cb55cb66be3b6b7b1d16356e49a16ce100c653445965d386d9b84677e6730';

COMMIT;
