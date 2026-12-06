CREATE TABLE "cima_assessment_attestations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"control_ref" text NOT NULL,
	"result" text NOT NULL,
	"note" text,
	"evidence_state" text DEFAULT 'missing' NOT NULL,
	"is_evidence_reviewed" boolean DEFAULT false NOT NULL,
	"needs_reattest" boolean DEFAULT false NOT NULL,
	"attested_by_user_id" uuid,
	"attested_by_name" text NOT NULL,
	"attested_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_assessment_attestations_assessment_ref_unique" UNIQUE("assessment_id","control_ref"),
	CONSTRAINT "cima_assessment_attestations_result_allowed" CHECK ("cima_assessment_attestations"."result" in ('satisfied', 'partially_satisfied', 'not_satisfied')),
	CONSTRAINT "cima_assessment_attestations_evidence_state_allowed" CHECK ("cima_assessment_attestations"."evidence_state" in ('missing', 'stale', 'current'))
);
--> statement-breakpoint
CREATE TABLE "cima_assessment_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_assessment_documents_unique" UNIQUE("assessment_id","evidence_id","purpose"),
	CONSTRAINT "cima_assessment_documents_purpose_allowed" CHECK ("cima_assessment_documents"."purpose" in ('policy_document', 'risk_appetite', 'independent_assurance', 'external_assessment'))
);
--> statement-breakpoint
CREATE TABLE "cima_assessment_participants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"part" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_assessment_participants_unique" UNIQUE("assessment_id","user_id","part"),
	CONSTRAINT "cima_assessment_participants_part_allowed" CHECK ("cima_assessment_participants"."part" in ('started', 'changed', 'attested', 'submitted'))
);
--> statement-breakpoint
CREATE TABLE "cima_assessment_personnel" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"user_id" uuid,
	"responsibility" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_assessment_personnel_assessment_user_unique" UNIQUE("assessment_id","user_id"),
	CONSTRAINT "cima_assessment_personnel_responsibility_not_blank" CHECK (btrim("cima_assessment_personnel"."responsibility") <> '')
);
--> statement-breakpoint
CREATE TABLE "cima_assessment_schedules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"first_due_on" date NOT NULL,
	"requires_independence" boolean DEFAULT true NOT NULL,
	"has_monthly_board_pack" boolean DEFAULT true NOT NULL,
	"held_due_on" date,
	"approved_by_user_id" uuid,
	"approved_by_name" text NOT NULL,
	"approved_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_assessment_schedules_entity_unique" UNIQUE("entity_id")
);
--> statement-breakpoint
CREATE TABLE "cima_assessments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"pack_id" uuid NOT NULL,
	"due_on" date NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"requires_independence" boolean DEFAULT true NOT NULL,
	"risk_appetite" text,
	"started_by_user_id" uuid,
	"started_by_name" text NOT NULL,
	"submitted_by_user_id" uuid,
	"submitted_by_name" text,
	"submitted_at" timestamp with time zone,
	"return_note" text,
	"approved_by_user_id" uuid,
	"approved_by_name" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_assessments_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "cima_assessments_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_assessments_entity_due_unique" UNIQUE("entity_id","due_on"),
	CONSTRAINT "cima_assessments_status_allowed" CHECK ("cima_assessments"."status" in ('draft', 'submitted', 'approved')),
	CONSTRAINT "cima_assessments_approved_has_approver" CHECK (("cima_assessments"."status" = 'approved') = ("cima_assessments"."approved_at" is not null and "cima_assessments"."approved_by_name" is not null))
);
--> statement-breakpoint
CREATE TABLE "cima_board_actions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"decision_id" uuid NOT NULL,
	"title" text NOT NULL,
	"owner_user_id" uuid,
	"due_on" date,
	"status" text DEFAULT 'open' NOT NULL,
	"completion_note" text,
	"completed_by_user_id" uuid,
	"completed_by_name" text,
	"completed_at" timestamp with time zone,
	"verified_by_user_id" uuid,
	"verified_by_name" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_board_actions_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "cima_board_actions_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_board_actions_title_not_blank" CHECK (btrim("cima_board_actions"."title") <> ''),
	CONSTRAINT "cima_board_actions_status_allowed" CHECK ("cima_board_actions"."status" in ('open', 'completed', 'verified')),
	CONSTRAINT "cima_board_actions_verified_has_verifier" CHECK (("cima_board_actions"."status" = 'verified') = ("cima_board_actions"."verified_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "cima_board_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"assessment_id" uuid,
	"decided_on" date NOT NULL,
	"title" text NOT NULL,
	"details" text,
	"recorded_by_user_id" uuid,
	"recorded_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_board_decisions_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "cima_board_decisions_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_board_decisions_title_not_blank" CHECK (btrim("cima_board_decisions"."title") <> '')
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "control_packs" ADD CONSTRAINT "control_packs_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id");--> statement-breakpoint
ALTER TABLE "cima_assessment_attestations" ADD CONSTRAINT "cima_assessment_attestations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_attestations" ADD CONSTRAINT "cima_assessment_attestations_attested_by_user_id_users_id_fk" FOREIGN KEY ("attested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_attestations" ADD CONSTRAINT "cima_assessment_attestations_assessment_fk" FOREIGN KEY ("assessment_id","entity_id","workspace_id") REFERENCES "public"."cima_assessments"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_documents" ADD CONSTRAINT "cima_assessment_documents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_documents" ADD CONSTRAINT "cima_assessment_documents_assessment_fk" FOREIGN KEY ("assessment_id","entity_id","workspace_id") REFERENCES "public"."cima_assessments"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_documents" ADD CONSTRAINT "cima_assessment_documents_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_participants" ADD CONSTRAINT "cima_assessment_participants_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_participants" ADD CONSTRAINT "cima_assessment_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_participants" ADD CONSTRAINT "cima_assessment_participants_assessment_fk" FOREIGN KEY ("assessment_id","entity_id","workspace_id") REFERENCES "public"."cima_assessments"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_personnel" ADD CONSTRAINT "cima_assessment_personnel_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_personnel" ADD CONSTRAINT "cima_assessment_personnel_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_personnel" ADD CONSTRAINT "cima_assessment_personnel_assessment_fk" FOREIGN KEY ("assessment_id","entity_id","workspace_id") REFERENCES "public"."cima_assessments"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_schedules" ADD CONSTRAINT "cima_assessment_schedules_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_schedules" ADD CONSTRAINT "cima_assessment_schedules_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessment_schedules" ADD CONSTRAINT "cima_assessment_schedules_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessments" ADD CONSTRAINT "cima_assessments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessments" ADD CONSTRAINT "cima_assessments_started_by_user_id_users_id_fk" FOREIGN KEY ("started_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessments" ADD CONSTRAINT "cima_assessments_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessments" ADD CONSTRAINT "cima_assessments_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessments" ADD CONSTRAINT "cima_assessments_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_assessments" ADD CONSTRAINT "cima_assessments_pack_fk" FOREIGN KEY ("pack_id","entity_id","workspace_id") REFERENCES "public"."control_packs"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_actions" ADD CONSTRAINT "cima_board_actions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_actions" ADD CONSTRAINT "cima_board_actions_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_actions" ADD CONSTRAINT "cima_board_actions_completed_by_user_id_users_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_actions" ADD CONSTRAINT "cima_board_actions_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_actions" ADD CONSTRAINT "cima_board_actions_decision_fk" FOREIGN KEY ("decision_id","entity_id","workspace_id") REFERENCES "public"."cima_board_decisions"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_decisions" ADD CONSTRAINT "cima_board_decisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_decisions" ADD CONSTRAINT "cima_board_decisions_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_decisions" ADD CONSTRAINT "cima_board_decisions_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_board_decisions" ADD CONSTRAINT "cima_board_decisions_assessment_fk" FOREIGN KEY ("assessment_id","entity_id","workspace_id") REFERENCES "public"."cima_assessments"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cima_assessments_one_open" ON "cima_assessments" USING btree ("entity_id") WHERE "cima_assessments"."status" <> 'approved';--> statement-breakpoint
CREATE INDEX "cima_assessments_entity_idx" ON "cima_assessments" USING btree ("workspace_id","entity_id");--> statement-breakpoint
CREATE INDEX "cima_board_actions_entity_idx" ON "cima_board_actions" USING btree ("workspace_id","entity_id");--> statement-breakpoint
CREATE INDEX "cima_board_decisions_entity_idx" ON "cima_board_decisions" USING btree ("workspace_id","entity_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed', 'cima.risk_added', 'cima.risk_changed', 'cima.risk_approved', 'cima.risk_policy_changed', 'cima.due_diligence_recorded', 'cima.due_diligence_reviewed', 'cima.dd_exception_requested', 'cima.dd_exception_approved', 'cima.agreement_added', 'cima.agreement_changed', 'cima.agreement_version_added', 'cima.clause_recorded', 'cima.clause_approved', 'cima.obligation_added', 'cima.obligation_changed', 'cima.obligation_met', 'cima.contract_reminders_changed', 'cima.assessment_schedule_set', 'cima.assessment_started', 'cima.assessment_changed', 'cima.control_attested', 'cima.assessment_submitted', 'cima.assessment_returned', 'cima.assessment_approved', 'cima.board_decision_recorded', 'cima.board_action_added', 'cima.board_action_completed', 'cima.board_action_verified', 'cima.security_tasks_set_up', 'cima.security_task_changed', 'cima.security_cadence_approved', 'cima.security_results_imported', 'cima.continuity_plan_added', 'cima.continuity_plan_changed', 'cima.continuity_provider_changed', 'cima.exercise_scheduled', 'cima.exercise_recorded', 'cima.exit_task_added', 'cima.exit_task_completed'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification', 'cima_evidence', 'cima_finding', 'cima_risk', 'cima_agreement', 'agreement_clause', 'agreement_obligation', 'cima_assessment', 'cima_board_decision', 'cima_board_action', 'cima_security_task', 'continuity_plan', 'recovery_exercise', 'exit_task'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention', 'cima_risk', 'cima_risk_policy', 'cima_agreement', 'contract_reminders', 'cima_assessments', 'cima_security_task', 'cima_security_tasks', 'cima_security_import', 'continuity_plan', 'recovery_exercise', 'exit_task'));