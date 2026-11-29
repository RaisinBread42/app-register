-- Hand-written inverse of drizzle/0027_agent_connections.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0026's rollback.
-- Drops AI agent connections ([59]). Agent sessions still running are revoked first: without the agent_name column
-- they would act with all of their user's rights. The audit trail is append-only, so the events that recorded
-- connections stay; the narrower check comes back NOT VALID (new rows only).
BEGIN;

UPDATE "user_sessions" SET "revoked_at" = now() WHERE "agent_name" IS NOT NULL AND "revoked_at" IS NULL;
DROP TABLE IF EXISTS "agent_connections";
ALTER TABLE "user_sessions" DROP COLUMN IF EXISTS "agent_name";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'notice.opened', 'notice.resolved')) NOT VALID;

-- Forget the migration (hash = sha256 of 0027_agent_connections.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '932acf7a57018d7e738484e0632228575724b2f1bf8059ac46e051a65c01099b';

COMMIT;
