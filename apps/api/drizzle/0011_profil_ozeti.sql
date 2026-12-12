CREATE TABLE "core"."profile_summaries" (
	"user_id" bigint PRIMARY KEY NOT NULL,
	"summary" jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
