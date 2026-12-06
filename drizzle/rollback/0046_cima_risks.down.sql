-- Hand-written inverse of drizzle/0046_cima_risks.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0045_cima_providers's rollback (0045_cima_providers.down.sql).
-- [99] Drops the CIMA risk register, the entities' risk policies, the due diligence areas and the exceptions to the
-- due diligence review: their rows are lost, so export the workspace first. The arrangements' own due diligence status,
-- date and next review (from [97]) stay as the review last wrote them. Audit events are append-only and kept: the [99]
-- actions and subject stay allowed, so no row breaks the check; the idempotency resource kinds stay allowed too.
BEGIN;

DROP TABLE IF EXISTS "cima_due_diligence_exceptions";
DROP TABLE IF EXISTS "cima_due_diligence_checks";
DROP TABLE IF EXISTS "cima_risks";
DROP TABLE IF EXISTS "cima_risk_policies";

-- Forget the migration (hash = sha256 of 0046_cima_risks.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'c99a27f384122d78b604adbba1d1e187377e485c67231bd25c290835686ac498';

COMMIT;
