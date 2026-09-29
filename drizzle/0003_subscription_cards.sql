CREATE TYPE "public"."customer_card_status" AS ENUM('ACTIVE', 'CANCELLED');--> statement-breakpoint
ALTER TYPE "public"."sale_item_type" ADD VALUE 'CARD';--> statement-breakpoint
CREATE TABLE "card_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"salon_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price" integer NOT NULL,
	"sessions" integer NOT NULL,
	"validity_days" integer,
	"service_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "card_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"salon_id" uuid NOT NULL,
	"card_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"sale_item_id" uuid NOT NULL,
	"sessions" integer NOT NULL,
	"value" integer NOT NULL,
	"reversed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"salon_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"plan_id" uuid,
	"name" text NOT NULL,
	"price_paid" integer NOT NULL,
	"total_sessions" integer NOT NULL,
	"remaining_sessions" integer NOT NULL,
	"service_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"sale_id" uuid,
	"sale_item_id" uuid,
	"purchased_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"status" "customer_card_status" DEFAULT 'ACTIVE' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "card_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "customer_card_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "commission_base" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "card_plans" ADD CONSTRAINT "card_plans_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_redemptions" ADD CONSTRAINT "card_redemptions_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_redemptions" ADD CONSTRAINT "card_redemptions_card_id_customer_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."customer_cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_redemptions" ADD CONSTRAINT "card_redemptions_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_cards" ADD CONSTRAINT "customer_cards_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_cards" ADD CONSTRAINT "customer_cards_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_cards" ADD CONSTRAINT "customer_cards_plan_id_card_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."card_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_cards" ADD CONSTRAINT "customer_cards_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_plans_salon_idx" ON "card_plans" USING btree ("salon_id");--> statement-breakpoint
CREATE INDEX "card_redemptions_card_idx" ON "card_redemptions" USING btree ("card_id");--> statement-breakpoint
CREATE INDEX "customer_cards_customer_idx" ON "customer_cards" USING btree ("salon_id","customer_id");--> statement-breakpoint
-- Lignes existantes : la commission était calculée sur le montant net de la ligne.
UPDATE "sale_items" SET "commission_base" = "line_total";--> statement-breakpoint
-- Nouvelles tables : même politique de sécurité que les autres (RLS sans accès anon/authenticated).
ALTER TABLE "card_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "card_redemptions" ENABLE ROW LEVEL SECURITY;
