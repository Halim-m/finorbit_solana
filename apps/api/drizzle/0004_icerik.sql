CREATE TABLE "core"."campaign_content" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"title" jsonb NOT NULL,
	"body" jsonb NOT NULL,
	"image_url" text,
	"video_url" text
);
--> statement-breakpoint
ALTER TABLE "core"."campaign_content" ADD CONSTRAINT "campaign_content_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "core"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_content_campaign_id_position_index" ON "core"."campaign_content" USING btree ("campaign_id","position");
--> statement-breakpoint
-- yayından sonra içerik de kilitli (soru, kademe ve liste gibi)
CREATE TRIGGER "campaign_content_locked" BEFORE INSERT OR UPDATE OR DELETE ON "core"."campaign_content"
  FOR EACH ROW EXECUTE FUNCTION "core"."guard_published_campaign"();
