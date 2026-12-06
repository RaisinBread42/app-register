-- Hand-written inverse of drizzle/0043_cima_controls.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0042's rollback (0042_cima_assets.down.sql), then 0041's, whose tables these refer to.
-- [94] Drops the CIMA control packs, their controls, their change reports and each entity's control decisions: their
-- rows are lost, so export the workspace first. Audit events are append-only and kept: the [94] actions and subjects
-- stay allowed, so no row breaks the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "entity_controls";
DROP TABLE IF EXISTS "pack_changes";
DROP TABLE IF EXISTS "pack_controls";
DROP TABLE IF EXISTS "control_packs";

-- Forget the migration (hash = sha256 of 0043_cima_controls.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '5fda9a8b4ac7c70e907d9467de6b2aeb3d4338cc38a0a4a4eecbf43f1470861f';

COMMIT;
