ALTER TABLE "app_repositories" DROP CONSTRAINT "app_repositories_provider_allowed";--> statement-breakpoint
ALTER TABLE "source_credentials" DROP CONSTRAINT "source_credentials_provider_allowed";--> statement-breakpoint
ALTER TABLE "app_repositories" ADD COLUMN "project" text;--> statement-breakpoint
ALTER TABLE "app_repositories" ADD CONSTRAINT "app_repositories_provider_allowed" CHECK ("app_repositories"."provider" in ('github', 'azure_devops'));--> statement-breakpoint
ALTER TABLE "source_credentials" ADD CONSTRAINT "source_credentials_provider_allowed" CHECK ("source_credentials"."provider" in ('github', 'azure_devops'));