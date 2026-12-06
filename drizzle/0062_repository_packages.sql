CREATE TABLE "app_repository_packages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"name" text NOT NULL,
	"version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dependency_advisories" ADD COLUMN "fixed_version" text;--> statement-breakpoint
ALTER TABLE "dependency_advisories" ADD COLUMN "highest_fixed_version" text;--> statement-breakpoint
ALTER TABLE "deploy_reports" ADD COLUMN "branch" text;--> statement-breakpoint
ALTER TABLE "indirect_package_advisories" ADD COLUMN "highest_fixed_version" text;--> statement-breakpoint
ALTER TABLE "app_repository_packages" ADD CONSTRAINT "app_repository_packages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_repository_packages" ADD CONSTRAINT "app_repository_packages_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_repository_packages_app_name_version_unique" ON "app_repository_packages" USING btree ("app_id",lower("name"),"version");