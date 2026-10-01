CREATE TABLE "offline_ops" (
	"id" uuid PRIMARY KEY NOT NULL,
	"salon_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"result_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "offline_ops" ADD CONSTRAINT "offline_ops_salon_id_salons_id_fk" FOREIGN KEY ("salon_id") REFERENCES "public"."salons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offline_ops_salon_idx" ON "offline_ops" USING btree ("salon_id");--> statement-breakpoint
ALTER TABLE "offline_ops" ENABLE ROW LEVEL SECURITY;
