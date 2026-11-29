CREATE TABLE "app_repositories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"credential_id" uuid NOT NULL,
	"default_branch" text,
	"last_push_at" timestamp with time zone,
	"is_archived" boolean,
	"manifest_file" text,
	"synced_at" timestamp with time zone,
	"sync_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_repositories_app_unique" UNIQUE("workspace_id","app_id"),
	CONSTRAINT "app_repositories_provider_allowed" CHECK ("app_repositories"."provider" in ('github')),
	CONSTRAINT "app_repositories_error_length" CHECK (char_length("app_repositories"."sync_error") <= 200)
);
--> statement-breakpoint
CREATE TABLE "source_credentials" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"secret_ciphertext" text NOT NULL,
	"secret_iv" text NOT NULL,
	"secret_tag" text NOT NULL,
	"secret_hint" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_credentials_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "source_credentials_provider_allowed" CHECK ("source_credentials"."provider" in ('github'))
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "app_repositories" ADD CONSTRAINT "app_repositories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_repositories" ADD CONSTRAINT "app_repositories_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_repositories" ADD CONSTRAINT "app_repositories_credential_fk" FOREIGN KEY ("credential_id","workspace_id") REFERENCES "public"."source_credentials"("id","workspace_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_credentials" ADD CONSTRAINT "source_credentials_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'notice.opened', 'notice.resolved'));