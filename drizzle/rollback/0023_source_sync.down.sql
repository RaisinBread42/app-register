-- Hand-written inverse of drizzle/0023_source_sync.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0022's rollback.
-- Drops the GitHub sync ([42]): the encrypted source tokens and the linked repositories. The dependencies a sync
-- imported stay (they are ordinary rows of app_dependencies). The audit trail is append-only, so token events stay;
-- the narrower check comes back NOT VALID (new rows only).
BEGIN;

DROP TABLE IF EXISTS "app_repositories";
DROP TABLE IF EXISTS "source_credentials";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'person.data_removed', 'workspace.exported', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'notice.opened', 'notice.resolved')) NOT VALID;

-- Forget the migration (hash = sha256 of 0023_source_sync.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '3d7b7137598d6baf1184f3a3d50f80cee977f085e79c111d426f6da5747cc6b7';

COMMIT;
