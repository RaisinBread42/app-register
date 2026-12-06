CREATE TABLE "cima_report_download_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"snapshot_id" uuid,
	"report_kind" text,
	"format" text NOT NULL,
	"is_redacted" boolean DEFAULT false NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" uuid,
	"key_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_report_download_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "cima_report_download_links_one_holder" CHECK (num_nonnulls("cima_report_download_links"."user_id", "cima_report_download_links"."key_id") = 1),
	CONSTRAINT "cima_report_download_links_kind_allowed" CHECK ("cima_report_download_links"."report_kind" in ('providers', 'assets', 'risks', 'contracts', 'controls', 'board', 'findings', 'continuity', 'incidents')),
	CONSTRAINT "cima_report_download_links_format_allowed" CHECK ("cima_report_download_links"."format" in ('pdf', 'csv', 'zip')),
	CONSTRAINT "cima_report_download_links_bundle_is_zip" CHECK (("cima_report_download_links"."format" = 'zip') = ("cima_report_download_links"."report_kind" is null))
);
--> statement-breakpoint
CREATE TABLE "cima_report_snapshot_evidence" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"evidence_version_id" uuid NOT NULL,
	"is_usable" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_report_snapshot_evidence_version_unique" UNIQUE("snapshot_id","evidence_version_id")
);
--> statement-breakpoint
CREATE TABLE "cima_report_snapshot_files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"report_kind" text NOT NULL,
	"row_count" integer NOT NULL,
	"csv" "bytea" NOT NULL,
	"csv_sha256" text NOT NULL,
	"pdf" "bytea",
	"pdf_sha256" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_report_snapshot_files_kind_unique" UNIQUE("snapshot_id","report_kind"),
	CONSTRAINT "cima_report_snapshot_files_kind_allowed" CHECK ("cima_report_snapshot_files"."report_kind" in ('providers', 'assets', 'risks', 'contracts', 'controls', 'board', 'findings', 'continuity', 'incidents')),
	CONSTRAINT "cima_report_snapshot_files_row_count" CHECK ("cima_report_snapshot_files"."row_count" >= 0),
	CONSTRAINT "cima_report_snapshot_files_csv_sha256_hex" CHECK ("cima_report_snapshot_files"."csv_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "cima_report_snapshot_files_pdf_sha256_hex" CHECK ("cima_report_snapshot_files"."pdf_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "cima_report_snapshot_files_pdf_has_sha256" CHECK (("cima_report_snapshot_files"."pdf" is null) = ("cima_report_snapshot_files"."pdf_sha256" is null))
);
--> statement-breakpoint
CREATE TABLE "cima_report_snapshot_owners" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_report_snapshot_owners_position_unique" UNIQUE("snapshot_id","position")
);
--> statement-breakpoint
CREATE TABLE "cima_report_snapshots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"legal_name" text NOT NULL,
	"as_of" date NOT NULL,
	"pack_id" uuid,
	"pack_version" integer,
	"generated_by_user_id" uuid,
	"generated_by_name" text NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"approved_by_user_id" uuid,
	"approved_by_name" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cima_report_snapshots_id_entity_workspace_unique" UNIQUE("id","entity_id","workspace_id"),
	CONSTRAINT "cima_report_snapshots_pack_has_version" CHECK (("cima_report_snapshots"."pack_id" is null) = ("cima_report_snapshots"."pack_version" is null)),
	CONSTRAINT "cima_report_snapshots_approval_complete" CHECK (num_nonnulls("cima_report_snapshots"."approved_by_name", "cima_report_snapshots"."approved_at") in (0, 2))
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_subject_kind_allowed";--> statement-breakpoint
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_resource_kind_allowed";--> statement-breakpoint
ALTER TABLE "cima_report_download_links" ADD CONSTRAINT "cima_report_download_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_download_links" ADD CONSTRAINT "cima_report_download_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_download_links" ADD CONSTRAINT "cima_report_download_links_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_download_links" ADD CONSTRAINT "cima_report_download_links_snapshot_fk" FOREIGN KEY ("snapshot_id","entity_id","workspace_id") REFERENCES "public"."cima_report_snapshots"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshot_evidence" ADD CONSTRAINT "cima_report_snapshot_evidence_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshot_evidence" ADD CONSTRAINT "cima_report_snapshot_evidence_snapshot_fk" FOREIGN KEY ("snapshot_id","entity_id","workspace_id") REFERENCES "public"."cima_report_snapshots"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshot_evidence" ADD CONSTRAINT "cima_report_snapshot_evidence_version_fk" FOREIGN KEY ("evidence_version_id","entity_id","workspace_id") REFERENCES "public"."evidence_versions"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshot_files" ADD CONSTRAINT "cima_report_snapshot_files_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshot_files" ADD CONSTRAINT "cima_report_snapshot_files_snapshot_fk" FOREIGN KEY ("snapshot_id","entity_id","workspace_id") REFERENCES "public"."cima_report_snapshots"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshot_owners" ADD CONSTRAINT "cima_report_snapshot_owners_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshot_owners" ADD CONSTRAINT "cima_report_snapshot_owners_snapshot_fk" FOREIGN KEY ("snapshot_id","entity_id","workspace_id") REFERENCES "public"."cima_report_snapshots"("id","entity_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshots" ADD CONSTRAINT "cima_report_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshots" ADD CONSTRAINT "cima_report_snapshots_generated_by_user_id_users_id_fk" FOREIGN KEY ("generated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshots" ADD CONSTRAINT "cima_report_snapshots_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshots" ADD CONSTRAINT "cima_report_snapshots_entity_fk" FOREIGN KEY ("entity_id","workspace_id") REFERENCES "public"."legal_entities"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cima_report_snapshots" ADD CONSTRAINT "cima_report_snapshots_pack_fk" FOREIGN KEY ("pack_id","entity_id","workspace_id") REFERENCES "public"."control_packs"("id","entity_id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cima_report_snapshots_entity_idx" ON "cima_report_snapshots" USING btree ("workspace_id","entity_id","generated_at");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'workspace.notice_summaries_changed', 'contract.decided', 'app.score_changed', 'workspace.notifications_changed', 'notice.entered', 'notice.linked', 'user.added', 'user.role_changed', 'user.removed', 'user.sign_in_linked', 'user.signed_up', 'user.email_change_refused', 'agent.approved', 'agent.revoked', 'agent.changed', 'person.data_removed', 'workspace.exported', 'source.credential_changed', 'source.azure_changed', 'notice_alert.acknowledged', 'notice_alert.retried', 'workspace.alerts_dry_run', 'app.owner_changed', 'app.backup_owner_changed', 'app.relationship_added', 'app.relationship_removed', 'app.access_added', 'app.access_removed', 'notice.opened', 'notice.resolved', 'workspace.created', 'workspace.renamed', 'workspace.invitation_created', 'workspace.invitation_revoked', 'workspace.invitation_accepted', 'workspace.plan_changed', 'share_link.created', 'share_link.revoked', 'app.added_from_source', 'cima.entity_created', 'cima.entity_changed', 'cima.entity_archived', 'cima.role_granted', 'cima.role_removed', 'cima.provider_added', 'cima.provider_changed', 'cima.provider_app_linked', 'cima.arrangement_added', 'cima.arrangement_changed', 'cima.arrangement_terminated', 'cima.pack_loaded', 'cima.pack_reviewed', 'cima.pack_published', 'cima.control_changed', 'cima.control_approved', 'cima.asset_linked', 'cima.asset_changed', 'cima.asset_removed', 'cima.asset_evidence_added', 'cima.assets_imported', 'cima.incident_recorded', 'cima.incident_changed', 'cima.incident_classified', 'cima.incident_closed', 'cima.incident_alerted', 'cima.incident_corrected', 'cima.incident_chronology_added', 'cima.notification_drafted', 'cima.notification_exported', 'cima.notification_approved', 'cima.notification_sent', 'cima.evidence_added', 'cima.evidence_changed', 'cima.evidence_replaced', 'cima.evidence_reviewed', 'cima.evidence_archived', 'cima.evidence_hold_changed', 'cima.evidence_files_deleted', 'cima.evidence_scanned', 'cima.evidence_downloaded', 'cima.evidence_retention_changed', 'cima.finding_opened', 'cima.finding_changed', 'cima.finding_retested', 'cima.finding_closed', 'cima.risk_added', 'cima.risk_changed', 'cima.risk_approved', 'cima.risk_policy_changed', 'cima.due_diligence_recorded', 'cima.due_diligence_reviewed', 'cima.dd_exception_requested', 'cima.dd_exception_approved', 'cima.agreement_added', 'cima.agreement_changed', 'cima.agreement_version_added', 'cima.clause_recorded', 'cima.clause_approved', 'cima.obligation_added', 'cima.obligation_changed', 'cima.obligation_met', 'cima.contract_reminders_changed', 'cima.assessment_schedule_set', 'cima.assessment_started', 'cima.assessment_changed', 'cima.control_attested', 'cima.assessment_submitted', 'cima.assessment_returned', 'cima.assessment_approved', 'cima.board_decision_recorded', 'cima.board_action_added', 'cima.board_action_completed', 'cima.board_action_verified', 'cima.security_tasks_set_up', 'cima.security_task_changed', 'cima.security_cadence_approved', 'cima.security_results_imported', 'cima.continuity_plan_added', 'cima.continuity_plan_changed', 'cima.continuity_provider_changed', 'cima.exercise_scheduled', 'cima.exercise_recorded', 'cima.exit_task_added', 'cima.exit_task_completed', 'cima.report_snapshot_generated', 'cima.report_snapshot_approved', 'cima.report_exported'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_kind_allowed" CHECK ("audit_events"."subject_kind" in ('notice_match', 'app', 'workspace', 'user', 'person', 'workspace_invitation', 'share_link', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'cima_incident', 'incident_notification', 'cima_evidence', 'cima_finding', 'cima_risk', 'cima_agreement', 'agreement_clause', 'agreement_obligation', 'cima_assessment', 'cima_board_decision', 'cima_board_action', 'cima_security_task', 'continuity_plan', 'recovery_exercise', 'exit_task', 'cima_report_snapshot'));--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_resource_kind_allowed" CHECK ("idempotency_keys"."resource_kind" in ('app', 'person', 'dependency', 'hosting', 'notice_alert', 'dependency_import', 'app_import', 'api_key', 'notice_match', 'notice', 'user', 'relationship', 'app_access', 'access_import', 'hand_over', 'workspace', 'workspace_invitation', 'source_credential', 'proposal', 'entra_connection', 'share_link', 'azure_connection', 'discovery_add', 'legal_entity', 'entity_role', 'cima_provider', 'cima_arrangement', 'control_pack', 'entity_control', 'entity_asset', 'cima_incident', 'cima_evidence', 'cima_finding', 'cima_evidence_retention', 'cima_risk', 'cima_risk_policy', 'cima_agreement', 'contract_reminders', 'cima_assessments', 'cima_security_task', 'cima_security_tasks', 'cima_security_import', 'continuity_plan', 'recovery_exercise', 'exit_task', 'cima_report_snapshot'));--> statement-breakpoint
-- [106] Report snapshots are frozen records (T12). An approved snapshot refuses every change: its row, files, owners and
-- the evidence versions it cites refuse every update, and nothing is added to it. A draft's files take their PDF on
-- approval but never a new register; owners and cited evidence never change. A draft may be deleted with everything of it
-- (removing a person's data deletes drafts: they are drawn again from live records). An approved snapshot is deleted only
-- when its legal entity or its workspace is: by then the foreign-key cascade has deleted that row, and a query here no
-- longer sees it, so the check below names the parent rather than trusting pg_trigger_depth(), which any trigger raises.
-- TRUNCATE is refused on every one of these tables.
CREATE FUNCTION "cima_report_snapshot_refuse_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'A report snapshot is never changed or deleted: generate a new one' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM "cima_report_snapshots" WHERE "id" = NEW."snapshot_id" AND "approved_at" IS NOT NULL) THEN
      RAISE EXCEPTION 'A report snapshot is never changed once approved: generate a new one' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND (NOT EXISTS (SELECT 1 FROM "workspaces" WHERE "id" = OLD."workspace_id") OR NOT EXISTS (SELECT 1 FROM "legal_entities" WHERE "id" = OLD."entity_id")) THEN
    RETURN OLD;
  END IF;
  IF TG_TABLE_NAME = 'cima_report_snapshots' THEN
    IF OLD."approved_at" IS NULL THEN
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM "cima_report_snapshots" WHERE "id" = OLD."snapshot_id" AND "approved_at" IS NOT NULL) THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    IF TG_TABLE_NAME = 'cima_report_snapshot_files' THEN
      IF OLD."pdf_sha256" IS NULL AND NEW."csv_sha256" = OLD."csv_sha256" AND NEW."csv" = OLD."csv" AND NEW."row_count" = OLD."row_count" AND NEW."report_kind" = OLD."report_kind" THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'A report snapshot is never changed or deleted: generate a new one' USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshots_frozen" BEFORE UPDATE OR DELETE ON "cima_report_snapshots" FOR EACH ROW EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshot_files_frozen" BEFORE INSERT OR UPDATE OR DELETE ON "cima_report_snapshot_files" FOR EACH ROW EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshot_owners_frozen" BEFORE INSERT OR UPDATE OR DELETE ON "cima_report_snapshot_owners" FOR EACH ROW EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshot_evidence_frozen" BEFORE INSERT OR UPDATE OR DELETE ON "cima_report_snapshot_evidence" FOR EACH ROW EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshots_no_truncate" BEFORE TRUNCATE ON "cima_report_snapshots" FOR EACH STATEMENT EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshot_files_no_truncate" BEFORE TRUNCATE ON "cima_report_snapshot_files" FOR EACH STATEMENT EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshot_owners_no_truncate" BEFORE TRUNCATE ON "cima_report_snapshot_owners" FOR EACH STATEMENT EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();--> statement-breakpoint
CREATE TRIGGER "cima_report_snapshot_evidence_no_truncate" BEFORE TRUNCATE ON "cima_report_snapshot_evidence" FOR EACH STATEMENT EXECUTE FUNCTION "cima_report_snapshot_refuse_change"();
