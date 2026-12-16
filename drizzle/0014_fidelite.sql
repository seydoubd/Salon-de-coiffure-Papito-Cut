CREATE TYPE "public"."loyalty_entry_kind" AS ENUM('EARN', 'EARN_REVERSAL', 'REDEEM', 'REDEEM_REVERSAL', 'ADJUST');--> statement-breakpoint
CREATE TABLE "loyalty_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"salon_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"delta" integer NOT NULL,
	"kind" "loyalty_entry_kind" NOT NULL,
	"sale_id" uuid,
	"note" text,
	"created_by_id" uuid,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_entries_delta_nonzero" CHECK (delta <> 0),
	CONSTRAINT "loyalty_entries_delta_sign" CHECK ((kind IN ('EARN', 'REDEEM_REVERSAL') AND delta > 0) OR (kind IN ('EARN_REVERSAL', 'REDEEM') AND delta < 0) OR kind = 'ADJUST'),
	CONSTRAINT "loyalty_entries_sale_required" CHECK (kind = 'ADJUST' OR sale_id IS NOT NULL),
	CONSTRAINT "loyalty_entries_adjust_note" CHECK (kind <> 'ADJUST' OR note IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "loyalty_signups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"salon_id" uuid NOT NULL,
	"ip_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "loyalty_token" text DEFAULT replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "grants_stamp" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "loyalty_discount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "grants_stamp" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_signups" ADD CONSTRAINT "loyalty_signups_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "loyalty_entries_customer_idx" ON "loyalty_entries" USING btree ("salon_id","customer_id");--> statement-breakpoint
CREATE INDEX "loyalty_entries_sale_idx" ON "loyalty_entries" USING btree ("sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_entries_redeem_unique" ON "loyalty_entries" USING btree ("sale_id") WHERE kind = 'REDEEM';--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_entries_redeem_reversal_unique" ON "loyalty_entries" USING btree ("sale_id") WHERE kind = 'REDEEM_REVERSAL';--> statement-breakpoint
CREATE INDEX "loyalty_signups_ip_idx" ON "loyalty_signups" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "loyalty_signups_salon_idx" ON "loyalty_signups" USING btree ("salon_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_loyalty_token_unique" ON "customers" USING btree ("loyalty_token");