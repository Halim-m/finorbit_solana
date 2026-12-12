CREATE TABLE "core"."leaderboard_scores" (
	"board_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"score" numeric(30, 6) NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leaderboard_scores_board_id_user_id_pk" PRIMARY KEY("board_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "core"."leaderboards" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"title" jsonb NOT NULL,
	"kind" text NOT NULL,
	"metric" text,
	"unit" jsonb,
	"enabled" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leaderboards_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "core"."leaderboard_scores" ADD CONSTRAINT "leaderboard_scores_board_id_leaderboards_id_fk" FOREIGN KEY ("board_id") REFERENCES "core"."leaderboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leaderboard_scores_board_id_score_index" ON "core"."leaderboard_scores" USING btree ("board_id","score");--> statement-breakpoint
CREATE INDEX "leaderboard_scores_user_id_index" ON "core"."leaderboard_scores" USING btree ("user_id");