CREATE TABLE "discovered_repositories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"credential_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"subject_key" text NOT NULL,
	"owner" text NOT NULL,
	"project" text,
	"name" text NOT NULL,
	"description" text,
	"is_archived" boolean NOT NULL,
	"is_fork" boolean NOT NULL,
	"left_out_reason" text,
	"package_count" integer,
	"read_error" text,
	"guessed_owner_id" uuid,
	"app_id" uuid,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovered_repositories_subject_unique" UNIQUE("workspace_id","subject_key"),
	CONSTRAINT "discovered_repositories_provider_allowed" CHECK ("discovered_repositories"."provider" in ('github', 'azure_devops')),
	CONSTRAINT "discovered_repositories_left_out_allowed" CHECK ("discovered_repositories"."left_out_reason" in ('archived', 'fork', 'test')),
	CONSTRAINT "discovered_repositories_package_count_not_negative" CHECK ("discovered_repositories"."package_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_counts_only_for_import";--> statement-breakpoint
ALTER TABLE "proposals" DROP CONSTRAINT "proposals_kind_allowed";--> statement-breakpoint
ALTER TABLE "source_credentials" ADD COLUMN "organization" text;--> statement-breakpoint
ALTER TABLE "source_credentials" ADD COLUMN "project" text;--> statement-breakpoint
ALTER TABLE "source_credentials" ADD COLUMN "discovery_read_count" integer;--> statement-breakpoint
ALTER TABLE "source_credentials" ADD COLUMN "is_discovery_capped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "source_credentials" ADD COLUMN "discovery_total_count" integer;--> statement-breakpoint
ALTER TABLE "discovered_repositories" ADD CONSTRAINT "discovered_repositories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovered_repositories" ADD CONSTRAINT "discovered_repositories_credential_fk" FOREIGN KEY ("credential_id","workspace_id") REFERENCES "public"."source_credentials"("id","workspace_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovered_repositories" ADD CONSTRAINT "discovered_repositories_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_counts_only_for_import" CHECK (num_nonnulls("idempotency_keys"."count_added", "idempotency_keys"."count_updated", "idempotency_keys"."count_unchanged", "idempotency_keys"."count_removed") = case when "idempotency_keys"."resource_kind" in ('dependency_import', 'app_import', 'access_import', 'discovery_add') then 4 else 0 end);--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_kind_allowed" CHECK ("proposals"."kind" in ('third_party_service', 'saas_app', 'azure_link', 'azure_environment', 'repository_app', 'azure_resource_app'));