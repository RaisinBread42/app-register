-- Hand-written inverse of drizzle/0030_cognito_sign_in.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0029's rollback.
-- [82] Forgets who signed in with Cognito (users.auth_subject). Every user and session stays.
-- Set AUTH_PROVIDER=local first: users created by Cognito sign-in keep a password hash no password matches,
-- so they cannot sign in until an Admin removes them and adds them again with a starting password.
-- Audit events are append-only and kept: the two [82] actions stay allowed, so no row breaks the check.
BEGIN;

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_auth_subject_unique";
ALTER TABLE "users" DROP COLUMN IF EXISTS "auth_subject";

-- Forget the migration (hash = sha256 of 0030_cognito_sign_in.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '4e9e1a2f0fec9a72544560fd68536334d4fec767c8e3a4cc3fc8a9b6aae5517d';

COMMIT;
