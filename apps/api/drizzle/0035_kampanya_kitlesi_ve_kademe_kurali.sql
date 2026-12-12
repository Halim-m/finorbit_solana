ALTER TABLE "core"."campaign_tiers" ADD COLUMN "rule" jsonb;--> statement-breakpoint
ALTER TABLE "core"."campaigns" ADD COLUMN "audience" text DEFAULT 'all' NOT NULL;