CREATE TABLE "app_indirect_package_vias" (
	"workspace_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"direct_name" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "app_indirect_package_vias_pk" PRIMARY KEY("package_id","position")
);
--> statement-breakpoint
CREATE TABLE "app_indirect_packages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"name" text NOT NULL,
	"version" text NOT NULL,
	"deploy_component" text,
	"via_count" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone,
	"check_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_indirect_packages_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "app_indirect_packages_check_error_allowed" CHECK ("app_indirect_packages"."check_error" in ('not_found', 'unavailable', 'invalid_version'))
);
--> statement-breakpoint
CREATE TABLE "app_indirect_reads" (
	"workspace_id" uuid NOT NULL,
	"app_id" uuid PRIMARY KEY NOT NULL,
	"read_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "indirect_advisory_aliases" (
	"workspace_id" uuid NOT NULL,
	"advisory_row_id" uuid NOT NULL,
	"alias" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "indirect_advisory_aliases_pk" PRIMARY KEY("advisory_row_id","alias")
);
--> statement-breakpoint
CREATE TABLE "indirect_package_advisories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"advisory_id" text NOT NULL,
	"severity" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"fixed_version" text,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "indirect_package_advisories_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "indirect_package_advisories_package_advisory_unique" UNIQUE("package_id","advisory_id"),
	CONSTRAINT "indirect_package_advisories_severity_allowed" CHECK ("indirect_package_advisories"."severity" in ('critical', 'high', 'medium', 'low', 'unknown'))
);
--> statement-breakpoint
ALTER TABLE "change_log_entries" DROP CONSTRAINT "change_log_entries_kind_allowed";--> statement-breakpoint
ALTER TABLE "app_indirect_package_vias" ADD CONSTRAINT "app_indirect_package_vias_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_indirect_package_vias" ADD CONSTRAINT "app_indirect_package_vias_package_fk" FOREIGN KEY ("package_id","workspace_id") REFERENCES "public"."app_indirect_packages"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_indirect_packages" ADD CONSTRAINT "app_indirect_packages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_indirect_packages" ADD CONSTRAINT "app_indirect_packages_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_indirect_reads" ADD CONSTRAINT "app_indirect_reads_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_indirect_reads" ADD CONSTRAINT "app_indirect_reads_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indirect_advisory_aliases" ADD CONSTRAINT "indirect_advisory_aliases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indirect_advisory_aliases" ADD CONSTRAINT "indirect_advisory_aliases_advisory_fk" FOREIGN KEY ("advisory_row_id","workspace_id") REFERENCES "public"."indirect_package_advisories"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indirect_package_advisories" ADD CONSTRAINT "indirect_package_advisories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indirect_package_advisories" ADD CONSTRAINT "indirect_package_advisories_package_fk" FOREIGN KEY ("package_id","workspace_id") REFERENCES "public"."app_indirect_packages"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_indirect_packages_app_name_version_unique" ON "app_indirect_packages" USING btree ("app_id",lower("name"),"version");--> statement-breakpoint
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_kind_allowed" CHECK ("change_log_entries"."kind" in ('package_added', 'package_removed', 'package_changed', 'notice_resolved', 'sign_in_people_changed', 'runtime_changed', 'indirect_packages_changed', 'advisory_found'));