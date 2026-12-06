-- Hand-written inverse of drizzle/0053_cima_calendar.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0052_cima_reports' rollback (0052_cima_reports.down.sql).
-- [102] Drops the CIMA calendar: its tasks, their reminders and delivery log, and the entities' reminder offsets. Their
-- rows are lost, so export the workspace first. Nothing in the registers changes: every due date is read from them, so
-- the calendar comes back as it was on the next run (reminders already sent would be sent again). Audit events are
-- append-only and kept: the [102] actions stay allowed, so no row breaks the check; the idempotency resource kinds stay
-- allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "cima_calendar_reminders";
DROP TABLE IF EXISTS "cima_calendar_tasks";
DROP TABLE IF EXISTS "cima_calendar_reminder_offsets";

-- Forget the migration (hash = sha256 of 0053_cima_calendar.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'fb9fab556310da49a1cb7d95998f48cd80c8801d81a4e80e6a63d88550867eb1';

COMMIT;
