CREATE TABLE "core"."distributions" (
	"campaign_id" bigint PRIMARY KEY NOT NULL,
	"chain_id" integer NOT NULL,
	"contract" text,
	"token" text NOT NULL,
	"root" text NOT NULL,
	"total_units" numeric(78, 0) NOT NULL,
	"deadline" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'prepared' NOT NULL,
	"funded_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."entitlements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"tier_id" bigint NOT NULL,
	"slot_no" integer NOT NULL,
	"amount_units" numeric(78, 0) NOT NULL,
	"address" text NOT NULL,
	"status" text DEFAULT 'won' NOT NULL,
	"social_status" text DEFAULT 'not_required' NOT NULL,
	"proof" jsonb,
	"claimed_at" timestamp with time zone,
	"claim_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlements_campaign_user" UNIQUE("campaign_id","user_id")
);
--> statement-breakpoint
CREATE INDEX "entitlements_user_id_index" ON "core"."entitlements" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "entitlements_campaign_id_status_index" ON "core"."entitlements" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE INDEX "entitlements_address_index" ON "core"."entitlements" USING btree ("address");