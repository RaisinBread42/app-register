-- Hand-written inverse of drizzle/0014_score_snapshots.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0013's rollback.
-- Drops the score history this migration added (snapshots and their deductions); scores are still worked out
-- on every read. The audit history is append-only, so 'app.score_changed' events stay; the narrower check
-- comes back NOT VALID (new rows only).
BEGIN;

DROP TABLE IF EXISTS "score_snapshot_deductions";
DROP TABLE IF EXISTS "score_snapshots";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided')) NOT VALID;

-- Forget the migration (hash = sha256 of 0014_score_snapshots.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'dc324c4f1f6feda914cd3bba3974c3ecf9b1c11d390283682c804971d64fe6ce';

COMMIT;
