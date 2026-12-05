-- Hand-written inverse of drizzle/0036_stack_check.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0035's rollback (or 0034's when there is no 0035).
-- Drops only the free stack check's own tables ([91]): shared results (kept 30 days at most) and the day's rate-limit
-- counts and salt. No workspace data lives in them; an application someone kept from a result stays.
BEGIN;

DROP TABLE IF EXISTS "stack_check_findings";
DROP TABLE IF EXISTS "stack_check_packages";
DROP TABLE IF EXISTS "stack_checks";
DROP TABLE IF EXISTS "stack_check_rate_limits";
DROP TABLE IF EXISTS "stack_check_salts";

-- Forget the migration (hash = sha256 of 0036_stack_check.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = 'a9fadb298084a1bfdb19ede781a0999a0c4531b1ef33c66d6ad2b20ea0e78178';

COMMIT;
