-- Hand-written inverse of drizzle/0030_cognito_sign_in.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0029's rollback.
-- [82] Forgets who signed in with Cognito (users.auth_subject, auth_issuer) and when each email was last verified
-- (users.email_verified_at). Every user and session stays.
-- Set AUTH_PROVIDER=local first: people who signed up through Cognito have no password, so they cannot sign in
-- with local sign-in.
-- Audit events are append-only and kept: the [82] actions stay allowed, so no row breaks the check.
BEGIN;

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_auth_subject_unique";
ALTER TABLE "users" DROP COLUMN IF EXISTS "auth_subject";
ALTER TABLE "users" DROP COLUMN IF EXISTS "auth_issuer";
ALTER TABLE "users" DROP COLUMN IF EXISTS "email_verified_at";

-- Forget the migration (hash = sha256 of 0030_cognito_sign_in.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '5470e517b44c6f143947c64fce346bdb2367f4dc1f3ca4498f4ee5f153ac35e6';

COMMIT;
