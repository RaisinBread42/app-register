ALTER TABLE "control_packs" DROP CONSTRAINT "control_packs_pack_key_allowed";--> statement-breakpoint
ALTER TABLE "pack_changes" ADD COLUMN "applicability" text;--> statement-breakpoint
ALTER TABLE "pack_changes" ADD COLUMN "is_approval_cleared" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "control_packs" ADD CONSTRAINT "control_packs_pack_key_allowed" CHECK ("control_packs"."pack_key" in ('cima_cyber_2023', 'cima_cyber_2026_proposal', 'cima_vasp_2026_proposal'));--> statement-breakpoint
ALTER TABLE "pack_changes" ADD CONSTRAINT "pack_changes_applicability_allowed" CHECK ("pack_changes"."applicability" in ('applicable', 'not_applicable', 'pending'));