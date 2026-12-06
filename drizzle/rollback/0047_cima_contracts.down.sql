-- Hand-written inverse of drizzle/0047_cima_contracts.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0046_cima_evidence's rollback (0046_cima_evidence.down.sql).
-- [98] Drops the CIMA contract agreements, their versions, clause checklists, linked arrangements and obligations, and
-- each entity's contract reminder offsets: their rows are lost, so export the workspace first. Audit events are
-- append-only and kept: the [98] actions and subjects stay allowed, so no row breaks the check; the idempotency
-- resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "cima_contract_reminder_offsets";
DROP TABLE IF EXISTS "cima_agreement_obligations";
DROP TABLE IF EXISTS "cima_agreement_clauses";
DROP TABLE IF EXISTS "cima_agreement_arrangements";
DROP TABLE IF EXISTS "cima_agreement_versions";
DROP TABLE IF EXISTS "cima_agreements";

-- Forget the migration (hash = sha256 of 0047_cima_contracts.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'b24c3bf6c354c400d9d14408ea78b9302abba4a7e41b7ecf4bb8fa9fdc5ca23c';

COMMIT;
