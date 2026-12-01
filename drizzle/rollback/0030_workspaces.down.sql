-- Hand-written inverse of drizzle/0030_workspaces.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0029's rollback.
-- Drops workspace invitations ([81]) and when each membership was last used; workspaces and memberships made since stay.
-- The audit trail is append-only, so the events that recorded workspaces and invitations stay; the narrower checks come
-- back NOT VALID (new rows only). Idempotency keys that answered with a workspace or an invitation expire on their own.
BEGIN;

DROP TABLE IF EXISTS "workspace_invitations";
ALTER TABLE "memberships" DROP COLUMN IF EXISTS "last_used_at";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved')) NOT VALID;
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_subject_kind_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over')) NOT VALID;

-- Forget the migration (hash = sha256 of 0030_workspaces.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '8e5c940926efd0b9502de2daa6f2145aef60c74200a96e11d99c7e653d3df117';

COMMIT;
