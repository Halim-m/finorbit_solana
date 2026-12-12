ALTER TABLE "core"."social_links" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "core"."social_links" ADD CONSTRAINT "social_links_subject" UNIQUE("provider","subject");