-- Hand-written inverse of drizzle/0022_person_data_removed.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0021's rollback.
-- 0022 only widened two audit checks so the trail can record that a person's personal data was removed, and that the
-- workspace was exported ([41]).
-- The trail is append-only, so those events stay: the narrower checks come back NOT VALID (new rows only).
BEGIN;

ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'notice.opened', 'notice.resolved')) NOT VALID;
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_subject_kind_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user')) NOT VALID;

-- Forget the migration (hash = sha256 of 0022_person_data_removed.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '55dfb89c7e00ca035651f6a0e894c82f4291fdd35424f33e1259573a89e9ad3d';

COMMIT;
