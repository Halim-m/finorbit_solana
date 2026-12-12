CREATE TABLE "core"."campaign_tasks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"title" jsonb NOT NULL,
	"body" jsonb NOT NULL,
	"token_address" text NOT NULL,
	"chain_id" integer NOT NULL,
	"min_amount" numeric(36, 18) NOT NULL,
	"hold_days" integer NOT NULL,
	"bonus" numeric(24, 6) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."task_progress" (
	"task_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"status" text NOT NULL,
	"address" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_checked_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"broken_at" timestamp with time zone,
	"paid_tx" text,
	CONSTRAINT "task_progress_task_id_user_id_pk" PRIMARY KEY("task_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "core"."task_progress" ADD CONSTRAINT "task_progress_task_id_campaign_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "core"."campaign_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_tasks_campaign_id_index" ON "core"."campaign_tasks" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "task_progress_status_index" ON "core"."task_progress" USING btree ("status");--> statement-breakpoint
CREATE INDEX "task_progress_user_id_index" ON "core"."task_progress" USING btree ("user_id");