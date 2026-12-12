CREATE TABLE "core"."exchange_trade_days" (
	"user_id" bigint NOT NULL,
	"exchange" text NOT NULL,
	"day" date NOT NULL,
	"asset" text NOT NULL,
	"side" text NOT NULL,
	"trades" integer NOT NULL,
	"volume_usd" numeric(24, 2) NOT NULL,
	CONSTRAINT "exchange_trade_days_user_id_exchange_day_asset_side_pk" PRIMARY KEY("user_id","exchange","day","asset","side")
);
--> statement-breakpoint
CREATE INDEX "exchange_trade_days_day_index" ON "core"."exchange_trade_days" USING btree ("day");