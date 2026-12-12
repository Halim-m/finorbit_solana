CREATE SCHEMA "core";
--> statement-breakpoint
CREATE TABLE "core"."outbox_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished" ON "core"."outbox_events" USING btree ("id") WHERE "core"."outbox_events"."published_at" is null;