-- Hand-written inverse of drizzle/0049_cima_security.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0048_cima_risks' rollback (0048_cima_risks.down.sql), then 0047_cima_contracts'
-- (0047_cima_contracts.down.sql) and 0046_cima_evidence's (0046_cima_evidence.down.sql), whose evidence items and findings
-- these tables refer to.
-- [103] Drops the CIMA technical security evidence: the evidence tasks, their links to evidence and the imported outside
-- results. Their rows are lost, so export the workspace first. The findings a failed result opened stay (they are [95]'s),
-- and so do their retests. Audit events are append-only and kept: the [103] actions and subject stay allowed, so no row
-- breaks the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "security_results";
DROP TABLE IF EXISTS "security_task_evidence";
DROP TABLE IF EXISTS "security_tasks";

-- Forget the migration (hash = sha256 of 0049_cima_security.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'b3cf8b35f69dc9802e8c912e3b92dddb0a3d99482d675665617d4e61bb44d367';

COMMIT;
