-- Hand-written inverse of drizzle/0040_discovery.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before the rollback of 0039.
-- Drops the [84] discovered repositories (what the bulk review showed): their rows are lost, so export them first, and
-- run "Find my applications" again afterwards. The organisation, project and last read count of each token are dropped too (an Admin types
-- them again after migrating). Proposals of a repository or an Azure resource stay as rows; the kind check is narrowed for new rows only.
BEGIN;

DROP TABLE IF EXISTS "discovered_repositories";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "organization";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "project";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "discovery_read_count";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "is_discovery_capped";

ALTER TABLE "proposals" DROP CONSTRAINT IF EXISTS "proposals_kind_allowed";
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_kind_allowed" CHECK ("proposals"."kind" in ('third_party_service', 'saas_app', 'azure_link', 'azure_environment')) NOT VALID;
-- The audit events of apps added from a source stay (the trail is append-only); the check is narrowed for new rows only.
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked')) NOT VALID;

-- Forget the migration (hash = sha256 of 0040_discovery.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'db996cd2c7658f76c6ace2f880b624d155fe727094caab12d81a72f69105762f';

COMMIT;
