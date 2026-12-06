-- Hand-written inverse of drizzle/0052_cima_calendar.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0051_cima_assessments' rollback (0051_cima_assessments.down.sql).
-- [102] Drops the CIMA calendar: its tasks, their reminders and delivery log, and the entities' reminder offsets. Their
-- rows are lost, so export the workspace first. Nothing in the registers changes: every due date is read from them, so
-- the calendar comes back as it was on the next run (reminders already sent would be sent again). Audit events are
-- append-only and kept: the [102] actions stay allowed, so no row breaks the check; the idempotency resource kinds stay
-- allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "cima_calendar_reminders";
DROP TABLE IF EXISTS "cima_calendar_tasks";
DROP TABLE IF EXISTS "cima_calendar_reminder_offsets";

-- Forget the migration (hash = sha256 of 0052_cima_calendar.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '527dd583f2f9995f0aa6dc511857c7f3d4f4723d2115a99918aef3502e507d87';

COMMIT;
