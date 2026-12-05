CREATE TABLE "stack_check_findings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"check_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"version" text NOT NULL,
	"label" text,
	"severity" text,
	"advisory_id" text,
	"summary" text,
	"end_of_support_on" date,
	"latest_version" text,
	"source_url" text NOT NULL,
	CONSTRAINT "stack_check_findings_position_unique" UNIQUE("check_id","position"),
	CONSTRAINT "stack_check_findings_kind_allowed" CHECK ("stack_check_findings"."kind" in ('advisory', 'end_of_support', 'outdated')),
	CONSTRAINT "stack_check_findings_severity_allowed" CHECK ("stack_check_findings"."severity" in ('critical', 'high', 'medium', 'low', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "stack_check_packages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"check_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"version" text NOT NULL,
	"is_dev" boolean NOT NULL,
	"is_on_npm" boolean NOT NULL,
	"is_version_checked" boolean DEFAULT false NOT NULL,
	"has_low_advisories" boolean DEFAULT false NOT NULL,
	CONSTRAINT "stack_check_packages_position_unique" UNIQUE("check_id","position")
);
--> statement-breakpoint
CREATE TABLE "stack_check_rate_limits" (
	"day" date NOT NULL,
	"visitor" text NOT NULL,
	"checks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "stack_check_rate_limits_pk" PRIMARY KEY("day","visitor")
);
--> statement-breakpoint
CREATE TABLE "stack_check_salts" (
	"day" date PRIMARY KEY NOT NULL,
	"salt" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stack_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"project_name" text,
	"node_version" text,
	"checked_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "stack_checks_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "stack_checks_project_name_length" CHECK (char_length("stack_checks"."project_name") <= 100)
);
--> statement-breakpoint
ALTER TABLE "stack_check_findings" ADD CONSTRAINT "stack_check_findings_check_id_stack_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."stack_checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stack_check_packages" ADD CONSTRAINT "stack_check_packages_check_id_stack_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."stack_checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stack_checks_expires_idx" ON "stack_checks" USING btree ("expires_at");