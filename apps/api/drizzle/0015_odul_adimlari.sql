CREATE TABLE "core"."campaign_requirements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"kind" text NOT NULL,
	"target" text NOT NULL,
	CONSTRAINT "campaign_requirements_unique" UNIQUE("campaign_id","kind","target")
);
--> statement-breakpoint
CREATE TABLE "core"."requirement_checks" (
	"requirement_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"ok" boolean NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_checks_requirement_id_user_id_pk" PRIMARY KEY("requirement_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "core"."social_challenges" (
	"user_id" bigint NOT NULL,
	"provider" text NOT NULL,
	"code" text NOT NULL,
	"payload" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "social_challenges_user_id_provider_pk" PRIMARY KEY("user_id","provider"),
	CONSTRAINT "social_challenges_code" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "core"."social_links" (
	"user_id" bigint NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_links_user_id_provider_pk" PRIMARY KEY("user_id","provider"),
	CONSTRAINT "social_links_external" UNIQUE("provider","external_id")
);
--> statement-breakpoint
ALTER TABLE "core"."requirement_checks" ADD CONSTRAINT "requirement_checks_requirement_id_campaign_requirements_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "core"."campaign_requirements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_requirements_campaign_id_index" ON "core"."campaign_requirements" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "requirement_checks_user_id_index" ON "core"."requirement_checks" USING btree ("user_id");