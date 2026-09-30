ALTER TYPE "public"."stock_movement_type" ADD VALUE 'RETURN';--> statement-breakpoint
CREATE TABLE "product_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"salon_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#8A7866' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "commission_rate" integer;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "unit_cost" integer;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "sale_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "expense_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "supplier" text;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_categories_salon_idx" ON "product_categories" USING btree ("salon_id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_product_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."product_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_salon_idx" ON "products" USING btree ("salon_id","category_id");--> statement-breakpoint
CREATE INDEX "stock_movements_salon_idx" ON "stock_movements" USING btree ("salon_id","created_at");--> statement-breakpoint
ALTER TABLE "product_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "product_categories" ("salon_id", "name", "color", "sort_order")
SELECT s."id", c."name", c."color", c."sort_order"
FROM "salons" s
CROSS JOIN (VALUES ('Produits coiffure', '#4F7196', 0), ('Boissons', '#3F8A8C', 1), ('Autres', '#8A7866', 2)) AS c("name", "color", "sort_order");
