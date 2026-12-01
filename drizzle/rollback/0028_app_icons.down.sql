-- Hand-written inverse of drizzle/0028_app_icons.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0027's rollback.
-- Drops the fetched application icons ([80]) and the website they were fetched from; the initials show again.
BEGIN;

DROP TABLE IF EXISTS "app_icons";
ALTER TABLE "apps" DROP COLUMN IF EXISTS "website_url";

-- Forget the migration (hash = sha256 of 0028_app_icons.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'ba7f01eb449b007f043e6fdc50c2c936dc118219e2d57271e3b43dbb89a3e3be';

COMMIT;
