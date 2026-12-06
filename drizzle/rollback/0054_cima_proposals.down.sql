-- Hand-written inverse of drizzle/0054_cima_proposals.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0053_cima_calendar's rollback (0053_cima_calendar.down.sql).
-- [105] Drops the migration columns of the pack change reports (the decision carried over and whether an approval was
-- cleared): those values are lost, so export the workspace first. The change rows themselves stay. The preview pack keys
-- stay allowed, so no loaded preview pack breaks the check; code without [105] does not list them.
BEGIN;

ALTER TABLE "pack_changes" DROP CONSTRAINT IF EXISTS "pack_changes_applicability_allowed";
ALTER TABLE "pack_changes" DROP COLUMN IF EXISTS "is_approval_cleared";
ALTER TABLE "pack_changes" DROP COLUMN IF EXISTS "applicability";

-- Forget the migration (hash = sha256 of 0054_cima_proposals.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '788af09ec931ac29ca8790576c1392a1b6ef971f8948cc1081ff12432e6fdc22';

COMMIT;
