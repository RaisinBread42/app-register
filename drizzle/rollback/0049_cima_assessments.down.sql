-- Hand-written inverse of drizzle/0049_cima_assessments.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0048_cima_risks' rollback (0048_cima_risks.down.sql), and before 0046_cima_evidence's, whose
-- evidence records assessment documents refer to.
-- [101] Drops the CIMA annual self-assessments: their schedules, attestations, linked documents and responsible people,
-- and the board decisions and actions. Their rows are lost, so export the workspace first. Audit events are append-only
-- and kept: the [101] actions and subjects stay allowed, so no row breaks the check; the idempotency resource kind stays
-- allowed for the same reason. The control pack key assessments pinned to is dropped too; control_packs keeps its rows.
BEGIN;

DROP TABLE IF EXISTS "cima_board_actions";
DROP TABLE IF EXISTS "cima_board_decisions";
DROP TABLE IF EXISTS "cima_assessment_personnel";
DROP TABLE IF EXISTS "cima_assessment_documents";
DROP TABLE IF EXISTS "cima_assessment_attestations";
DROP TABLE IF EXISTS "cima_assessments";
DROP TABLE IF EXISTS "cima_assessment_schedules";
ALTER TABLE "control_packs" DROP CONSTRAINT IF EXISTS "control_packs_id_entity_workspace_unique";

-- Forget the migration (hash = sha256 of 0049_cima_assessments.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '4808415b6b826985433269ab18f48b57fa1fc4216c676f6aade28f6ceea955bd';

COMMIT;
