-- Hand-written inverse of drizzle/0012_workspace_scoring_version.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0011's rollback.
-- Drops only the workspace's choice of health scoring; every workspace then scores with v1, the default.
-- Workspaces, applications and their findings are untouched. The audit history is append-only, so
-- 'workspace.scoring_changed' events stay; the narrower checks come back NOT VALID (new rows only).
BEGIN;

ALTER TABLE "workspaces" DROP CONSTRAINT IF EXISTS "workspaces_scoring_version_allowed";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "scoring_version";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived')) NOT VALID;
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_subject_kind_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app')) NOT VALID;

-- Forget the migration (hash = sha256 of 0012_workspace_scoring_version.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'd6dea8adabf65b32e1fecbc502efda596c291a7df0b64b529817e2848b9b6adb';

COMMIT;
