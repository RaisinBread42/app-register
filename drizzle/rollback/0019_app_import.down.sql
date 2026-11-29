-- Hand-written inverse of drizzle/0019_app_import.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0018's rollback.
-- 0019 only widened two Idempotency-Key checks for CSV imports of applications ([39]). Stored keys expire within
-- a day, but rows may remain: the narrower checks come back NOT VALID (new rows only).
BEGIN;

ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_resource_kind_allowed";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'api_key', 'notice_match', 'notice', 'user')) NOT VALID;
ALTER TABLE "idempotency_keys" DROP CONSTRAINT IF EXISTS "idempotency_keys_counts_only_for_import";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_counts_only_for_import" CHECK (num_nonnulls("idempotency_keys"."count_added", "idempotency_keys"."count_updated", "idempotency_keys"."count_unchanged", "idempotency_keys"."count_removed") = case when "idempotency_keys"."resource_kind" = 'dependency_import' then 4 else 0 end) NOT VALID;

-- Forget the migration (hash = sha256 of 0019_app_import.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '3df70c24c7341a9cfcd704ef8537afd8f55db85302f2e633fb3a27c6303afcae';

COMMIT;
