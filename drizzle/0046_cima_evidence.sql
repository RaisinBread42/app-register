CREATE TABLE "evidence_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_assets_evidence_asset_unique" UNIQUE("evidence_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "evidence_controls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"control_ref" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_controls_evidence_ref_unique" UNIQUE("evidence_id","control_ref")
);
--> statement-breakpoint
CREATE TABLE "evidence_download_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" uuid,
	"key_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_download_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "evidence_download_links_one_holder" CHECK (num_nonnulls("evidence_download_links"."user_id", "evidence_download_links"."key_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "evidence_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"title" text NOT NULL,
	"source" text,
	"scope" text,
	"owner_user_id" uuid,
	"classification" text,
	"is_on_legal_hold" boolean DEFAULT false NOT NULL,
	"legal_hold_reason" text,
	"legal_hold_by_user_id" uuid,
	"legal_hold_by_name" text,
	"legal_hold_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_items_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "evidence_items_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "evidence_items_title_not_blank" CHECK (btrim("evidence_items"."title") <> ''),
	CONSTRAINT "evidence_items_classification_allowed" CHECK ("evidence_items"."classification" in ('public', 'internal', 'confidential', 'restricted'))
);
--> statement-breakpoint
CREATE TABLE "evidence_measures" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"measure" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_measures_evidence_measure_unique" UNIQUE("evidence_id","measure"),
	CONSTRAINT "evidence_measures_measure_allowed" CHECK ("evidence_measures"."measure" in ('R1', 'R2'))
);
--> statement-breakpoint
CREATE TABLE "evidence_retention" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"measure" text NOT NULL,
	"retention_months" integer NOT NULL,
	"set_by_user_id" uuid,
	"set_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_retention_entity_measure_unique" UNIQUE("entity_id","measure"),
	CONSTRAINT "evidence_retention_measure_allowed" CHECK ("evidence_retention"."measure" in ('R1', 'R2')),
	CONSTRAINT "evidence_retention_months_range" CHECK ("evidence_retention"."retention_months" between 1 and 1200)
);
--> statement-breakpoint
CREATE TABLE "evidence_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"kind" text NOT NULL,
	"collected_on" date NOT NULL,
	"expires_on" date NOT NULL,
	"url" text,
	"file_name" text,
	"content_type" text,
	"size_bytes" integer,
	"sha256" text,
	"bytes" "bytea",
	"scan_status" text,
	"scanned_at" timestamp with time zone,
	"scan_signature" text,
	"added_by_user_id" uuid,
	"added_by_name" text NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_by_name" text,
	"reviewed_at" timestamp with time zone,
	"files_deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_versions_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "evidence_versions_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "evidence_versions_evidence_version_unique" UNIQUE("evidence_id","version"),
	CONSTRAINT "evidence_versions_version_positive" CHECK ("evidence_versions"."version" > 0),
	CONSTRAINT "evidence_versions_kind_allowed" CHECK ("evidence_versions"."kind" in ('file', 'link')),
	CONSTRAINT "evidence_versions_scan_status_allowed" CHECK ("evidence_versions"."scan_status" in ('pending', 'clean', 'infected')),
	CONSTRAINT "evidence_versions_content_type_allowed" CHECK ("evidence_versions"."content_type" in ('application/pdf', 'image/png', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'text/plain')),
	CONSTRAINT "evidence_versions_expires_after_collected" CHECK ("evidence_versions"."expires_on" > "evidence_versions"."collected_on"),
	CONSTRAINT "evidence_versions_link_has_url" CHECK (("evidence_versions"."kind" = 'link') = ("evidence_versions"."url" is not null)),
	CONSTRAINT "evidence_versions_file_has_details" CHECK ("evidence_versions"."kind" <> 'file' or num_nonnulls("evidence_versions"."file_name", "evidence_versions"."content_type", "evidence_versions"."size_bytes", "evidence_versions"."sha256", "evidence_versions"."scan_status") = 5),
	CONSTRAINT "evidence_versions_sha256_hex" CHECK ("evidence_versions"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "evidence_versions_size" CHECK ("evidence_versions"."size_bytes" between 1 and 4194304 and octet_length("evidence_versions"."bytes") <= 4194304)
);
--> statement-breakpoint
CREATE TABLE "finding_controls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"finding_id" uuid NOT NULL,
	"control_ref" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_controls_finding_ref_unique" UNIQUE("finding_id","control_ref")
);
--> statement-breakpoint
CREATE TABLE "finding_retests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"finding_id" uuid NOT NULL,
	"result" text NOT NULL,
	"tested_on" date NOT NULL,
	"note" text,
	"evidence_id" uuid,
	"recorded_by_user_id" uuid,
	"recorded_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_retests_result_allowed" CHECK ("finding_retests"."result" in ('pass', 'fail'))
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"title" text NOT NULL,
	"severity" text NOT NULL,
	"source" text NOT NULL,
	"action" text,
	"owner_user_id" uuid,
	"due_on" date,
	"status" text DEFAULT 'open' NOT NULL,
	"closure_rationale" text,
	"rationale_by_user_id" uuid,
	"rationale_by_name" text,
	"rationale_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_by_user_id" uuid,
	"closed_by_name" text,
	"closure_basis" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "findings_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "findings_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "findings_title_not_blank" CHECK (btrim("findings"."title") <> ''),
	CONSTRAINT "findings_severity_allowed" CHECK ("findings"."severity" in ('low', 'medium', 'high', 'critical')),
	CONSTRAINT "findings_status_allowed" CHECK ("findings"."status" in ('open', 'closed')),
	CONSTRAINT "findings_closure_basis_allowed" CHECK ("findings"."closure_basis" in ('retest', 'rationale')),
	CONSTRAINT "findings_closed_has_basis" CHECK (("findings"."status" = 'closed') = ("findings"."closure_basis" is not null and "findings"."closed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "entity_assets" ADD CONSTRAINT "entity_assets_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id");--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_asset_fk" FOREIGN KEY ("asset_id","entity_id","workspace_id") REFERENCES "public"."entity_assets"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_controls" ADD CONSTRAINT "evidence_controls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_controls" ADD CONSTRAINT "evidence_controls_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_download_links" ADD CONSTRAINT "evidence_download_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_download_links" ADD CONSTRAINT "evidence_download_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_download_links" ADD CONSTRAINT "evidence_download_links_version_fk" FOREIGN KEY ("version_id","entity_id","workspace_id") REFERENCES "public"."evidence_versions"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_legal_hold_by_user_id_users_id_fk" FOREIGN KEY ("legal_hold_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_measures" ADD CONSTRAINT "evidence_measures_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_measures" ADD CONSTRAINT "evidence_measures_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_retention" ADD CONSTRAINT "evidence_retention_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_retention" ADD CONSTRAINT "evidence_retention_set_by_user_id_users_id_fk" FOREIGN KEY ("set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_retention" ADD CONSTRAINT "evidence_retention_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_versions" ADD CONSTRAINT "evidence_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_versions" ADD CONSTRAINT "evidence_versions_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_versions" ADD CONSTRAINT "evidence_versions_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_versions" ADD CONSTRAINT "evidence_versions_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_controls" ADD CONSTRAINT "finding_controls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_controls" ADD CONSTRAINT "finding_controls_finding_fk" FOREIGN KEY ("finding_id","entity_id","workspace_id") REFERENCES "public"."findings"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_retests" ADD CONSTRAINT "finding_retests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_retests" ADD CONSTRAINT "finding_retests_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_retests" ADD CONSTRAINT "finding_retests_finding_fk" FOREIGN KEY ("finding_id","entity_id","workspace_id") REFERENCES "public"."findings"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_retests" ADD CONSTRAINT "finding_retests_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_rationale_by_user_id_users_id_fk" FOREIGN KEY ("rationale_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evidence_controls_entity_ref_idx" ON "evidence_controls" USING btree ("entity_id","control_ref");--> statement-breakpoint
CREATE INDEX "evidence_items_entity_idx" ON "evidence_items" USING btree ("workspace_id","entity_id");--> statement-breakpoint
CREATE INDEX "finding_controls_entity_ref_idx" ON "finding_controls" USING btree ("entity_id","control_ref");--> statement-breakpoint
CREATE INDEX "finding_retests_finding_idx" ON "finding_retests" USING btree ("finding_id");--> statement-breakpoint
CREATE INDEX "findings_entity_idx" ON "findings" USING btree ("workspace_id","entity_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification', 'cima_evidence', 'cima_finding'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention'));