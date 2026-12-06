-- Hand-written inverse of drizzle/0045_cima_providers.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0044_cima_incidents's rollback (0044_cima_incidents.down.sql).
-- [97] Drops the CIMA providers, their linked apps, their outsourcing arrangements and the arrangements' countries:
-- their rows are lost, so export the workspace first. Audit events are append-only and kept: the [97] actions and
-- subjects stay allowed, so no row breaks the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "cima_arrangement_locations";
DROP TABLE IF EXISTS "cima_arrangements";
DROP TABLE IF EXISTS "cima_provider_apps";
DROP TABLE IF EXISTS "cima_providers";

-- Forget the migration (hash = sha256 of 0045_cima_providers.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'cb2752a50b1487365ecb6b5bb7debc29166d24b4afd8a72631e0966f8a577850';

COMMIT;
