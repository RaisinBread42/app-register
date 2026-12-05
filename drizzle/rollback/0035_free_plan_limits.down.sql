-- Hand-written inverse of drizzle/0035_free_plan_limits.sql. Destructive (it drops a column): never run it against UAT,
-- which holds real working data (CLAUDE.md). For a local or throwaway database only, by hand (psql -f).
-- Roll back newest first: run this before 0034's rollback.
-- Drops the workspace plan ([83]): every workspace is unlimited again, and the plans set since are lost (note them first:
-- select id, plan from workspaces where plan is not null). The audit trail is append-only, so the plan-change events
-- stay; the narrower action check comes back NOT VALID (new rows only).
BEGIN;

ALTER TABLE "workspaces" DROP CONSTRAINT IF EXISTS "workspaces_plan_allowed";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "plan";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'share_link.created', 'share_link.revoked')) NOT VALID;

-- Forget the migration (hash = sha256 of 0035_free_plan_limits.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'abe6b3e994abb36989e1f02ef2125ddfdaabcf9c5041b62e74a66b73372f9f77';

COMMIT;
