ALTER TABLE "core"."campaign_tiers" ADD COLUMN "min_holding_usd" numeric(24, 6);--> statement-breakpoint
ALTER TABLE "core"."campaigns" ADD COLUMN "eligibility" text DEFAULT 'list' NOT NULL;--> statement-breakpoint
ALTER TABLE "core"."participations" ADD COLUMN "holding" jsonb;--> statement-breakpoint
ALTER TABLE "core"."campaign_tasks" DROP COLUMN "chain_id";