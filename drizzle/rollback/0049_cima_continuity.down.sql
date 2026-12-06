-- Hand-written inverse of drizzle/0049_cima_continuity.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0048_cima_risks's rollback (0048_cima_risks.down.sql).
-- [104] Drops the continuity plans, their linked apps and providers, the recovery exercises with their recorded results,
-- and the exit tasks of outsourcing arrangements: their rows are lost, so export the workspace first. Evidence, assets,
-- providers and arrangements are kept. Audit events are append-only and kept: the [104] actions and subjects stay
-- allowed, so no row breaks the check; the idempotency resource kinds stay allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "exit_tasks";
DROP TABLE IF EXISTS "recovery_exercises";
DROP TABLE IF EXISTS "continuity_plan_providers";
DROP TABLE IF EXISTS "continuity_plan_assets";
DROP TABLE IF EXISTS "continuity_plans";

-- Forget the migration (hash = sha256 of 0049_cima_continuity.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '05e7cc95af1ef2dd2e4b29304314aded71635cde5313312d6114708e12efa505';

COMMIT;
