CREATE TABLE "control_packs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"pack_key" text NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"is_preview" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'unreviewed' NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_by_name" text,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"published_by_user_id" uuid,
	"published_by_name" text,
	"published_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"change_summary" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "control_packs_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "control_packs_entity_pack_version_unique" UNIQUE("entity_id","pack_key","version"),
	CONSTRAINT "control_packs_pack_key_allowed" CHECK ("control_packs"."pack_key" in ('cima_cyber_2023')),
	CONSTRAINT "control_packs_status_allowed" CHECK ("control_packs"."status" in ('unreviewed', 'reviewed', 'active', 'superseded')),
	CONSTRAINT "control_packs_version_positive" CHECK ("control_packs"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "entity_controls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"control_ref" text NOT NULL,
	"applicability" text NOT NULL,
	"rationale" text,
	"decided_by_user_id" uuid,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"approved_by_user_id" uuid,
	"approved_by_name" text,
	"approved_at" timestamp with time zone,
	"owner_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_controls_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "entity_controls_entity_ref_unique" UNIQUE("entity_id","control_ref"),
	CONSTRAINT "entity_controls_applicability_allowed" CHECK ("entity_controls"."applicability" in ('applicable', 'not_applicable', 'pending'))
);
--> statement-breakpoint
CREATE TABLE "pack_changes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"pack_id" uuid NOT NULL,
	"control_ref" text NOT NULL,
	"change" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pack_changes_pack_ref_unique" UNIQUE("pack_id","control_ref"),
	CONSTRAINT "pack_changes_change_allowed" CHECK ("pack_changes"."change" in ('added', 'changed', 'removed'))
);
--> statement-breakpoint
CREATE TABLE "pack_controls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"pack_id" uuid NOT NULL,
	"control_ref" text NOT NULL,
	"source_id" text NOT NULL,
	"doc_title" text NOT NULL,
	"doc_version" text NOT NULL,
	"source_url" text NOT NULL,
	"retrieved_on" date,
	"effective_date" date,
	"clause_ref" text NOT NULL,
	"clause_heading" text NOT NULL,
	"clause_text" text NOT NULL,
	"classification" text NOT NULL,
	"obligation_type" text NOT NULL,
	"feature_id" text NOT NULL,
	"cadence" text NOT NULL,
	"cadence_basis" text NOT NULL,
	"required_evidence" text NOT NULL,
	"coverage" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pack_controls_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "pack_controls_pack_ref_unique" UNIQUE("pack_id","control_ref"),
	CONSTRAINT "pack_controls_classification_allowed" CHECK ("pack_controls"."classification" in ('rule', 'guidance', 'proposal', 'product_default')),
	CONSTRAINT "pack_controls_obligation_type_allowed" CHECK ("pack_controls"."obligation_type" in ('administrative', 'scope', 'definition', 'obligation', 'guidance')),
	CONSTRAINT "pack_controls_cadence_allowed" CHECK ("pack_controls"."cadence" in ('annual', 'per_event', 'none')),
	CONSTRAINT "pack_controls_coverage_allowed" CHECK ("pack_controls"."coverage" in ('native_workflow', 'external_evidence', 'not_applicable', 'pending'))
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "control_packs" ADD CONSTRAINT "control_packs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_packs" ADD CONSTRAINT "control_packs_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_packs" ADD CONSTRAINT "control_packs_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_packs" ADD CONSTRAINT "control_packs_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_controls" ADD CONSTRAINT "entity_controls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_controls" ADD CONSTRAINT "entity_controls_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_controls" ADD CONSTRAINT "entity_controls_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_controls" ADD CONSTRAINT "entity_controls_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_controls" ADD CONSTRAINT "entity_controls_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_changes" ADD CONSTRAINT "pack_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_changes" ADD CONSTRAINT "pack_changes_pack_fk" FOREIGN KEY ("pack_id","workspace_id") REFERENCES "public"."control_packs"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_changes" ADD CONSTRAINT "pack_changes_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_controls" ADD CONSTRAINT "pack_controls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_controls" ADD CONSTRAINT "pack_controls_pack_fk" FOREIGN KEY ("pack_id","workspace_id") REFERENCES "public"."control_packs"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_controls" ADD CONSTRAINT "pack_controls_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "control_packs_one_active" ON "control_packs" USING btree ("entity_id","pack_key") WHERE "control_packs"."status" = 'active';--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'control_pack', 'entity_control'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'control_pack', 'entity_control', 'entity_asset'));