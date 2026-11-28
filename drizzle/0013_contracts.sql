CREATE TABLE "app_contracts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "app_contracts_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"app_id" uuid NOT NULL,
	"renewal_date" date,
	"is_auto_renew" boolean DEFAULT false NOT NULL,
	"notice_period_days" integer,
	"time_zone" text DEFAULT 'UTC' NOT NULL,
	"deadline_override" date,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_contracts_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "app_contracts_notice_period_range" CHECK ("app_contracts"."notice_period_days" is null or "app_contracts"."notice_period_days" between 0 and 3650),
	CONSTRAINT "app_contracts_override_before_renewal" CHECK ("app_contracts"."deadline_override" is null or "app_contracts"."renewal_date" is null or "app_contracts"."deadline_override" <= "app_contracts"."renewal_date")
);
--> statement-breakpoint
CREATE TABLE "contract_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"deadline" date NOT NULL,
	"decision" text NOT NULL,
	"note" text NOT NULL,
	"decided_by" text NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_decisions_decision_allowed" CHECK ("contract_decisions"."decision" in ('renew', 'cancel', 'renegotiate')),
	CONSTRAINT "contract_decisions_note_length" CHECK (char_length("contract_decisions"."note") between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_allowed";--> statement-breakpoint
ALTER TABLE "app_contracts" ADD CONSTRAINT "app_contracts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_contracts" ADD CONSTRAINT "app_contracts_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_decisions" ADD CONSTRAINT "contract_decisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_decisions" ADD CONSTRAINT "contract_decisions_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_decisions" ADD CONSTRAINT "contract_decisions_contract_fk" FOREIGN KEY ("contract_id","workspace_id") REFERENCES "public"."app_contracts"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_contracts_app_idx" ON "app_contracts" USING btree ("app_id","seq");--> statement-breakpoint
CREATE INDEX "contract_decisions_app_idx" ON "contract_decisions" USING btree ("app_id","decided_at");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_allowed" CHECK ("audit_events"."action" in ('notice.status_changed', 'notice.assigned', 'notice.status_undone', 'notice.assignment_undone', 'notice.snooze_ended', 'notice.reopened', 'app.archived', 'app.unarchived', 'workspace.scoring_changed', 'contract.decided'));--> statement-breakpoint
-- Copy each application's own dates into its first contract version; the old columns stay as they are.
-- Both dates: the notice period is the gap between them (a gap over 3650 days is kept as a date set by hand instead).
-- Only a notice deadline: kept as a deadline set by hand. Only a renewal date: no notice period yet.
INSERT INTO "app_contracts" ("id", "workspace_id", "app_id", "renewal_date", "notice_period_days", "deadline_override", "created_by")
SELECT gen_random_uuid(), "workspace_id", "id", "renewal_date",
  CASE WHEN "renewal_date" IS NOT NULL AND "notice_deadline" IS NOT NULL AND "renewal_date" - "notice_deadline" <= 3650 THEN "renewal_date" - "notice_deadline" END,
  CASE WHEN "notice_deadline" IS NOT NULL AND ("renewal_date" IS NULL OR "renewal_date" - "notice_deadline" > 3650) THEN "notice_deadline" END,
  'Copied from the application (migration 0013)'
FROM "apps"
WHERE ("renewal_date" IS NOT NULL OR "notice_deadline" IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM "app_contracts" WHERE "app_contracts"."app_id" = "apps"."id");
