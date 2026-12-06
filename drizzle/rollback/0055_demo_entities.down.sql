-- Hand-written inverse of drizzle/0055_demo_entities.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0054_cima_proposals's rollback (0054_cima_proposals.down.sql).
-- [107] Drops the demo marker of legal entities. Every entity is then counted as real again, so code without [107]
-- never removes one with the demo data. No entity or record is removed.
BEGIN;

ALTER TABLE "legal_entities" DROP COLUMN IF EXISTS "is_demo";

-- Forget the migration (hash = sha256 of 0055_demo_entities.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '5b616f34fc126f023617be0e5d8fad77d5dfa28d9654ae5e36f22cadeab114f2';

COMMIT;
