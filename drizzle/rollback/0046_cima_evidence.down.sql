-- Hand-written inverse of drizzle/0046_cima_evidence.sql. Run by hand (psql -f), never in UAT without a backup.
-- Roll back newest first: run this before 0045_cima_providers's rollback (0045_cima_providers.down.sql), whose tables these do not refer to.
-- [95] Drops the CIMA evidence vault and findings: evidence records, their versions (and stored files), their links to
-- controls and assets, the retention measures each was linked to, retention settings, download links, findings, their controls and retests. Their rows are lost,
-- so export the workspace and download the evidence files first. Audit events are append-only and kept: the [95]
-- actions and subjects stay allowed, so no row breaks the check; the idempotency resource kinds stay allowed for the
-- same reason. The asset key evidence linked through is dropped too; entity_assets keeps its rows.
BEGIN;

DROP TABLE IF EXISTS "finding_retests";
DROP TABLE IF EXISTS "finding_controls";
DROP TABLE IF EXISTS "findings";
DROP TABLE IF EXISTS "evidence_download_links";
DROP TABLE IF EXISTS "evidence_retention";
DROP TABLE IF EXISTS "evidence_assets";
DROP TABLE IF EXISTS "evidence_measures";
DROP TABLE IF EXISTS "evidence_controls";
DROP TABLE IF EXISTS "evidence_versions";
DROP TABLE IF EXISTS "evidence_items";
ALTER TABLE "entity_assets" DROP CONSTRAINT IF EXISTS "entity_assets_id_entity_workspace_unique";

-- Forget the migration (hash = sha256 of 0046_cima_evidence.sql)
-- so `npm run db:migrate` can apply it again.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "hash" = '395904d0eed495d355125041abef7f5b84eb2d31a7d5dc7620b2990ab7452e6d';

COMMIT;
