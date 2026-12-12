CREATE TABLE "core"."exchange_connections" (
	"user_id" bigint NOT NULL,
	"exchange" text NOT NULL,
	"key_hint" text NOT NULL,
	"sealed_key" text NOT NULL,
	"sealed_secret" text NOT NULL,
	"sealed_passphrase" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"last_sync_at" timestamp with time zone,
	"trade_count" integer,
	"volume_usd365d" numeric(20, 0),
	"assets" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exchange_connections_user_id_exchange_pk" PRIMARY KEY("user_id","exchange")
);
--> statement-breakpoint
CREATE INDEX "exchange_connections_exchange_index" ON "core"."exchange_connections" USING btree ("exchange");