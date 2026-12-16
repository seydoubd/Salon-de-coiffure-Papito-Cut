ALTER TYPE "public"."loyalty_entry_kind" ADD VALUE 'REFERRAL';--> statement-breakpoint
ALTER TYPE "public"."loyalty_entry_kind" ADD VALUE 'REFERRAL_REVERSAL';--> statement-breakpoint
ALTER TABLE "loyalty_entries" DROP CONSTRAINT "loyalty_entries_delta_sign";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "referred_by_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "referral_code" text DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 10) NOT NULL;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD COLUMN "referral_customer_id" uuid;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD COLUMN "referral_side" text;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_referred_by_id_customers_id_fk" FOREIGN KEY ("referred_by_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_referral_customer_id_customers_id_fk" FOREIGN KEY ("referral_customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_referral_code_unique" ON "customers" USING btree ("salon_id","referral_code");--> statement-breakpoint
CREATE INDEX "customers_referred_by_idx" ON "customers" USING btree ("salon_id","referred_by_id");--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_referral_side" CHECK ((kind::text IN ('REFERRAL', 'REFERRAL_REVERSAL')) = (referral_side IS NOT NULL) AND (referral_side IS NULL OR referral_side IN ('PARRAIN', 'FILLEUL')));--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_delta_sign" CHECK ((kind::text IN ('EARN', 'REDEEM_REVERSAL', 'REFERRAL') AND delta > 0) OR (kind::text IN ('EARN_REVERSAL', 'REDEEM', 'REFERRAL_REVERSAL') AND delta < 0) OR kind::text = 'ADJUST');