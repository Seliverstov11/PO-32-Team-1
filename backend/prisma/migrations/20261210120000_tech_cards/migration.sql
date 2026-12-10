-- CreateTable
CREATE TABLE IF NOT EXISTS "ingredients" (
    "id" UUID NOT NULL,
    "name" VARCHAR NOT NULL,
    "unit" VARCHAR NOT NULL,
    "unit_cost" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "tech_cards" (
    "id" UUID NOT NULL,
    "dish_id" UUID NOT NULL,
    "output_grams" INTEGER,
    "notes" TEXT,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tech_cards_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "tech_card_items" (
    "id" UUID NOT NULL,
    "tech_card_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "tech_card_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ingredients_name_key" ON "ingredients"("name");
CREATE UNIQUE INDEX IF NOT EXISTS "tech_cards_dish_id_key" ON "tech_cards"("dish_id");
CREATE UNIQUE INDEX IF NOT EXISTS "tech_card_items_tech_card_id_ingredient_id_key" ON "tech_card_items"("tech_card_id", "ingredient_id");

-- AddForeignKey and Checks (skipped when a constraint with the same name already exists)
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('tech_cards', 'tech_cards_dish_id_fkey', 'FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
      ('tech_cards', 'tech_cards_updated_by_fkey', 'FOREIGN KEY ("updated_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE'),
      ('tech_card_items', 'tech_card_items_tech_card_id_fkey', 'FOREIGN KEY ("tech_card_id") REFERENCES "tech_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE'),
      ('tech_card_items', 'tech_card_items_ingredient_id_fkey', 'FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE'),
      ('ingredients', 'ingredients_unit_check', 'CHECK ("unit" IN (''kg'', ''l'', ''pcs''))'),
      ('ingredients', 'ingredients_unit_cost_check', 'CHECK ("unit_cost" >= 0)'),
      ('tech_cards', 'tech_cards_output_check', 'CHECK ("output_grams" IS NULL OR "output_grams" > 0)'),
      ('tech_card_items', 'tech_card_items_quantity_check', 'CHECK ("quantity" > 0)')
    ) AS t(tbl, name, def)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', c.tbl, c.name, c.def);
    END IF;
  END LOOP;
END $$;

-- RLS
ALTER TABLE "ingredients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tech_cards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tech_card_items" ENABLE ROW LEVEL SECURITY;
