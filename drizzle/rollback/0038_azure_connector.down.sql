-- Hand-written inverse of drizzle/0038_azure_connector.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0037's rollback (0037_sync_engine.down.sql).
-- Drops the [86] Azure connection (its encrypted secret is lost: connect again after) and the Azure resources read,
-- with their links to apps: export them first. Facts and proposals Azure recorded stay; the checks below are narrowed
-- NOT VALID, so those rows remain and only new rows are checked.
BEGIN;

DROP TABLE IF EXISTS "azure_resources";
DROP TABLE IF EXISTS "azure_connections";

ALTER TABLE "change_log_entries" DROP CONSTRAINT IF EXISTS "change_log_entries_source_allowed";
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_source_allowed" CHECK ("change_log_entries"."source" in ('deploy_report', 'github', 'azure_devops')) NOT VALID;
ALTER TABLE "change_log_entries" DROP CONSTRAINT IF EXISTS "change_log_entries_kind_allowed";
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_kind_allowed" CHECK ("change_log_entries"."kind" in ('package_added', 'package_removed', 'package_changed', 'notice_resolved')) NOT VALID;
ALTER TABLE "proposals" DROP CONSTRAINT IF EXISTS "proposals_source_allowed";
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_source_allowed" CHECK ("proposals"."source" in ('deploy_report', 'github', 'azure_devops')) NOT VALID;
ALTER TABLE "proposals" DROP CONSTRAINT IF EXISTS "proposals_kind_allowed";
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_kind_allowed" CHECK ("proposals"."kind" in ('third_party_service')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'share_link')) NOT VALID;
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked')) NOT VALID;

-- Forget the migration (hash = sha256 of 0038_azure_connector.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'd8dc8d5221c7d87b842acade932450f6891a61f99afa3064aa871ecd5558aef8';

COMMIT;
