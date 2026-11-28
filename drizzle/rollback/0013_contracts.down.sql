-- Hand-written inverse of drizzle/0013_contracts.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0012's rollback.
-- Drops the contract versions and decisions this migration added. apps.renewal_date and apps.notice_deadline
-- are untouched and still hold the latest renewal date and deadline. The audit history is append-only, so
-- 'contract.decided' events stay; the narrower check comes back NOT VALID (new rows only).
BEGIN;

DROP TABLE IF EXISTS "contract_decisions";
DROP TABLE IF EXISTS "app_contracts";
ALTER TABLE "audit_events" DROP CONSTRAINT IF EXISTS "audit_events_action_allowed";
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed')) NOT VALID;

-- Forget the migration (hash = sha256 of 0013_contracts.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '01d2d49571b19391957ff3ecac5c5fc983bc4546b9983a852a849e750792bacf';

COMMIT;
