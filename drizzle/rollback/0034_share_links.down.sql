-- Hand-written inverse of drizzle/0034_share_links.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0033's rollback.
-- [90] Drops the read-only share links: every link stops working at once. No other row changes.
-- Audit events are append-only and kept: the [90] actions and subject stay allowed, so no row breaks the check;
-- the idempotency resource kind stays allowed for the same reason.
BEGIN;

DROP TABLE IF EXISTS "share_links";

-- Forget the migration (hash = sha256 of 0034_share_links.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'e4085cf3781e19c64be1e96f8ad028c08f3f3415b99a8f0681bd6a17f7f41ebe';

COMMIT;
