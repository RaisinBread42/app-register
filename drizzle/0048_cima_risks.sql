CREATE TABLE "cima_due_diligence_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"arrangement_id" uuid NOT NULL,
	"area" text NOT NULL,
	"result" text NOT NULL,
	"notes" text,
	"checked_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_due_diligence_checks_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_due_diligence_checks_arrangement_area_unique" UNIQUE("arrangement_id","area"),
	CONSTRAINT "cima_due_diligence_checks_area_allowed" CHECK ("cima_due_diligence_checks"."area" in ('capability', 'financial_viability', 'security', 'independent_assurance', 'jurisdictions', 'subcontractors', 'data_isolation', 'recovery', 'exit')),
	CONSTRAINT "cima_due_diligence_checks_result_allowed" CHECK ("cima_due_diligence_checks"."result" in ('satisfactory', 'concern', 'not_applicable')),
	CONSTRAINT "cima_due_diligence_checks_note_when_needed" CHECK ("cima_due_diligence_checks"."result" not in ('concern', 'not_applicable') or btrim(coalesce("cima_due_diligence_checks"."notes", '')) <> '')
);
--> statement-breakpoint
CREATE TABLE "cima_due_diligence_exceptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"arrangement_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"expires_on" date NOT NULL,
	"requested_by_user_id" uuid,
	"requested_by_name" text NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"approved_by_user_id" uuid,
	"approved_by_name" text,
	"approved_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_due_diligence_exceptions_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_due_diligence_exceptions_reason_not_blank" CHECK (btrim("cima_due_diligence_exceptions"."reason") <> ''),
	CONSTRAINT "cima_due_diligence_exceptions_approval_complete" CHECK (("cima_due_diligence_exceptions"."approved_at" is null) = ("cima_due_diligence_exceptions"."approved_by_name" is null))
);
--> statement-breakpoint
CREATE TABLE "cima_exception_gaps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"exception_id" uuid NOT NULL,
	"gap" text NOT NULL,
	CONSTRAINT "cima_exception_gaps_exception_gap_unique" UNIQUE("exception_id","gap"),
	CONSTRAINT "cima_exception_gaps_gap_allowed" CHECK ("cima_exception_gaps"."gap" in ('due_diligence_missing', 'due_diligence_overdue'))
);
--> statement-breakpoint
CREATE TABLE "cima_risk_assessors" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"risk_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_risk_assessors_risk_user_unique" UNIQUE("risk_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "cima_risk_policies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"tolerance" integer,
	"tolerance_approved_on" date,
	"tolerance_approval" text,
	"review_months" integer DEFAULT 12 NOT NULL,
	"high_risk_review_months" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_risk_policies_entity_unique" UNIQUE("entity_id"),
	CONSTRAINT "cima_risk_policies_tolerance_range" CHECK ("cima_risk_policies"."tolerance" between 1 and 25),
	CONSTRAINT "cima_risk_policies_tolerance_approved" CHECK (("cima_risk_policies"."tolerance" is null) = ("cima_risk_policies"."tolerance_approved_on" is null) and ("cima_risk_policies"."tolerance" is null) = ("cima_risk_policies"."tolerance_approval" is null)),
	CONSTRAINT "cima_risk_policies_review_months_range" CHECK ("cima_risk_policies"."review_months" between 1 and 36),
	CONSTRAINT "cima_risk_policies_high_risk_months_shorter" CHECK ("cima_risk_policies"."high_risk_review_months" between 1 and "cima_risk_policies"."review_months")
);
--> statement-breakpoint
CREATE TABLE "cima_risks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"title" text NOT NULL,
	"inherent_likelihood" integer,
	"inherent_impact" integer,
	"residual_likelihood" integer,
	"residual_impact" integer,
	"rationale" text,
	"controls" text,
	"treatment" text,
	"owner_id" uuid,
	"review_on" date,
	"assessed_by_user_id" uuid,
	"approved_by_user_id" uuid,
	"approved_by_name" text,
	"approved_at" timestamp with time zone,
	"approved_review_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_risks_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_risks_title_not_blank" CHECK (btrim("cima_risks"."title") <> ''),
	CONSTRAINT "cima_risks_inherent_likelihood_range" CHECK ("cima_risks"."inherent_likelihood" between 1 and 5),
	CONSTRAINT "cima_risks_inherent_impact_range" CHECK ("cima_risks"."inherent_impact" between 1 and 5),
	CONSTRAINT "cima_risks_residual_likelihood_range" CHECK ("cima_risks"."residual_likelihood" between 1 and 5),
	CONSTRAINT "cima_risks_residual_impact_range" CHECK ("cima_risks"."residual_impact" between 1 and 5),
	CONSTRAINT "cima_risks_treatment_allowed" CHECK ("cima_risks"."treatment" in ('mitigate', 'accept', 'transfer', 'avoid')),
	CONSTRAINT "cima_risks_approval_complete" CHECK (("cima_risks"."approved_at" is null) = ("cima_risks"."approved_by_name" is null))
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "cima_due_diligence_checks" ADD CONSTRAINT "cima_due_diligence_checks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_due_diligence_checks" ADD CONSTRAINT "cima_due_diligence_checks_arrangement_fk" FOREIGN KEY ("arrangement_id","entity_id","workspace_id") REFERENCES "public"."cima_arrangements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_due_diligence_exceptions" ADD CONSTRAINT "cima_due_diligence_exceptions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_due_diligence_exceptions" ADD CONSTRAINT "cima_due_diligence_exceptions_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_due_diligence_exceptions" ADD CONSTRAINT "cima_due_diligence_exceptions_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_due_diligence_exceptions" ADD CONSTRAINT "cima_due_diligence_exceptions_arrangement_fk" FOREIGN KEY ("arrangement_id","entity_id","workspace_id") REFERENCES "public"."cima_arrangements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_exception_gaps" ADD CONSTRAINT "cima_exception_gaps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_exception_gaps" ADD CONSTRAINT "cima_exception_gaps_exception_fk" FOREIGN KEY ("exception_id","entity_id","workspace_id") REFERENCES "public"."cima_due_diligence_exceptions"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risk_assessors" ADD CONSTRAINT "cima_risk_assessors_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risk_assessors" ADD CONSTRAINT "cima_risk_assessors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risk_assessors" ADD CONSTRAINT "cima_risk_assessors_risk_fk" FOREIGN KEY ("risk_id","entity_id","workspace_id") REFERENCES "public"."cima_risks"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risk_policies" ADD CONSTRAINT "cima_risk_policies_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risk_policies" ADD CONSTRAINT "cima_risk_policies_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risks" ADD CONSTRAINT "cima_risks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risks" ADD CONSTRAINT "cima_risks_assessed_by_user_id_users_id_fk" FOREIGN KEY ("assessed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risks" ADD CONSTRAINT "cima_risks_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risks" ADD CONSTRAINT "cima_risks_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_risks" ADD CONSTRAINT "cima_risks_owner_fk" FOREIGN KEY ("owner_id","workspace_id") REFERENCES "public"."people"("id","workspace_id") ON DELETE SET NULL ("owner_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cima_due_diligence_exceptions_arrangement_idx" ON "cima_due_diligence_exceptions" USING btree ("arrangement_id");--> statement-breakpoint
CREATE INDEX "cima_risks_entity_idx" ON "cima_risks" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "cima_risks_owner_idx" ON "cima_risks" USING btree ("owner_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed', 'cima.risk_added', 'cima.risk_changed', 'cima.risk_approved', 'cima.risk_policy_changed', 'cima.due_diligence_recorded', 'cima.due_diligence_reviewed', 'cima.dd_exception_requested', 'cima.dd_exception_approved', 'cima.agreement_added', 'cima.agreement_changed', 'cima.agreement_version_added', 'cima.clause_recorded', 'cima.clause_approved', 'cima.obligation_added', 'cima.obligation_changed', 'cima.obligation_met', 'cima.contract_reminders_changed'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification', 'cima_evidence', 'cima_finding', 'cima_risk', 'cima_agreement', 'agreement_clause', 'agreement_obligation'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention', 'cima_risk', 'cima_risk_policy', 'cima_agreement', 'contract_reminders'));