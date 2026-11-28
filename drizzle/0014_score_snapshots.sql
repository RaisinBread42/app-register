CREATE TABLE "score_snapshot_deductions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"dimension" text NOT NULL,
	"label" text NOT NULL,
	"detail" text NOT NULL,
	"points" integer NOT NULL,
	CONSTRAINT "score_snapshot_deductions_position_unique" UNIQUE("snapshot_id","position"),
	CONSTRAINT "score_snapshot_deductions_dimension_allowed" CHECK ("score_snapshot_deductions"."dimension" in ('dependencies', 'hosting', 'licence', 'pricing'))
);
--> statement-breakpoint
CREATE TABLE "score_snapshots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"score" integer,
	"status" text NOT NULL,
	"coverage_checked" integer NOT NULL,
	"coverage_total" integer NOT NULL,
	"scoring_version" text NOT NULL,
	"cause" text NOT NULL,
	"computed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "score_snapshots_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "score_snapshots_status_allowed" CHECK ("score_snapshots"."status" in ('ok', 'attention', 'critical', 'na', 'stale')),
	CONSTRAINT "score_snapshots_version_allowed" CHECK ("score_snapshots"."scoring_version" in ('v1', 'v2')),
	CONSTRAINT "score_snapshots_cause_allowed" CHECK ("score_snapshots"."cause" in ('dependency_check', 'hosting_check', 'daily_check', 'app_edit', 'dependency_edit', 'hosting_edit', 'contract_edit', 'scoring_change', 'time_passed'))
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "score_snapshot_deductions" ADD CONSTRAINT "score_snapshot_deductions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_snapshot_deductions" ADD CONSTRAINT "score_snapshot_deductions_snapshot_fk" FOREIGN KEY ("snapshot_id","workspace_id") REFERENCES "public"."score_snapshots"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_snapshots" ADD CONSTRAINT "score_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_snapshots" ADD CONSTRAINT "score_snapshots_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "score_snapshots_app_idx" ON "score_snapshots" USING btree ("app_id","computed_at");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided', 'app.score_changed'));