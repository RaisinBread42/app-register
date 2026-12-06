CREATE TABLE "cima_agreement_arrangements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"arrangement_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_agreement_arrangements_unique" UNIQUE("agreement_id","arrangement_id")
);
--> statement-breakpoint
CREATE TABLE "cima_agreement_clauses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"clause" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"page_reference" text,
	"evidence" text,
	"source" text,
	"recorded_by" text,
	"recorded_by_user_id" uuid,
	"recorded_at" timestamp with time zone,
	"approved_by" text,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_agreement_clauses_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_agreement_clauses_version_clause_unique" UNIQUE("version_id","clause"),
	CONSTRAINT "cima_agreement_clauses_clause_allowed" CHECK ("cima_agreement_clauses"."clause" in ('service_levels', 'security', 'privacy', 'audit_and_regulator_access', 'incident_notification', 'subcontracting', 'continuity', 'backup', 'exit_and_data_return')),
	CONSTRAINT "cima_agreement_clauses_status_allowed" CHECK ("cima_agreement_clauses"."status" in ('present', 'missing', 'not_applicable', 'pending')),
	CONSTRAINT "cima_agreement_clauses_source_allowed" CHECK ("cima_agreement_clauses"."source" in ('person', 'ai'))
);
--> statement-breakpoint
CREATE TABLE "cima_agreement_obligations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"description" text NOT NULL,
	"owner_id" uuid,
	"due_on" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"met_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_agreement_obligations_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_agreement_obligations_description_not_blank" CHECK (btrim("cima_agreement_obligations"."description") <> ''),
	CONSTRAINT "cima_agreement_obligations_status_allowed" CHECK ("cima_agreement_obligations"."status" in ('open', 'met')),
	CONSTRAINT "cima_agreement_obligations_met_has_date" CHECK (("cima_agreement_obligations"."status" = 'met') = ("cima_agreement_obligations"."met_on" is not null))
);
--> statement-breakpoint
CREATE TABLE "cima_agreement_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "cima_agreement_versions_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"reference" text,
	"starts_on" date,
	"ends_on" date,
	"renewal_type" text,
	"notice_period_days" integer,
	"currency" text,
	"annual_cost_cents" bigint,
	"created_by" text NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_agreement_versions_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_agreement_versions_renewal_type_allowed" CHECK ("cima_agreement_versions"."renewal_type" in ('automatic', 'by_agreement', 'none')),
	CONSTRAINT "cima_agreement_versions_notice_period_range" CHECK ("cima_agreement_versions"."notice_period_days" between 0 and 3650),
	CONSTRAINT "cima_agreement_versions_currency_code" CHECK ("cima_agreement_versions"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "cima_agreement_versions_cost_not_negative" CHECK ("cima_agreement_versions"."annual_cost_cents" >= 0),
	CONSTRAINT "cima_agreement_versions_end_after_start" CHECK ("cima_agreement_versions"."ends_on" >= "cima_agreement_versions"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "cima_agreements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"title" text NOT NULL,
	"owner_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_agreements_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_agreements_title_not_blank" CHECK (btrim("cima_agreements"."title") <> '')
);
--> statement-breakpoint
CREATE TABLE "cima_contract_reminder_offsets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"offset_days" integer NOT NULL,
	CONSTRAINT "cima_contract_reminder_offsets_unique" UNIQUE("entity_id","offset_days"),
	CONSTRAINT "cima_contract_reminder_offsets_range" CHECK ("cima_contract_reminder_offsets"."offset_days" between 1 and 365)
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "cima_agreement_arrangements" ADD CONSTRAINT "cima_agreement_arrangements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_arrangements" ADD CONSTRAINT "cima_agreement_arrangements_agreement_fk" FOREIGN KEY ("agreement_id","entity_id","workspace_id") REFERENCES "public"."cima_agreements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_arrangements" ADD CONSTRAINT "cima_agreement_arrangements_arrangement_fk" FOREIGN KEY ("arrangement_id","entity_id","workspace_id") REFERENCES "public"."cima_arrangements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_clauses" ADD CONSTRAINT "cima_agreement_clauses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_clauses" ADD CONSTRAINT "cima_agreement_clauses_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_clauses" ADD CONSTRAINT "cima_agreement_clauses_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_clauses" ADD CONSTRAINT "cima_agreement_clauses_version_fk" FOREIGN KEY ("version_id","entity_id","workspace_id") REFERENCES "public"."cima_agreement_versions"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_obligations" ADD CONSTRAINT "cima_agreement_obligations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_obligations" ADD CONSTRAINT "cima_agreement_obligations_agreement_fk" FOREIGN KEY ("agreement_id","entity_id","workspace_id") REFERENCES "public"."cima_agreements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_obligations" ADD CONSTRAINT "cima_agreement_obligations_owner_fk" FOREIGN KEY ("owner_id","workspace_id") REFERENCES "public"."people"("id","workspace_id") ON DELETE SET NULL ("owner_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_versions" ADD CONSTRAINT "cima_agreement_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_versions" ADD CONSTRAINT "cima_agreement_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreement_versions" ADD CONSTRAINT "cima_agreement_versions_agreement_fk" FOREIGN KEY ("agreement_id","entity_id","workspace_id") REFERENCES "public"."cima_agreements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreements" ADD CONSTRAINT "cima_agreements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreements" ADD CONSTRAINT "cima_agreements_provider_fk" FOREIGN KEY ("provider_id","entity_id","workspace_id") REFERENCES "public"."cima_providers"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_agreements" ADD CONSTRAINT "cima_agreements_owner_fk" FOREIGN KEY ("owner_id","workspace_id") REFERENCES "public"."people"("id","workspace_id") ON DELETE SET NULL ("owner_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_contract_reminder_offsets" ADD CONSTRAINT "cima_contract_reminder_offsets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_contract_reminder_offsets" ADD CONSTRAINT "cima_contract_reminder_offsets_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cima_agreement_arrangements_arrangement_idx" ON "cima_agreement_arrangements" USING btree ("arrangement_id");--> statement-breakpoint
CREATE INDEX "cima_agreement_obligations_agreement_idx" ON "cima_agreement_obligations" USING btree ("agreement_id");--> statement-breakpoint
CREATE INDEX "cima_agreement_obligations_owner_idx" ON "cima_agreement_obligations" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "cima_agreement_versions_agreement_idx" ON "cima_agreement_versions" USING btree ("agreement_id","seq");--> statement-breakpoint
CREATE INDEX "cima_agreements_entity_idx" ON "cima_agreements" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "cima_agreements_provider_idx" ON "cima_agreements" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "cima_agreements_owner_idx" ON "cima_agreements" USING btree ("owner_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed', 'cima.agreement_added', 'cima.agreement_changed', 'cima.agreement_version_added', 'cima.clause_recorded', 'cima.clause_approved', 'cima.obligation_added', 'cima.obligation_changed', 'cima.obligation_met', 'cima.contract_reminders_changed'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification', 'cima_evidence', 'cima_finding', 'cima_agreement', 'agreement_clause', 'agreement_obligation'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention', 'cima_agreement', 'contract_reminders'));