CREATE TABLE "continuity_plan_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "continuity_plan_assets_plan_asset_unique" UNIQUE("plan_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "continuity_plan_providers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"alternative" text,
	"recovery_evidence_id" uuid,
	"exit_plan_evidence_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "continuity_plan_providers_plan_provider_unique" UNIQUE("plan_id","provider_id")
);
--> statement-breakpoint
CREATE TABLE "continuity_plans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"title" text NOT NULL,
	"scope" text,
	"owner_user_id" uuid,
	"plan_evidence_id" uuid,
	"backups" text,
	"backup_evidence_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "continuity_plans_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "continuity_plans_title_not_blank" CHECK (btrim("continuity_plans"."title") <> '')
);
--> statement-breakpoint
CREATE TABLE "exit_tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"arrangement_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"due_on" date,
	"status" text DEFAULT 'open' NOT NULL,
	"disposal_method" text,
	"evidence_id" uuid,
	"done_on" date,
	"done_by_user_id" uuid,
	"done_by_name" text,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exit_tasks_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "exit_tasks_title_not_blank" CHECK (btrim("exit_tasks"."title") <> ''),
	CONSTRAINT "exit_tasks_kind_allowed" CHECK ("exit_tasks"."kind" in ('exit_step', 'data_disposal')),
	CONSTRAINT "exit_tasks_status_allowed" CHECK ("exit_tasks"."status" in ('open', 'done')),
	CONSTRAINT "exit_tasks_disposal_method_allowed" CHECK ("exit_tasks"."disposal_method" in ('returned', 'destroyed')),
	CONSTRAINT "exit_tasks_done_whole" CHECK (("exit_tasks"."status" = 'done') = (num_nonnulls("exit_tasks"."done_on", "exit_tasks"."done_by_name", "exit_tasks"."done_at") = 3)),
	CONSTRAINT "exit_tasks_disposal_only_for_data" CHECK ("exit_tasks"."disposal_method" is null or "exit_tasks"."kind" = 'data_disposal'),
	CONSTRAINT "exit_tasks_disposal_done_has_evidence" CHECK ("exit_tasks"."status" <> 'done' or "exit_tasks"."kind" <> 'data_disposal' or num_nonnulls("exit_tasks"."disposal_method", "exit_tasks"."evidence_id") = 2)
);
--> statement-breakpoint
CREATE TABLE "recovery_exercises" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"title" text NOT NULL,
	"scheduled_on" date NOT NULL,
	"performed_on" date,
	"is_recovered" boolean,
	"recovery_minutes" integer,
	"data_loss_minutes" integer,
	"target_rto_hours" integer,
	"target_rpo_hours" integer,
	"result" text,
	"exceptions" text,
	"follow_up" text,
	"evidence_id" uuid,
	"recorded_by_user_id" uuid,
	"recorded_by_name" text,
	"recorded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recovery_exercises_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "recovery_exercises_title_not_blank" CHECK (btrim("recovery_exercises"."title") <> ''),
	CONSTRAINT "recovery_exercises_result_allowed" CHECK ("recovery_exercises"."result" in ('pass', 'fail', 'unknown')),
	CONSTRAINT "recovery_exercises_recovery_range" CHECK ("recovery_exercises"."recovery_minutes" between 0 and 525600),
	CONSTRAINT "recovery_exercises_data_loss_range" CHECK ("recovery_exercises"."data_loss_minutes" between 0 and 525600),
	CONSTRAINT "recovery_exercises_recorded_whole" CHECK (num_nonnulls("recovery_exercises"."recorded_at", "recovery_exercises"."recorded_by_name", "recovery_exercises"."performed_on", "recovery_exercises"."is_recovered", "recovery_exercises"."result") in (0, 5))
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "continuity_plan_assets" ADD CONSTRAINT "continuity_plan_assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plan_assets" ADD CONSTRAINT "continuity_plan_assets_plan_fk" FOREIGN KEY ("plan_id","entity_id","workspace_id") REFERENCES "public"."continuity_plans"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plan_assets" ADD CONSTRAINT "continuity_plan_assets_asset_fk" FOREIGN KEY ("asset_id","entity_id","workspace_id") REFERENCES "public"."entity_assets"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plan_providers" ADD CONSTRAINT "continuity_plan_providers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plan_providers" ADD CONSTRAINT "continuity_plan_providers_plan_fk" FOREIGN KEY ("plan_id","entity_id","workspace_id") REFERENCES "public"."continuity_plans"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plan_providers" ADD CONSTRAINT "continuity_plan_providers_provider_fk" FOREIGN KEY ("provider_id","entity_id","workspace_id") REFERENCES "public"."cima_providers"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plan_providers" ADD CONSTRAINT "continuity_plan_providers_recovery_evidence_fk" FOREIGN KEY ("recovery_evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plan_providers" ADD CONSTRAINT "continuity_plan_providers_exit_plan_evidence_fk" FOREIGN KEY ("exit_plan_evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plans" ADD CONSTRAINT "continuity_plans_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plans" ADD CONSTRAINT "continuity_plans_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plans" ADD CONSTRAINT "continuity_plans_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plans" ADD CONSTRAINT "continuity_plans_plan_evidence_fk" FOREIGN KEY ("plan_evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "continuity_plans" ADD CONSTRAINT "continuity_plans_backup_evidence_fk" FOREIGN KEY ("backup_evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_tasks" ADD CONSTRAINT "exit_tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_tasks" ADD CONSTRAINT "exit_tasks_done_by_user_id_users_id_fk" FOREIGN KEY ("done_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_tasks" ADD CONSTRAINT "exit_tasks_arrangement_fk" FOREIGN KEY ("arrangement_id","entity_id","workspace_id") REFERENCES "public"."cima_arrangements"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_tasks" ADD CONSTRAINT "exit_tasks_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_exercises" ADD CONSTRAINT "recovery_exercises_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_exercises" ADD CONSTRAINT "recovery_exercises_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_exercises" ADD CONSTRAINT "recovery_exercises_plan_fk" FOREIGN KEY ("plan_id","entity_id","workspace_id") REFERENCES "public"."continuity_plans"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_exercises" ADD CONSTRAINT "recovery_exercises_asset_fk" FOREIGN KEY ("asset_id","entity_id","workspace_id") REFERENCES "public"."entity_assets"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_exercises" ADD CONSTRAINT "recovery_exercises_evidence_fk" FOREIGN KEY ("evidence_id","entity_id","workspace_id") REFERENCES "public"."evidence_items"("id","entity_id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "continuity_plans_entity_idx" ON "continuity_plans" USING btree ("workspace_id","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "exit_tasks_one_data_disposal" ON "exit_tasks" USING btree ("arrangement_id") WHERE "exit_tasks"."kind" = 'data_disposal';--> statement-breakpoint
CREATE INDEX "exit_tasks_entity_idx" ON "exit_tasks" USING btree ("workspace_id","entity_id");--> statement-breakpoint
CREATE INDEX "recovery_exercises_plan_idx" ON "recovery_exercises" USING btree ("plan_id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed', 'cima.risk_added', 'cima.risk_changed', 'cima.risk_approved', 'cima.risk_policy_changed', 'cima.due_diligence_recorded', 'cima.due_diligence_reviewed', 'cima.dd_exception_requested', 'cima.dd_exception_approved', 'cima.agreement_added', 'cima.agreement_changed', 'cima.agreement_version_added', 'cima.clause_recorded', 'cima.clause_approved', 'cima.obligation_added', 'cima.obligation_changed', 'cima.obligation_met', 'cima.contract_reminders_changed', 'cima.continuity_plan_added', 'cima.continuity_plan_changed', 'cima.continuity_provider_changed', 'cima.exercise_scheduled', 'cima.exercise_recorded', 'cima.exit_task_added', 'cima.exit_task_completed'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification', 'cima_evidence', 'cima_finding', 'cima_risk', 'cima_agreement', 'agreement_clause', 'agreement_obligation', 'continuity_plan', 'recovery_exercise', 'exit_task'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention', 'cima_risk', 'cima_risk_policy', 'cima_agreement', 'contract_reminders', 'continuity_plan', 'recovery_exercise', 'exit_task'));