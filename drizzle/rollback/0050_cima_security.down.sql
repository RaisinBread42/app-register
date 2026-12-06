-- Hand-written inverse of drizzle/0050_cima_security.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0049_cima_continuity's rollback (0049_cima_continuity.down.sql), then
-- 0048_cima_risks' (0048_cima_risks.down.sql), 0047_cima_contracts' (0047_cima_contracts.down.sql) and
-- 0046_cima_evidence's (0046_cima_evidence.down.sql), whose evidence items and findings these tables refer to.
-- [103] Drops the CIMA technical security evidence: the evidence tasks, their links to evidence and the imported outside
-- results. Their rows are lost, so export the workspace first. The findings a failed result opened stay (they are [95]'s),
-- and so do their retests. Audit events are append-only and kept: the [103] actions and subject stay allowed, so no row
-- breaks the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "security_results";
DROP TABLE IF EXISTS "security_task_evidence";
DROP TABLE IF EXISTS "security_tasks";

-- Forget the migration (hash = sha256 of 0050_cima_security.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'f38fcc8877c64030655604354c61391a663c98fd6a9edb7fd7ef4532a2cc742a';

COMMIT;
