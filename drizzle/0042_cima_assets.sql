CREATE TABLE "entity_asset_evidence" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"url" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entity_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"business_function" text,
	"lifecycle" text,
	"data_classification" text,
	"rto_hours" integer,
	"rpo_hours" integer,
	"last_reviewed_on" date,
	"inventory_system" text,
	"inventory_ref" text,
	"inventory_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "entity_assets_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "entity_assets_lifecycle_allowed" CHECK ("entity_assets"."lifecycle" in ('planned', 'in_use', 'retiring', 'retired')),
	CONSTRAINT "entity_assets_data_classification_allowed" CHECK ("entity_assets"."data_classification" in ('public', 'internal', 'confidential', 'restricted')),
	CONSTRAINT "entity_assets_rto_range" CHECK ("entity_assets"."rto_hours" between 0 and 8760),
	CONSTRAINT "entity_assets_rpo_range" CHECK ("entity_assets"."rpo_hours" between 0 and 8760)
);
--> statement-breakpoint
ALTER TABLE "apps" DROP CONSTRAINT "apps_kind_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "entity_asset_evidence" ADD CONSTRAINT "entity_asset_evidence_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_asset_evidence" ADD CONSTRAINT "entity_asset_evidence_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_asset_evidence" ADD CONSTRAINT "entity_asset_evidence_asset_fk" FOREIGN KEY ("asset_id","workspace_id") REFERENCES "public"."entity_assets"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_assets" ADD CONSTRAINT "entity_assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_assets" ADD CONSTRAINT "entity_assets_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_assets" ADD CONSTRAINT "entity_assets_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_asset_evidence_asset_idx" ON "entity_asset_evidence" USING btree ("asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entity_assets_one_active_per_app" ON "entity_assets" USING btree ("entity_id","app_id") WHERE "entity_assets"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "entity_assets_app_idx" ON "entity_assets" USING btree ("workspace_id","app_id");--> statement-breakpoint
ALTER TABLE "apps" ADD CONSTRAINT "apps_kind_allowed" CHECK ("apps"."kind" in ('saas', 'in_house', 'citizen_built', 'vendor_service', 'infrastructure', 'physical', 'interface'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'entity_asset'));