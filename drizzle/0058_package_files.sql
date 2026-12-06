CREATE TABLE "app_package_file_skips" (
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "app_package_file_skips_pk" PRIMARY KEY("app_id","kind","position"),
	CONSTRAINT "app_package_file_skips_kind_allowed" CHECK ("app_package_file_skips"."kind" in ('other_lockfile', 'unread_importer'))
);
--> statement-breakpoint
CREATE TABLE "app_package_files" (
	"workspace_id" uuid NOT NULL,
	"app_id" uuid PRIMARY KEY NOT NULL,
	"file_name" text NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "app_package_files_file_name_allowed" CHECK ("app_package_files"."file_name" in ('package-lock.json', 'pnpm-lock.yaml', 'package.json'))
);
--> statement-breakpoint
ALTER TABLE "app_package_file_skips" ADD CONSTRAINT "app_package_file_skips_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_package_file_skips" ADD CONSTRAINT "app_package_file_skips_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_package_files" ADD CONSTRAINT "app_package_files_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_package_files" ADD CONSTRAINT "app_package_files_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;