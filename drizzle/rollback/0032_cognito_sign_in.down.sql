-- Hand-written inverse of drizzle/0032_cognito_sign_in.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0031's rollback.
-- [82] Forgets who signed in with Cognito (users.auth_subject and auth_issuer). Every user and session stays;
-- users.email_verified_at belongs to 0031 and stays.
-- Set AUTH_PROVIDER=local first: people who signed up through Cognito have no password, so they cannot sign in
-- with local sign-in.
-- Audit events are append-only and kept: the [82] actions stay allowed, so no row breaks the check.
BEGIN;

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_auth_subject_unique";
ALTER TABLE "users" DROP COLUMN IF EXISTS "auth_subject";
ALTER TABLE "users" DROP COLUMN IF EXISTS "auth_issuer";

-- Forget the migration (hash = sha256 of 0032_cognito_sign_in.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '7876d5b7c9eb724d9ea621d671f5b5039398f39eb059c4f0714a892c03f64739';

COMMIT;
