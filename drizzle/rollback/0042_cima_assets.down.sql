-- Hand-written inverse of drizzle/0042_cima_assets.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0041's rollback (0041_cima_entities.down.sql).
-- [96] Drops the CIMA asset links and their evidence links: their rows are lost, so export the workspace first. The
-- applications themselves are untouched. The three new application kinds stay allowed, so no application row breaks
-- the check; the entity_asset idempotency resource kind stays allowed for the same reason. Audit events are append-only
-- and kept: the [96] cima.asset_* actions stay allowed, so no event row breaks the check.
BEGIN;

DROP TABLE IF EXISTS "entity_asset_evidence";
DROP TABLE IF EXISTS "entity_assets";

-- Forget the migration (hash = sha256 of 0042_cima_assets.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'df871f852f0bb7290133011abaad4611234e415a97980991b793d6290a41c7cc';

COMMIT;
