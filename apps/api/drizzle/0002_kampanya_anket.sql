CREATE TABLE "core"."campaign_eligibility" (
	"campaign_id" bigint NOT NULL,
	"address" text NOT NULL,
	"tier_id" bigint NOT NULL,
	CONSTRAINT "campaign_eligibility_campaign_id_address_pk" PRIMARY KEY("campaign_id","address")
);
--> statement-breakpoint
CREATE TABLE "core"."campaign_questions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"prompt" jsonb NOT NULL,
	"options" jsonb NOT NULL,
	"correct_index" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."campaign_tiers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"reward_per_user" numeric(24, 6) NOT NULL,
	"max_winners" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."campaigns" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"title" jsonb NOT NULL,
	"blurb" jsonb,
	"sponsor" text,
	"is_onboarding" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"opens_at" timestamp with time zone,
	"closes_at" timestamp with time zone,
	"claim_deadline" timestamp with time zone,
	"published_at" timestamp with time zone,
	"penalty_seconds" integer DEFAULT 30 NOT NULL,
	"cover_url" text,
	"video_url" text,
	"token_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."tier_slots" (
	"tier_id" bigint PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"max_winners" integer NOT NULL,
	"filled" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tier_slots_bounds" CHECK ("core"."tier_slots"."filled" >= 0 and "core"."tier_slots"."filled" <= "core"."tier_slots"."max_winners")
);
--> statement-breakpoint
CREATE TABLE "core"."answers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"participation_id" bigint NOT NULL,
	"question_id" bigint NOT NULL,
	"idem_key" text NOT NULL,
	"option_index" integer NOT NULL,
	"correct" boolean NOT NULL,
	"answered_at" timestamp with time zone NOT NULL,
	"latency_ms" integer,
	"response" jsonb NOT NULL,
	CONSTRAINT "answers_participation_idem" UNIQUE("participation_id","idem_key")
);
--> statement-breakpoint
CREATE TABLE "core"."participations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"tier_id" bigint,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"question_order" jsonb NOT NULL,
	"option_orders" jsonb NOT NULL,
	"current_index" integer DEFAULT 0 NOT NULL,
	"served_at" timestamp with time zone,
	"lockout_until" timestamp with time zone,
	"wrong_answers" integer DEFAULT 0 NOT NULL,
	"completed_at" timestamp with time zone,
	"outcome" text,
	"slot_no" integer,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "participations_campaign_user" UNIQUE("campaign_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "core"."campaign_eligibility" ADD CONSTRAINT "campaign_eligibility_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "core"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."campaign_eligibility" ADD CONSTRAINT "campaign_eligibility_tier_id_campaign_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "core"."campaign_tiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."campaign_questions" ADD CONSTRAINT "campaign_questions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "core"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."campaign_tiers" ADD CONSTRAINT "campaign_tiers_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "core"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."tier_slots" ADD CONSTRAINT "tier_slots_tier_id_campaign_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "core"."campaign_tiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."tier_slots" ADD CONSTRAINT "tier_slots_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "core"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."answers" ADD CONSTRAINT "answers_participation_id_participations_id_fk" FOREIGN KEY ("participation_id") REFERENCES "core"."participations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_eligibility_address_index" ON "core"."campaign_eligibility" USING btree ("address");--> statement-breakpoint
CREATE INDEX "campaign_questions_campaign_id_position_index" ON "core"."campaign_questions" USING btree ("campaign_id","position");--> statement-breakpoint
CREATE INDEX "campaign_tiers_campaign_id_position_index" ON "core"."campaign_tiers" USING btree ("campaign_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "campaigns_one_live_onboarding" ON "core"."campaigns" USING btree ("is_onboarding") WHERE "core"."campaigns"."is_onboarding" and "core"."campaigns"."status" = 'published';--> statement-breakpoint
CREATE INDEX "tier_slots_campaign_id_index" ON "core"."tier_slots" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "participations_user_id_index" ON "core"."participations" USING btree ("user_id");
--> statement-breakpoint
-- Yayınlanmış kampanyanın soruları, kademeleri ve dondurulmuş listesi değiştirilemez (kota ve uygunluk korunur).
-- Taslak silinirken (üst satır zaten gitmişse) engel yok.
CREATE FUNCTION "core"."guard_published_campaign"() RETURNS trigger AS $$
DECLARE parent_status text;
BEGIN
  SELECT status INTO parent_status FROM "core"."campaigns" WHERE id = COALESCE(NEW.campaign_id, OLD.campaign_id);
  IF parent_status IS NOT NULL AND parent_status <> 'draft' THEN
    RAISE EXCEPTION 'campaign_locked' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "campaign_questions_locked" BEFORE INSERT OR UPDATE OR DELETE ON "core"."campaign_questions"
  FOR EACH ROW EXECUTE FUNCTION "core"."guard_published_campaign"();
--> statement-breakpoint
CREATE TRIGGER "campaign_tiers_locked" BEFORE INSERT OR UPDATE OR DELETE ON "core"."campaign_tiers"
  FOR EACH ROW EXECUTE FUNCTION "core"."guard_published_campaign"();
--> statement-breakpoint
CREATE TRIGGER "campaign_eligibility_locked" BEFORE INSERT OR UPDATE OR DELETE ON "core"."campaign_eligibility"
  FOR EACH ROW EXECUTE FUNCTION "core"."guard_published_campaign"();
