-- Hand-written inverse of drizzle/0046_cima_contracts.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0045_cima_providers's rollback (0045_cima_providers.down.sql).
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

-- Forget the migration (hash = sha256 of 0046_cima_contracts.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'b95c19bf08f606c23889792eedf12070e83827d2026d78f88c919575ce331e57';

COMMIT;
