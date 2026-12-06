CREATE TABLE "cima_incident_affected" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"app_id" uuid,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_incident_affected_kind_allowed" CHECK ("cima_incident_affected"."kind" in ('asset', 'provider')),
	CONSTRAINT "cima_incident_affected_name_not_blank" CHECK (btrim("cima_incident_affected"."name") <> '')
);
--> statement-breakpoint
CREATE TABLE "cima_incident_chronology" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"description" text NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_incident_chronology_description_not_blank" CHECK (btrim("cima_incident_chronology"."description") <> '')
);
--> statement-breakpoint
CREATE TABLE "cima_incident_corrections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"field" text NOT NULL,
	"from_value" text NOT NULL,
	"to_value" text NOT NULL,
	"reason" text NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_incident_corrections_field_allowed" CHECK ("cima_incident_corrections"."field" in ('discovered_at')),
	CONSTRAINT "cima_incident_corrections_reason_not_blank" CHECK (btrim("cima_incident_corrections"."reason") <> '')
);
--> statement-breakpoint
CREATE TABLE "cima_incident_notifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"drafted_by" text NOT NULL,
	"drafted_by_user_id" uuid,
	"approved_by" text,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"sent_method" text,
	"sent_recorded_by" text,
	"sent_recorded_by_user_id" uuid,
	"sent_recorded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_incident_notifications_kind_allowed" CHECK ("cima_incident_notifications"."kind" in ('initial', 'follow_up')),
	CONSTRAINT "cima_incident_notifications_status_allowed" CHECK ("cima_incident_notifications"."status" in ('draft', 'approved', 'sent')),
	CONSTRAINT "cima_incident_notifications_sent_method_allowed" CHECK ("cima_incident_notifications"."sent_method" in ('email', 'portal', 'letter', 'other'))
);
--> statement-breakpoint
CREATE TABLE "cima_incidents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"title" text NOT NULL,
	"discovered_at" timestamp with time zone NOT NULL,
	"corrected_discovered_at" timestamp with time zone,
	"severity" text DEFAULT 'unknown' NOT NULL,
	"materiality" text DEFAULT 'unknown' NOT NULL,
	"alerted_at" timestamp with time zone,
	"missed_at" timestamp with time zone,
	"impact" text,
	"owner_person_id" uuid,
	"response" text,
	"recovery" text,
	"findings" text,
	"systems_recovery_check" text DEFAULT 'unresolved' NOT NULL,
	"systems_recovery_note" text,
	"integrity_check" text DEFAULT 'unresolved' NOT NULL,
	"integrity_note" text,
	"data_recovery_check" text DEFAULT 'unresolved' NOT NULL,
	"data_recovery_note" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_incidents_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "cima_incidents_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_incidents_title_not_blank" CHECK (btrim("cima_incidents"."title") <> ''),
	CONSTRAINT "cima_incidents_severity_allowed" CHECK ("cima_incidents"."severity" in ('low', 'medium', 'high', 'critical', 'unknown')),
	CONSTRAINT "cima_incidents_materiality_allowed" CHECK ("cima_incidents"."materiality" in ('material', 'potentially_material', 'not_material', 'unknown')),
	CONSTRAINT "cima_incidents_systems_recovery_check_allowed" CHECK ("cima_incidents"."systems_recovery_check" in ('unresolved', 'done', 'not_applicable')),
	CONSTRAINT "cima_incidents_integrity_check_allowed" CHECK ("cima_incidents"."integrity_check" in ('unresolved', 'done', 'not_applicable')),
	CONSTRAINT "cima_incidents_data_recovery_check_allowed" CHECK ("cima_incidents"."data_recovery_check" in ('unresolved', 'done', 'not_applicable'))
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "cima_incident_affected" ADD CONSTRAINT "cima_incident_affected_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_affected" ADD CONSTRAINT "cima_incident_affected_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_affected" ADD CONSTRAINT "cima_incident_affected_incident_fk" FOREIGN KEY ("incident_id","entity_id","workspace_id") REFERENCES "public"."cima_incidents"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_chronology" ADD CONSTRAINT "cima_incident_chronology_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_chronology" ADD CONSTRAINT "cima_incident_chronology_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_chronology" ADD CONSTRAINT "cima_incident_chronology_incident_fk" FOREIGN KEY ("incident_id","entity_id","workspace_id") REFERENCES "public"."cima_incidents"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_corrections" ADD CONSTRAINT "cima_incident_corrections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_corrections" ADD CONSTRAINT "cima_incident_corrections_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_corrections" ADD CONSTRAINT "cima_incident_corrections_incident_fk" FOREIGN KEY ("incident_id","entity_id","workspace_id") REFERENCES "public"."cima_incidents"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_notifications" ADD CONSTRAINT "cima_incident_notifications_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_notifications" ADD CONSTRAINT "cima_incident_notifications_drafted_by_user_id_users_id_fk" FOREIGN KEY ("drafted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_notifications" ADD CONSTRAINT "cima_incident_notifications_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_notifications" ADD CONSTRAINT "cima_incident_notifications_sent_recorded_by_user_id_users_id_fk" FOREIGN KEY ("sent_recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incident_notifications" ADD CONSTRAINT "cima_incident_notifications_incident_fk" FOREIGN KEY ("incident_id","entity_id","workspace_id") REFERENCES "public"."cima_incidents"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incidents" ADD CONSTRAINT "cima_incidents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incidents" ADD CONSTRAINT "cima_incidents_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_incidents" ADD CONSTRAINT "cima_incidents_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cima_incident_affected_incident_idx" ON "cima_incident_affected" USING btree ("incident_id");--> statement-breakpoint
CREATE INDEX "cima_incident_chronology_incident_idx" ON "cima_incident_chronology" USING btree ("incident_id");--> statement-breakpoint
CREATE INDEX "cima_incident_corrections_incident_idx" ON "cima_incident_corrections" USING btree ("incident_id");--> statement-breakpoint
CREATE INDEX "cima_incident_notifications_incident_idx" ON "cima_incident_notifications" USING btree ("incident_id");--> statement-breakpoint
CREATE INDEX "cima_incidents_entity_idx" ON "cima_incidents" USING btree ("workspace_id","entity_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident'));