ALTER TABLE "core"."users" ADD COLUMN "nickname" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_nickname_lower" ON "core"."users" USING btree (lower("nickname"));