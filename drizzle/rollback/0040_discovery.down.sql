-- Hand-written inverse of drizzle/0040_discovery.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before the rollback of 0039.
-- Drops the [84] discovered repositories (what the bulk review showed): their rows are lost, so export them first, and
-- run "Find my applications" again afterwards. The organisation, project and last read of each token are dropped too (an
-- Admin types them again after migrating).
-- Open candidates the old code cannot decide (a found repository or Azure resource) are marked ignored first, by the
-- system: the rows stay, only their status changes. Decided ones keep their decision. Then the checks are narrowed for
-- new rows only, so every proposal, audit event and stored Idempotency-Key stays.
BEGIN;

UPDATE "proposals" SET "status" = 'ignored', "decided_by" = 'System', "decided_at" = now()
WHERE "status" = 'open' AND "kind" in ('repository_app', 'azure_resource_app');

DROP TABLE IF EXISTS "discovered_repositories";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "organization";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "project";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "discovery_read_count";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "is_discovery_capped";
ALTER TABLE "source_credentials" DROP COLUMN IF EXISTS "discovery_total_count";

ALTER TABLE "proposals" DROP CONSTRAINT IF EXISTS "proposals_kind_allowed";
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_kind_allowed" CHECK ("proposals"."kind" in ('third_party_service', 'saas_app', 'azure_link', 'azure_environment')) NOT VALID;
-- The audit events of apps added from a source stay (the trail is append-only).
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked')) NOT VALID;
-- Stored keys of "Add N applications" stay until they expire.
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_counts_only_for_import";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_counts_only_for_import" CHECK (num_nonnulls("idempotency_keys"."count_added", "idempotency_keys"."count_updated", "idempotency_keys"."count_unchanged", "idempotency_keys"."count_removed") = case when "idempotency_keys"."resource_kind" in ('dependency_import', 'app_import', 'access_import') then 4 else 0 end) NOT VALID;

-- Forget the migration (hash = sha256 of 0040_discovery.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'e2fe998ed5f061809df72b9d159379cf5dd51b888f91a0f0fdcc3099484a1e12';

COMMIT;
