-- Hand-written inverse of drizzle/0060_score_snapshot_seq.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0059_yarn_lockfile's rollback (0059_yarn_lockfile.down.sql).
-- [54] Drops only the seq column and its index/unique/sequence. Existing snapshot rows stay.
BEGIN;

ALTER TABLE "score_snapshots" DROP CONSTRAINT IF EXISTS "score_snapshots_seq_unique";
DROP INDEX IF EXISTS "score_snapshots_app_seq_idx";
ALTER TABLE "score_snapshots" ALTER COLUMN "seq" DROP IDENTITY IF EXISTS;
ALTER TABLE "score_snapshots" DROP COLUMN IF EXISTS "seq";
DROP SEQUENCE IF EXISTS "score_snapshots_seq_seq";

-- Forget the migration (hash = sha256 of 0060_score_snapshot_seq.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'cf6bdc88ebe2f9850e793adf6a081931bc427962aa10e3d9013ea9a4b23c9ec0';

COMMIT;
