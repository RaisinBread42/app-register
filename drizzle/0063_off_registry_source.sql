ALTER TABLE "app_dependencies" ADD COLUMN "source_host" text;--> statement-breakpoint
ALTER TABLE "app_indirect_packages" ADD COLUMN "source_host" text;