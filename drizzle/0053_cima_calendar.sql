CREATE TABLE "cima_calendar_reminder_offsets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"offset_days" integer NOT NULL,
	CONSTRAINT "cima_calendar_reminder_offsets_unique" UNIQUE("entity_id","offset_days"),
	CONSTRAINT "cima_calendar_reminder_offsets_range" CHECK ("cima_calendar_reminder_offsets"."offset_days" between 1 and 365)
);
--> statement-breakpoint
CREATE TABLE "cima_calendar_reminders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"recipient_user_id" uuid,
	"kind" text NOT NULL,
	"offset_days" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"claimed_at" timestamp with time zone,
	"next_attempt_at" timestamp with time zone,
	"last_error" text,
	"sent_at" timestamp with time zone,
	"provider" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_calendar_reminders_task_recipient_offset_unique" UNIQUE("task_id","recipient_user_id","offset_days"),
	CONSTRAINT "cima_calendar_reminders_kind_allowed" CHECK ("cima_calendar_reminders"."kind" in ('reminder', 'escalation')),
	CONSTRAINT "cima_calendar_reminders_kind_offset" CHECK (("cima_calendar_reminders"."kind" = 'escalation') = ("cima_calendar_reminders"."offset_days" < 0)),
	CONSTRAINT "cima_calendar_reminders_status_allowed" CHECK ("cima_calendar_reminders"."status" in ('pending', 'sending', 'sent', 'failed', 'interrupted', 'skipped')),
	CONSTRAINT "cima_calendar_reminders_error_length" CHECK (char_length("cima_calendar_reminders"."last_error") <= 200),
	CONSTRAINT "cima_calendar_reminders_provider_allowed" CHECK ("cima_calendar_reminders"."provider" in ('sink'))
);
--> statement-breakpoint
CREATE TABLE "cima_calendar_tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"source_kind" text NOT NULL,
	"source_id" uuid NOT NULL,
	"due_on" date NOT NULL,
	"time_zone" text NOT NULL,
	"escalated_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_calendar_tasks_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_calendar_tasks_source_due_unique" UNIQUE("entity_id","source_kind","source_id","due_on"),
	CONSTRAINT "cima_calendar_tasks_kind_allowed" CHECK ("cima_calendar_tasks"."kind" in ('assessment', 'vendor_review', 'contract_notice', 'testing', 'board_reporting', 'remediation')),
	CONSTRAINT "cima_calendar_tasks_source_kind_allowed" CHECK ("cima_calendar_tasks"."source_kind" in ('assessment_schedule', 'board_pack', 'arrangement', 'agreement', 'obligation', 'security_task', 'recovery_exercise', 'finding', 'board_action')),
	CONSTRAINT "cima_calendar_tasks_time_zone_not_blank" CHECK (btrim("cima_calendar_tasks"."time_zone") <> '')
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "cima_calendar_reminder_offsets" ADD CONSTRAINT "cima_calendar_reminder_offsets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_calendar_reminder_offsets" ADD CONSTRAINT "cima_calendar_reminder_offsets_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_calendar_reminders" ADD CONSTRAINT "cima_calendar_reminders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_calendar_reminders" ADD CONSTRAINT "cima_calendar_reminders_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_calendar_reminders" ADD CONSTRAINT "cima_calendar_reminders_task_fk" FOREIGN KEY ("task_id","entity_id","workspace_id") REFERENCES "public"."cima_calendar_tasks"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_calendar_tasks" ADD CONSTRAINT "cima_calendar_tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_calendar_tasks" ADD CONSTRAINT "cima_calendar_tasks_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cima_calendar_reminders_status_idx" ON "cima_calendar_reminders" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "cima_calendar_tasks_open_idx" ON "cima_calendar_tasks" USING btree ("workspace_id","entity_id","closed_at");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed', 'cima.risk_added', 'cima.risk_changed', 'cima.risk_approved', 'cima.risk_policy_changed', 'cima.due_diligence_recorded', 'cima.due_diligence_reviewed', 'cima.dd_exception_requested', 'cima.dd_exception_approved', 'cima.agreement_added', 'cima.agreement_changed', 'cima.agreement_version_added', 'cima.clause_recorded', 'cima.clause_approved', 'cima.obligation_added', 'cima.obligation_changed', 'cima.obligation_met', 'cima.contract_reminders_changed', 'cima.assessment_schedule_set', 'cima.assessment_started', 'cima.assessment_changed', 'cima.control_attested', 'cima.assessment_submitted', 'cima.assessment_returned', 'cima.assessment_approved', 'cima.board_decision_recorded', 'cima.board_action_added', 'cima.board_action_completed', 'cima.board_action_verified', 'cima.security_tasks_set_up', 'cima.security_task_changed', 'cima.security_cadence_approved', 'cima.security_results_imported', 'cima.continuity_plan_added', 'cima.continuity_plan_changed', 'cima.continuity_provider_changed', 'cima.exercise_scheduled', 'cima.exercise_recorded', 'cima.exit_task_added', 'cima.exit_task_completed', 'cima.calendar_reminders_changed', 'cima.calendar_reminder_retried', 'cima.report_snapshot_generated', 'cima.report_snapshot_approved', 'cima.report_exported'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention', 'cima_risk', 'cima_risk_policy', 'cima_agreement', 'contract_reminders', 'cima_assessments', 'cima_security_task', 'cima_security_tasks', 'cima_security_import', 'continuity_plan', 'recovery_exercise', 'exit_task', 'calendar_reminders', 'calendar_delivery', 'cima_report_snapshot'));