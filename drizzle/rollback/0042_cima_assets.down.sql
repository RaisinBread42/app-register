-- Hand-written inverse of drizzle/0042_cima_assets.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0041's rollback (0041_cima_entities.down.sql).
-- [96] Drops the CIMA asset links and their evidence links: their rows are lost, so export the workspace first. The
-- applications themselves are untouched. The three new application kinds stay allowed, so no application row breaks
-- the check; the entity_asset idempotency resource kind stays allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "entity_asset_evidence";
DROP TABLE IF EXISTS "entity_assets";

-- Forget the migration (hash = sha256 of 0042_cima_assets.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '984094e183e66c895ca5137ea40e24675af3cd76e8fc7ed5c8b82df183268898';

COMMIT;
