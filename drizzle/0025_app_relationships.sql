CREATE TABLE "app_relationships" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"target_kind" text NOT NULL,
	"target_app_id" uuid,
	"target_name" text,
	"description" text,
	"verification" text NOT NULL,
	"verified_by" text NOT NULL,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_relationships_target_kind_allowed" CHECK ("app_relationships"."target_kind" in ('app', 'api', 'data_store', 'service')),
	CONSTRAINT "app_relationships_verification_allowed" CHECK ("app_relationships"."verification" in ('person', 'source')),
	CONSTRAINT "app_relationships_target_shape" CHECK (("app_relationships"."target_kind" = 'app' and "app_relationships"."target_app_id" is not null and "app_relationships"."target_name" is null) or ("app_relationships"."target_kind" <> 'app' and "app_relationships"."target_app_id" is null and "app_relationships"."target_name" is not null)),
	CONSTRAINT "app_relationships_not_self" CHECK ("app_relationships"."target_app_id" is distinct from "app_relationships"."app_id")
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "app_relationships" ADD CONSTRAINT "app_relationships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_relationships" ADD CONSTRAINT "app_relationships_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_relationships" ADD CONSTRAINT "app_relationships_target_app_fk" FOREIGN KEY ("target_app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_relationships_app_idx" ON "app_relationships" USING btree ("workspace_id","app_id");--> statement-breakpoint
CREATE INDEX "app_relationships_target_app_idx" ON "app_relationships" USING btree ("workspace_id","target_app_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'notice.opened', 'notice.resolved'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship'));