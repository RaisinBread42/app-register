CREATE TABLE "cima_arrangement_locations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"arrangement_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"country_code" text NOT NULL,
	CONSTRAINT "cima_arrangement_locations_unique" UNIQUE("arrangement_id","kind","country_code"),
	CONSTRAINT "cima_arrangement_locations_kind_allowed" CHECK ("cima_arrangement_locations"."kind" in ('service', 'data')),
	CONSTRAINT "cima_arrangement_locations_country_code" CHECK ("cima_arrangement_locations"."country_code" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "cima_arrangements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"service" text NOT NULL,
	"is_non_it" boolean DEFAULT false NOT NULL,
	"has_cyber_exposure" boolean,
	"materiality" text,
	"materiality_rationale" text,
	"criticality" text,
	"owner_id" uuid,
	"subcontractors" text,
	"start_on" date,
	"end_on" date,
	"status" text DEFAULT 'active' NOT NULL,
	"due_diligence_status" text,
	"due_diligence_on" date,
	"next_review_on" date,
	"exit_plan" text,
	"recovery_commitments" text,
	"contract_url" text,
	"terminated_on" date,
	"exit_evidence" text,
	"data_return_evidence" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_arrangements_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_arrangements_service_not_blank" CHECK (btrim("cima_arrangements"."service") <> ''),
	CONSTRAINT "cima_arrangements_materiality_allowed" CHECK ("cima_arrangements"."materiality" in ('material', 'not_material')),
	CONSTRAINT "cima_arrangements_criticality_allowed" CHECK ("cima_arrangements"."criticality" in ('critical', 'high', 'medium', 'low')),
	CONSTRAINT "cima_arrangements_status_allowed" CHECK ("cima_arrangements"."status" in ('proposed', 'active', 'terminated')),
	CONSTRAINT "cima_arrangements_due_diligence_allowed" CHECK ("cima_arrangements"."due_diligence_status" in ('not_started', 'in_progress', 'complete')),
	CONSTRAINT "cima_arrangements_end_after_start" CHECK ("cima_arrangements"."end_on" >= "cima_arrangements"."start_on"),
	CONSTRAINT "cima_arrangements_terminated_has_date" CHECK (("cima_arrangements"."status" = 'terminated') = ("cima_arrangements"."terminated_on" is not null))
);
--> statement-breakpoint
CREATE TABLE "cima_provider_apps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_provider_apps_provider_app_unique" UNIQUE("provider_id","app_id")
);
--> statement-breakpoint
CREATE TABLE "cima_providers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"legal_name" text NOT NULL,
	"services" text,
	"is_affiliate" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_providers_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_providers_legal_name_not_blank" CHECK (btrim("cima_providers"."legal_name") <> '')
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "cima_arrangement_locations" ADD CONSTRAINT "cima_arrangement_locations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_arrangement_locations" ADD CONSTRAINT "cima_arrangement_locations_arrangement_fk" FOREIGN KEY ("arrangement_id","entity_id","workspace_id") REFERENCES "public"."cima_arrangements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_arrangements" ADD CONSTRAINT "cima_arrangements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_arrangements" ADD CONSTRAINT "cima_arrangements_provider_fk" FOREIGN KEY ("provider_id","entity_id","workspace_id") REFERENCES "public"."cima_providers"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_arrangements" ADD CONSTRAINT "cima_arrangements_owner_fk" FOREIGN KEY ("owner_id","workspace_id") REFERENCES "public"."people"("id","workspace_id") ON DELETE SET NULL ("owner_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_provider_apps" ADD CONSTRAINT "cima_provider_apps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_provider_apps" ADD CONSTRAINT "cima_provider_apps_provider_fk" FOREIGN KEY ("provider_id","entity_id","workspace_id") REFERENCES "public"."cima_providers"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_provider_apps" ADD CONSTRAINT "cima_provider_apps_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_providers" ADD CONSTRAINT "cima_providers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_providers" ADD CONSTRAINT "cima_providers_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cima_arrangements_entity_idx" ON "cima_arrangements" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "cima_arrangements_provider_idx" ON "cima_arrangements" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "cima_arrangements_owner_idx" ON "cima_arrangements" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "cima_provider_apps_app_idx" ON "cima_provider_apps" USING btree ("app_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cima_providers_entity_name_unique" ON "cima_providers" USING btree ("entity_id",lower("legal_name"));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident'));