CREATE TABLE "entra_apps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entra_app_id" text NOT NULL,
	"name" text NOT NULL,
	"app_id" uuid,
	"signed_in_people" integer,
	"counted_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entra_apps_workspace_entra_app_unique" UNIQUE("workspace_id","entra_app_id"),
	CONSTRAINT "entra_apps_signed_in_people_not_negative" CHECK ("entra_apps"."signed_in_people" >= 0)
);
--> statement-breakpoint
CREATE TABLE "entra_connections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"tenant_id" text NOT NULL,
	"client_id" text NOT NULL,
	"secret_ciphertext" text NOT NULL,
	"secret_iv" text NOT NULL,
	"secret_tag" text NOT NULL,
	"secret_hint" text NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"sign_ins_counted_at" timestamp with time zone,
	"sign_ins_error" text,
	"disconnected_at" timestamp with time zone,
	"credentials_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entra_connections_workspace_unique" UNIQUE("workspace_id")
);
--> statement-breakpoint
ALTER TABLE "change_log_entries" DROP CONSTRAINT "change_log_entries_source_allowed";--> statement-breakpoint
ALTER TABLE "change_log_entries" DROP CONSTRAINT "change_log_entries_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "proposals" DROP CONSTRAINT "proposals_source_allowed";--> statement-breakpoint
ALTER TABLE "proposals" DROP CONSTRAINT "proposals_kind_allowed";--> statement-breakpoint
ALTER TABLE "proposals" ALTER COLUMN "app_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "entra_apps" ADD CONSTRAINT "entra_apps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entra_apps" ADD CONSTRAINT "entra_apps_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entra_connections" ADD CONSTRAINT "entra_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_workspace_subject_unique" ON "proposals" USING btree ("workspace_id","kind","subject_key") WHERE "proposals"."app_id" is null;--> statement-breakpoint
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_source_allowed" CHECK ("change_log_entries"."source" in ('deploy_report', 'github', 'azure_devops', 'azure', 'entra_id'));--> statement-breakpoint
ALTER TABLE "change_log_entries" ADD CONSTRAINT "change_log_entries_kind_allowed" CHECK ("change_log_entries"."kind" in ('package_added', 'package_removed', 'package_changed', 'notice_resolved', 'sign_in_people_changed', 'runtime_changed'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection'));--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_source_allowed" CHECK ("proposals"."source" in ('deploy_report', 'github', 'azure_devops', 'azure', 'entra_id'));--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_kind_allowed" CHECK ("proposals"."kind" in ('third_party_service', 'saas_app', 'azure_link', 'azure_environment'));