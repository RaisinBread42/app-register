-- Hand-written inverse of drizzle/0029_app_icons.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0028's rollback.
-- Drops the fetched application icons ([80]) and the website they were fetched from; the initials show again.
BEGIN;

DROP TABLE IF EXISTS "app_icons";
ALTER TABLE "apps" DROP COLUMN IF EXISTS "website_url";

-- Forget the migration (hash = sha256 of 0029_app_icons.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'ac2e519d6283f5751f5350ce9020d7655a4363ef175e83b5173fa3ded78e59c2';

COMMIT;
