ALTER TABLE "core"."user_identities" ADD COLUMN "email_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- E-posta kodu, admin parolası ve dev girişi adresi zaten kanıtlar. Google/Apple satırları bir sonraki girişte
-- token'daki email_verified ile güncellenir; o zamana kadar admin alanını açmazlar.
UPDATE "core"."user_identities" SET "email_verified" = true WHERE "email" IS NOT NULL AND "provider" IN ('email', 'admin', 'dev');
