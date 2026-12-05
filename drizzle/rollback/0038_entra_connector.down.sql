-- Hand-written inverse of drizzle/0038_entra_connector.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before the rollback of 0037.
-- Drops the [87] Microsoft Entra ID tables (the connection and the apps it listed): their rows are lost, so export them
-- first, and connect Entra ID again afterwards.
-- Proposals of a new SaaS app (no application) and Entra facts stay as rows; the checks are narrowed for new rows only
-- (NOT VALID). app_id stays nullable: making it NOT NULL again would fail on those proposals.
BEGIN;

DROP TABLE IF EXISTS "entra_apps";
DROP TABLE IF EXISTS "entra_connections";
DROP INDEX IF EXISTS "proposals_workspace_subject_unique";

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

-- Forget the migration (hash = sha256 of 0038_entra_connector.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'bcb1896687a8bc9b8e1da2d235e1f5f79989473c8323ebc46d114488252d7ffa';

COMMIT;
