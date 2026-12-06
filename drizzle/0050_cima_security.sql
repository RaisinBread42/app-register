CREATE TABLE "security_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"tool" text NOT NULL,
	"reference" text NOT NULL,
	"scope" text NOT NULL,
	"performed_on" date NOT NULL,
	"result" text NOT NULL,
	"severity" text,
	"remediation" text,
	"finding_id" uuid,
	"is_retest" boolean DEFAULT false NOT NULL,
	"imported_by_user_id" uuid,
	"imported_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "security_results_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "security_results_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "security_results_result_allowed" CHECK ("security_results"."result" in ('pass', 'fail')),
	CONSTRAINT "security_results_severity_allowed" CHECK ("security_results"."severity" in ('low', 'medium', 'high', 'critical')),
	CONSTRAINT "security_results_fail_has_severity" CHECK ("security_results"."result" <> 'fail' or "security_results"."severity" is not null),
	CONSTRAINT "security_results_text_not_blank" CHECK (btrim("security_results"."tool") <> '' and btrim("security_results"."reference") <> '' and btrim("security_results"."scope") <> '')
);
--> statement-breakpoint
CREATE TABLE "security_task_evidence" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "security_task_evidence_task_evidence_unique" UNIQUE("task_id","evidence_id")
);
--> statement-breakpoint
CREATE TABLE "security_tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"area" text NOT NULL,
	"cadence_months" integer NOT NULL,
	"cadence_basis" text NOT NULL,
	"cadence_in_force_months" integer NOT NULL,
	"cadence_set_by_user_id" uuid,
	"cadence_set_by_name" text,
	"cadence_approved_by_user_id" uuid,
	"cadence_approved_by_name" text,
	"cadence_approved_at" timestamp with time zone,
	"owner_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "security_tasks_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "security_tasks_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "security_tasks_entity_area_unique" UNIQUE("entity_id","area"),
	CONSTRAINT "security_tasks_area_allowed" CHECK ("security_tasks"."area" in ('access_review', 'privileged_access', 'configuration_baseline', 'logging_monitoring', 'patching', 'change_control', 'secure_development', 'vulnerability_assessment', 'penetration_test', 'network_security', 'encryption', 'training', 'data_protection')),
	CONSTRAINT "security_tasks_cadence_basis_allowed" CHECK ("security_tasks"."cadence_basis" in ('clause', 'policy')),
	CONSTRAINT "security_tasks_cadence_months_range" CHECK ("security_tasks"."cadence_months" between 1 and 60),
	CONSTRAINT "security_tasks_cadence_in_force_months_range" CHECK ("security_tasks"."cadence_in_force_months" between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_counts_only_for_import";--> statement-breakpoint
ALTER TABLE "security_results" ADD CONSTRAINT "security_results_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_results" ADD CONSTRAINT "security_results_imported_by_user_id_users_id_fk" FOREIGN KEY ("imported_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_results" ADD CONSTRAINT "security_results_task_fk" FOREIGN KEY ("task_id","entity_id","workspace_id") REFERENCES "public"."security_tasks"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_results" ADD CONSTRAINT "security_results_finding_fk" FOREIGN KEY ("finding_id","entity_id","workspace_id") REFERENCES "public"."findings"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_task_evidence" ADD CONSTRAINT "security_task_evidence_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_task_evidence" ADD CONSTRAINT "security_task_evidence_task_fk" FOREIGN KEY ("task_id","entity_id","workspace_id") REFERENCES "public"."security_tasks"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_task_evidence" ADD CONSTRAINT "security_task_evidence_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_tasks" ADD CONSTRAINT "security_tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_tasks" ADD CONSTRAINT "security_tasks_cadence_set_by_user_id_users_id_fk" FOREIGN KEY ("cadence_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_tasks" ADD CONSTRAINT "security_tasks_cadence_approved_by_user_id_users_id_fk" FOREIGN KEY ("cadence_approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_tasks" ADD CONSTRAINT "security_tasks_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_tasks" ADD CONSTRAINT "security_tasks_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "security_results_once" ON "security_results" USING btree ("task_id",lower("tool"),lower("reference"),"performed_on","result");--> statement-breakpoint
CREATE INDEX "security_results_task_idx" ON "security_results" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "security_tasks_entity_idx" ON "security_tasks" USING btree ("workspace_id","entity_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed', 'cima.risk_added', 'cima.risk_changed', 'cima.risk_approved', 'cima.risk_policy_changed', 'cima.due_diligence_recorded', 'cima.due_diligence_reviewed', 'cima.dd_exception_requested', 'cima.dd_exception_approved', 'cima.agreement_added', 'cima.agreement_changed', 'cima.agreement_version_added', 'cima.clause_recorded', 'cima.clause_approved', 'cima.obligation_added', 'cima.obligation_changed', 'cima.obligation_met', 'cima.contract_reminders_changed', 'cima.security_tasks_set_up', 'cima.security_task_changed', 'cima.security_cadence_approved', 'cima.security_results_imported', 'cima.continuity_plan_added', 'cima.continuity_plan_changed', 'cima.continuity_provider_changed', 'cima.exercise_scheduled', 'cima.exercise_recorded', 'cima.exit_task_added', 'cima.exit_task_completed'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification', 'cima_evidence', 'cima_finding', 'cima_risk', 'cima_agreement', 'agreement_clause', 'agreement_obligation', 'cima_security_task', 'continuity_plan', 'recovery_exercise', 'exit_task'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention', 'cima_risk', 'cima_risk_policy', 'cima_agreement', 'contract_reminders', 'cima_security_task', 'cima_security_tasks', 'cima_security_import', 'continuity_plan', 'recovery_exercise', 'exit_task'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_counts_only_for_import" CHECK (num_nonnulls("idempotency_keys"."count_added", "idempotency_keys"."count_updated", "idempotency_keys"."count_unchanged", "idempotency_keys"."count_removed") = case when "idempotency_keys"."resource_kind" in ('dependency_import', 'app_import', 'access_import', 'discovery_add', 'cima_security_import') then 4 else 0 end);