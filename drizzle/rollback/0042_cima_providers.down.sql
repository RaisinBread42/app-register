-- Hand-written inverse of drizzle/0042_cima_providers.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0041_cima_entities's rollback (0041_cima_entities.down.sql).
-- [97] Drops the CIMA providers, their linked apps, their outsourcing arrangements and the arrangements' countries:
-- their rows are lost, so export the workspace first. Audit events are append-only and kept: the [97] actions and
-- subjects stay allowed, so no row breaks the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "cima_arrangement_locations";
DROP TABLE IF EXISTS "cima_arrangements";
DROP TABLE IF EXISTS "cima_provider_apps";
DROP TABLE IF EXISTS "cima_providers";

-- Forget the migration (hash = sha256 of 0042_cima_providers.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '2bf50d0edfc8a1dae9c04d50c1a29f4f1e0c6aab5fba6b04e808f06f180c25d8';

COMMIT;
