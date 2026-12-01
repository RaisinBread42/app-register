CREATE TABLE "app_icons" (
	"app_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"website_url" text,
	"content_type" text,
	"bytes" "bytea",
	"source_url" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"failure" text,
	CONSTRAINT "app_icons_content_type_allowed" CHECK ("app_icons"."content_type" in ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/x-icon', 'image/svg+xml')),
	CONSTRAINT "app_icons_failure_allowed" CHECK ("app_icons"."failure" in ('blocked_address', 'unreachable', 'not_found', 'not_an_image', 'too_many_redirects', 'blocked_port')),
	CONSTRAINT "app_icons_bytes_have_type" CHECK (("app_icons"."bytes" is null) = ("app_icons"."content_type" is null)),
	CONSTRAINT "app_icons_bytes_or_failure" CHECK ("app_icons"."bytes" is null or "app_icons"."failure" is null),
	CONSTRAINT "app_icons_size" CHECK (octet_length("app_icons"."bytes") <= 262144)
);
--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "website_url" text;--> statement-breakpoint
ALTER TABLE "app_icons" ADD CONSTRAINT "app_icons_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_icons" ADD CONSTRAINT "app_icons_app_fk" FOREIGN KEY ("app_id","workspace_id") REFERENCES "public"."apps"("id","workspace_id") ON DELETE cascade ON UPDATE no action;