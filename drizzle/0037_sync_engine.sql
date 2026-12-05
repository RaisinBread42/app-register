CREATE TABLE "change_log_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"source" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"ecosystem" text,
	"from_value" text,
	"to_value" text,
	"build_id" text,
	"deploy_report_id" uuid,
	"notice_id" uuid,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "change_log_entries_source_allowed" CHECK ("change_log_entries"."source" in ('deploy_report', 'github', 'azure_devops')),
	CONSTRAINT "change_log_entries_kind_allowed" CHECK ("change_log_entries"."kind" in ('package_added', 'package_removed', 'package_changed', 'notice_resolved')),
	CONSTRAINT "change_log_entries_ecosystem_allowed" CHECK ("change_log_entries"."ecosystem" in ('npm'))
);
--> statement-breakpoint
CREATE TABLE "deploy_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"build_id" text NOT NULL,
	"environment" text NOT NULL,
	"component" text DEFAULT 'main' NOT NULL,
	"commit_sha" text NOT NULL,
	"package_count" integer NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deploy_reports_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "deploy_reports_app_build_environment_unique" UNIQUE("workspace_id","app_id","build_id","environment")
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"source" text NOT NULL,
	"kind" text NOT NULL,
	"subject_key" text NOT NULL,
	"subject_name" text NOT NULL,
	"subject_detail" text,
	"evidence" text NOT NULL,
	"build_id" text,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" text,
	"decided_by_user_id" uuid,
	"decided_by_key_id" uuid,
	"decided_at" timestamp with time zone,
	"proposed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposals_app_subject_unique" UNIQUE("workspace_id","app_id","kind","subject_key"),
	CONSTRAINT "proposals_source_allowed" CHECK ("proposals"."source" in ('deploy_report', 'github', 'azure_devops')),
	CONSTRAINT "proposals_kind_allowed" CHECK ("proposals"."kind" in ('third_party_service')),
	CONSTRAINT "proposals_status_allowed" CHECK ("proposals"."status" in ('open', 'accepted', 'ignored')),
	CONSTRAINT "proposals_decided_shape" CHECK (("proposals"."status" = 'open') = ("proposals"."decided_at" is null))
);
--> statement-breakpoint
ALTER TABLE "api_key_scopes" DROP CONSTRAINT "api_key_scopes_scope_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "app_id" uuid;--> statement-breakpoint
ALTER TABLE "app_dependencies" ADD COLUMN "deploy_component" text;--> statement-breakpoint
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_report_fk" FOREIGN KEY ("deploy_report_id","workspace_id") REFERENCES "public"."deploy_reports"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_notice_fk" FOREIGN KEY ("notice_id","workspace_id") REFERENCES "public"."notices"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deploy_reports" ADD CONSTRAINT "deploy_reports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deploy_reports" ADD CONSTRAINT "deploy_reports_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "change_log_entries_workspace_time_idx" ON "change_log_entries" USING btree ("workspace_id","occurred_at");--> statement-breakpoint
CREATE INDEX "proposals_workspace_status_idx" ON "proposals" USING btree ("workspace_id","status");--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_key_scopes" ADD CONSTRAINT "api_key_scopes_scope_allowed" CHECK ("api_key_scopes"."scope" in ('apps:read', 'apps:write', 'dependencies:read', 'dependencies:write', 'hosting:read', 'hosting:write', 'deploys:write'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'share_link'));