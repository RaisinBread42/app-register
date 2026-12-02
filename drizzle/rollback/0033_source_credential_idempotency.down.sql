-- Hand-written inverse of drizzle/0033_source_credential_idempotency.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0032's rollback.
-- Narrows the idempotency resource-kind check again (NOT VALID: new rows only). Keys that answered with a
-- source_credential expire on their own.
BEGIN;

ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation')) NOT VALID;

-- Forget the migration (hash = sha256 of 0033_source_credential_idempotency.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '880f94c04f36cb8a45eab0c118936898c75bbbd21021dbbf8ae0836298f53e5d';

COMMIT;
