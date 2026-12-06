-- Hand-written inverse of drizzle/0042_cima_incidents.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0041's rollback (0041_cima_entities.down.sql).
-- [100] Drops the CIMA incidents, their affected items, chronology, corrections and notifications: their rows are lost,
-- so export the workspace first. Audit events are append-only and kept: the [100] actions and subjects stay allowed, so
-- no row breaks the check; the idempotency resource kind stays allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "cima_incident_notifications";
DROP TABLE IF EXISTS "cima_incident_corrections";
DROP TABLE IF EXISTS "cima_incident_chronology";
DROP TABLE IF EXISTS "cima_incident_affected";
DROP TABLE IF EXISTS "cima_incidents";

-- Forget the migration (hash = sha256 of 0042_cima_incidents.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'a7a391d29ff7342aa86b80707cd3683297a8bcc599b14016dcca64926a64d3de';

COMMIT;
