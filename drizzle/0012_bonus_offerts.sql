ALTER TABLE "employee_payouts" ADD COLUMN "tips_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "offered_value" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "tip_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "tip_employee_id" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "tip_employee_name" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "tip_payout_id" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_tip_employee_id_employees_id_fk" FOREIGN KEY ("tip_employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;