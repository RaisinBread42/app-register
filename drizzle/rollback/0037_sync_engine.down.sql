-- Hand-written inverse of drizzle/0037_sync_engine.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before the rollback of the migration before it (0036, or 0034 until 0035 and 0036 exist).
-- Drops the [85] sync engine tables (deploy reports, change log, proposals): their rows are lost, so export them first.
-- Drops the deploy key's application and each package's deploy component.
-- Narrows the scope and idempotency checks again (NOT VALID: new rows only). Deploy keys keep their scope row and
-- stop working once the code no longer knows the scope; revoke them in Settings first.
BEGIN;

DROP TABLE IF EXISTS "change_log_entries";
DROP TABLE IF EXISTS "proposals";
DROP TABLE IF EXISTS "deploy_reports";
ALTER TABLE "api_keys" DROP CONSTRAINT IF EXISTS "api_keys_app_fk";
ALTER TABLE "api_keys" DROP COLUMN IF EXISTS "app_id";
ALTER TABLE "app_dependencies" DROP COLUMN IF EXISTS "deploy_component";

ALTER TABLE "api_key_scopes" DROP CONSTRAINT IF EXISTS "api_key_scopes_scope_allowed";
ALTER TABLE "api_key_scopes" ADD CONSTRAINT "api_key_scopes_scope_allowed" CHECK ("api_key_scopes"."scope" in ('apps:read', 'apps:write', 'dependencies:read', 'dependencies:write', 'hosting:read', 'hosting:write')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'share_link')) NOT VALID;

-- Forget the migration (hash = sha256 of 0037_sync_engine.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'cfe88e2318be8e50658014f319690a6a07ca606a12097f29ec53d07da8ef578d';

COMMIT;
