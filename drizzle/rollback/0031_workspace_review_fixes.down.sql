-- Hand-written inverse of drizzle/0031_workspace_review_fixes.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0030's rollback.
-- Drops when an email was verified ([81]/[82]) and who created each workspace with which Idempotency-Key; users and
-- workspaces stay. Invitations then wait until the column comes back.
BEGIN;

DROP INDEX IF EXISTS "workspaces_creator_key_unique";
ALTER TABLE "workspaces" DROP CONSTRAINT IF EXISTS "workspaces_created_by_user_id_users_id_fk";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "creation_key";
ALTER TABLE "workspaces" DROP COLUMN IF EXISTS "created_by_user_id";
ALTER TABLE "users" DROP COLUMN IF EXISTS "email_verified_at";

-- Forget the migration (hash = sha256 of 0031_workspace_review_fixes.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'b3ecb7f2de86c317e7886fd94e1eaa9e9795e996f48e7a69c89a112d7f6a7a9d';

COMMIT;
