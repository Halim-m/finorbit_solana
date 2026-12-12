CREATE TABLE "core"."campaign_eligible_accounts" (
	"campaign_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"tier_id" bigint NOT NULL,
	"address" text,
	CONSTRAINT "campaign_eligible_accounts_campaign_id_user_id_pk" PRIMARY KEY("campaign_id","user_id"),
	CONSTRAINT "campaign_eligible_accounts_address" UNIQUE("campaign_id","address")
);
--> statement-breakpoint
ALTER TABLE "core"."campaign_eligible_accounts" ADD CONSTRAINT "campaign_eligible_accounts_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "core"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."campaign_eligible_accounts" ADD CONSTRAINT "campaign_eligible_accounts_tier_id_campaign_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "core"."campaign_tiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_eligible_accounts_user_id_index" ON "core"."campaign_eligible_accounts" USING btree ("user_id");--> statement-breakpoint
-- Yayındaki ve kapanmış kampanyalar için listeyi bugünkü cüzdan sahipleriyle hesaplara dondur (hesap başına en iyi kademe).
-- Daha önce katılmış olanların katılımı geçerli kalır; yalnız yeni katılım bu tabloya bakar.
INSERT INTO "core"."campaign_eligible_accounts" ("campaign_id", "user_id", "tier_id", "address")
SELECT DISTINCT ON (e.campaign_id, p.user_id) e.campaign_id, p.user_id, e.tier_id, e.address
FROM "core"."campaign_eligibility" e
JOIN "core"."campaigns" c ON c.id = e.campaign_id AND c.status <> 'draft'
JOIN "core"."campaign_tiers" t ON t.id = e.tier_id
JOIN "core"."wallets" w ON w.address = e.address
JOIN "core"."wallet_proofs" p ON p.wallet_id = w.id
ORDER BY e.campaign_id, p.user_id, t.position, e.address;
