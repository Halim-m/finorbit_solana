ALTER TABLE "core"."distributions" ADD COLUMN "mint" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "core"."distributions" ADD COLUMN "treasury" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "core"."distributions" ALTER COLUMN "mint" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "core"."distributions" ALTER COLUMN "treasury" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "core"."distributions" ADD COLUMN "funded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "core"."entitlements" ADD COLUMN "in_payout" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "core"."entitlements" ADD COLUMN "claim_issued_sig" text;--> statement-breakpoint
ALTER TABLE "core"."entitlements" ADD COLUMN "claim_issued_tx" text;--> statement-breakpoint
ALTER TABLE "core"."entitlements" ADD COLUMN "claim_valid_height" bigint;--> statement-breakpoint
ALTER TABLE "core"."entitlements" ADD COLUMN "claim_issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "core"."entitlements" ADD COLUMN "claim_reported_sig" text;--> statement-breakpoint
-- rewards move from 18-decimal BSC USDT to 6-decimal Solana USDC: tier rewards are numeric(24, 6), so the division is exact
UPDATE "core"."entitlements" SET "amount_units" = div("amount_units", 1000000000000), "in_payout" = "proof" IS NOT NULL;--> statement-breakpoint
-- a BSC distribution (Merkle root on the old contract) cannot be claimed on Solana: kept as a record, locked
UPDATE "core"."distributions" SET "status" = 'legacy', "total_units" = div("total_units", 1000000000000);
