-- Hand-written inverse of drizzle/0042_cima_controls.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0041's rollback (0041_cima_entities.down.sql), whose tables these refer to.
-- [94] Drops the CIMA control packs, their controls, their change reports and each entity's control decisions: their
-- rows are lost, so export the workspace first. Audit events are append-only and kept: the [94] actions and subjects
-- stay allowed, so no row breaks the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "entity_controls";
DROP TABLE IF EXISTS "pack_changes";
DROP TABLE IF EXISTS "pack_controls";
DROP TABLE IF EXISTS "control_packs";

-- Forget the migration (hash = sha256 of 0042_cima_controls.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '72329761251d35633687a2b5a270621cdc6d97a8b945964f4c2398f04287b0fb';

COMMIT;
