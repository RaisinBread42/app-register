-- Hand-written inverse of drizzle/0058_package_files.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0057_indirect_packages' rollback (0057_indirect_packages.down.sql).
-- [132] Drops which package file each app was last read from and what that read left aside (another lockfile, a
-- workspace project): the Dependencies tab then shows the count without the file name until the next import or read,
-- which writes them again. No other data is touched.
BEGIN;

DROP TABLE IF EXISTS "app_package_file_skips";
DROP TABLE IF EXISTS "app_package_files";

-- Forget the migration (hash = sha256 of 0058_package_files.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '18e030a773951b003e6834489c6548bb08fa22f31ce5a253c5a80d905c3a51e3';

COMMIT;
