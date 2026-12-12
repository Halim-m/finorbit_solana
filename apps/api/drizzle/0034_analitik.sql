CREATE TABLE "core"."analytics_activity_days" (
	"person_id" bigint NOT NULL,
	"day" date NOT NULL,
	"tx_type" text NOT NULL,
	"protocol" text DEFAULT '' NOT NULL,
	"tx_count" integer DEFAULT 0 NOT NULL,
	"priced_count" integer DEFAULT 0 NOT NULL,
	"volume_usd" numeric(24, 6) DEFAULT '0' NOT NULL,
	CONSTRAINT "analytics_activity_days_person_id_day_tx_type_protocol_pk" PRIMARY KEY("person_id","day","tx_type","protocol")
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_holdings" (
	"day" date NOT NULL,
	"wallet" text NOT NULL,
	"person_id" bigint NOT NULL,
	"mint" text NOT NULL,
	"amount" numeric(38, 18) NOT NULL,
	"price_usd" numeric(38, 18),
	"value_usd" numeric(24, 6),
	"liquidity_usd" numeric(24, 2),
	CONSTRAINT "analytics_holdings_day_wallet_mint_pk" PRIMARY KEY("day","wallet","mint")
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_job_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"trigger" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"log" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_people" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"user_id" bigint,
	"label" text,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analytics_people_userId_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_person_metrics" (
	"person_id" bigint PRIMARY KEY NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"portfolio_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"buying_power_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"dry_powder_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"size_band" text DEFAULT 'shrimp' NOT NULL,
	"holdings_stablecoin_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"holdings_staking_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"holdings_longtail_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"holdings_idle_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"distinct_tokens_held" integer DEFAULT 0 NOT NULL,
	"total_volume_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"volume_usd365d" numeric(24, 2) DEFAULT '0' NOT NULL,
	"tx_count" integer DEFAULT 0 NOT NULL,
	"active_months" integer DEFAULT 0 NOT NULL,
	"wallet_age_days" integer,
	"inactive_days" integer,
	"first_seen" date,
	"last_seen" date,
	"max_trades_per_day" integer DEFAULT 0 NOT NULL,
	"realized_pnl_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"unrealized_pnl_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"net_pnl_usd" numeric(24, 2) DEFAULT '0' NOT NULL,
	"tokens_traded" integer DEFAULT 0 NOT NULL,
	"win_rate_pct" numeric(6, 4),
	"wallet_count" integer DEFAULT 0 NOT NULL,
	"top_category" text,
	"top_protocol" text,
	"usd_coverage_pct" numeric(6, 4),
	"score_holder" numeric(6, 4) DEFAULT '0' NOT NULL,
	"score_trader" numeric(6, 4) DEFAULT '0' NOT NULL,
	"score_recency" numeric(6, 4) DEFAULT '0' NOT NULL,
	"score_defi_native" numeric(6, 4) DEFAULT '0' NOT NULL,
	"score_degen" numeric(6, 4) DEFAULT '0' NOT NULL,
	"score_airdrop_farmer" numeric(6, 4) DEFAULT '0' NOT NULL,
	"score_low_value_activity" numeric(6, 4) DEFAULT '0' NOT NULL,
	"score_bot" numeric(6, 4) DEFAULT '0' NOT NULL,
	"profile" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_segments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"rule" jsonb NOT NULL,
	"people_count" integer,
	"app_user_count" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_token_days" (
	"person_id" bigint NOT NULL,
	"day" date NOT NULL,
	"mint" text NOT NULL,
	"buy_count" integer DEFAULT 0 NOT NULL,
	"sell_count" integer DEFAULT 0 NOT NULL,
	"bought_usd" numeric(24, 6) DEFAULT '0' NOT NULL,
	"sold_usd" numeric(24, 6) DEFAULT '0' NOT NULL,
	"transfer_in_count" integer DEFAULT 0 NOT NULL,
	"transfer_out_count" integer DEFAULT 0 NOT NULL,
	"inflow_usd" numeric(24, 6) DEFAULT '0' NOT NULL,
	"outflow_usd" numeric(24, 6) DEFAULT '0' NOT NULL,
	CONSTRAINT "analytics_token_days_person_id_day_mint_pk" PRIMARY KEY("person_id","day","mint")
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_token_pnl" (
	"wallet" text NOT NULL,
	"mint" text NOT NULL,
	"person_id" bigint NOT NULL,
	"realized_usd" numeric(24, 6),
	"unrealized_usd" numeric(24, 6),
	"buys" integer DEFAULT 0 NOT NULL,
	"sells" integer DEFAULT 0 NOT NULL,
	"bought_usd" numeric(24, 6),
	"sold_usd" numeric(24, 6),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analytics_token_pnl_wallet_mint_pk" PRIMARY KEY("wallet","mint")
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_tokens" (
	"mint" text PRIMARY KEY NOT NULL,
	"symbol" text DEFAULT '' NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"coin_id" text,
	"decimals" integer,
	"category" text,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"category_source" text DEFAULT 'coingecko' NOT NULL,
	"is_stable" boolean DEFAULT false NOT NULL,
	"is_spam" boolean DEFAULT false NOT NULL,
	"spam_source" text DEFAULT 'rule' NOT NULL,
	"price_usd" numeric(38, 18),
	"liquidity_usd" numeric(24, 2),
	"market_cap_usd" numeric(24, 2),
	"gt_score" numeric(6, 2),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_trades" (
	"id" text PRIMARY KEY NOT NULL,
	"wallet" text NOT NULL,
	"person_id" bigint NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"from_mint" text NOT NULL,
	"to_mint" text NOT NULL,
	"from_amount" numeric(38, 18) NOT NULL,
	"to_amount" numeric(38, 18) NOT NULL,
	"volume_usd" numeric(24, 6),
	"protocol" text DEFAULT '' NOT NULL,
	"pool" text,
	"tx_hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_transfers" (
	"id" text PRIMARY KEY NOT NULL,
	"wallet" text NOT NULL,
	"person_id" bigint NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"day" date NOT NULL,
	"direction" text NOT NULL,
	"mint" text NOT NULL,
	"amount" numeric(38, 18) NOT NULL,
	"value_usd" numeric(24, 6),
	"counterparty" text,
	"tx_hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."analytics_wallets" (
	"address" text PRIMARY KEY NOT NULL,
	"person_id" bigint NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_status" text DEFAULT 'pending' NOT NULL,
	"sync_error" text,
	"last_synced_at" timestamp with time zone,
	"synced_until" timestamp with time zone,
	"first_seen_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "core"."analytics_wallets" ADD CONSTRAINT "analytics_wallets_person_id_analytics_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "core"."analytics_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analytics_activity_days_day_index" ON "core"."analytics_activity_days" USING btree ("day");--> statement-breakpoint
CREATE INDEX "analytics_holdings_person_id_day_index" ON "core"."analytics_holdings" USING btree ("person_id","day");--> statement-breakpoint
CREATE INDEX "analytics_job_runs_key_started_at_index" ON "core"."analytics_job_runs" USING btree ("key","started_at");--> statement-breakpoint
CREATE INDEX "analytics_people_kind_index" ON "core"."analytics_people" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "analytics_token_days_day_index" ON "core"."analytics_token_days" USING btree ("day");--> statement-breakpoint
CREATE INDEX "analytics_token_pnl_person_id_index" ON "core"."analytics_token_pnl" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "analytics_trades_person_id_day_index" ON "core"."analytics_trades" USING btree ("person_id","day");--> statement-breakpoint
CREATE INDEX "analytics_trades_wallet_at_index" ON "core"."analytics_trades" USING btree ("wallet","at");--> statement-breakpoint
CREATE INDEX "analytics_transfers_person_id_day_index" ON "core"."analytics_transfers" USING btree ("person_id","day");--> statement-breakpoint
CREATE INDEX "analytics_transfers_wallet_at_index" ON "core"."analytics_transfers" USING btree ("wallet","at");--> statement-breakpoint
CREATE INDEX "analytics_wallets_person_id_index" ON "core"."analytics_wallets" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "analytics_wallets_sync_status_index" ON "core"."analytics_wallets" USING btree ("sync_status");