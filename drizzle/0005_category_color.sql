ALTER TABLE "service_categories" ADD COLUMN "color" text DEFAULT '#8A7866' NOT NULL;--> statement-breakpoint
-- Catégories existantes : une couleur distincte de la palette, dans l'ordre d'affichage.
UPDATE "service_categories" AS c
SET "color" = (ARRAY['#B4694A','#4F7196','#5E8C6A','#B08A3E','#7E5B8F','#B0607A','#3F8A8C','#8A7866'])[((r.rn - 1) % 8) + 1]
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "salon_id" ORDER BY "sort_order", "name") AS rn
  FROM "service_categories"
) AS r
WHERE r."id" = c."id";
