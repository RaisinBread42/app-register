-- Hand-written inverse of drizzle/0047_cima_risks.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0046_cima_evidence's rollback (0046_cima_evidence.down.sql).
-- [99] Drops the CIMA risk register with the people who changed each risk since its approval, the entities' risk
-- policies, the due diligence areas, and the exceptions to the due diligence review with the gaps each was approved
-- to cover: their rows are lost, so export the workspace first. The arrangements' own due diligence status, date and
-- next review (from [97]) stay as the review last wrote them. Audit events are append-only and kept: the [99] actions
-- and subject stay allowed, so no row breaks the check; the idempotency resource kinds stay allowed too.
BEGIN;

DROP TABLE IF EXISTS "cima_exception_gaps";
DROP TABLE IF EXISTS "cima_due_diligence_exceptions";
DROP TABLE IF EXISTS "cima_due_diligence_checks";
DROP TABLE IF EXISTS "cima_risk_assessors";
DROP TABLE IF EXISTS "cima_risks";
DROP TABLE IF EXISTS "cima_risk_policies";

-- Forget the migration (hash = sha256 of 0047_cima_risks.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'f384dd55b59234c810cc4bd50b9a4d9847774936ce1c80044343ce4cccf5a8e7';

COMMIT;
