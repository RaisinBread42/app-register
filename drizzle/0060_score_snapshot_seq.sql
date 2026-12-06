-- [54] Write-order for score snapshots: seq under the lock, not created_at (a waiter can begin earlier).
ALTER TABLE "score_snapshots" ADD COLUMN "seq" bigint;--> statement-breakpoint
UPDATE "score_snapshots" AS s SET "seq" = o.n FROM (
	SELECT id, row_number() OVER (ORDER BY created_at ASC, computed_at ASC, id ASC) AS n FROM score_snapshots
) o WHERE s.id = o.id;--> statement-breakpoint
ALTER TABLE "score_snapshots" ALTER COLUMN "seq" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "score_snapshots" ALTER COLUMN "seq" ADD GENERATED ALWAYS AS IDENTITY (sequence name "score_snapshots_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
SELECT setval('"score_snapshots_seq_seq"', (SELECT COALESCE(MAX(seq), 1) FROM score_snapshots));--> statement-breakpoint
CREATE INDEX "score_snapshots_app_seq_idx" ON "score_snapshots" USING btree ("app_id","seq");--> statement-breakpoint
ALTER TABLE "score_snapshots" ADD CONSTRAINT "score_snapshots_seq_unique" UNIQUE("seq");
