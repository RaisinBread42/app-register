-- Hand-written inverse of drizzle/0040_cima_entities.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0039's rollback (0039_entra_connector.down.sql).
-- [93] Drops the CIMA legal entities, their reporting contacts and the entity roles: their rows are lost, so export the
-- workspace first. Audit events are append-only and kept: the [93] actions and subjects stay allowed, so no row breaks
-- the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "legal_entity_roles";
DROP TABLE IF EXISTS "legal_entity_contacts";
DROP TABLE IF EXISTS "legal_entities";

-- Forget the migration (hash = sha256 of 0040_cima_entities.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'fd7a2eb2e61dbebe70f5fe8b14f1cf423a809f3e359084fdceac2ce64ecc3443';

COMMIT;
