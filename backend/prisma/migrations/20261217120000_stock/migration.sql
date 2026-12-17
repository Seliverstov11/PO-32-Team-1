ALTER TABLE "ingredients" ADD COLUMN IF NOT EXISTS "stock" DECIMAL(14,3) NOT NULL DEFAULT 0;
ALTER TABLE "ingredients" ADD COLUMN IF NOT EXISTS "min_stock" DECIMAL(14,3);
ALTER TABLE "ingredients" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "tech_cards" ADD COLUMN IF NOT EXISTS "batch_portions" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "tech_card_items" ALTER COLUMN "ingredient_id" DROP NOT NULL;
ALTER TABLE "tech_card_items" ALTER COLUMN "quantity" TYPE DECIMAL(12,3);
ALTER TABLE "tech_card_items" ADD COLUMN IF NOT EXISTS "name" VARCHAR;
ALTER TABLE "tech_card_items" ADD COLUMN IF NOT EXISTS "unit" VARCHAR;
ALTER TABLE "tech_card_items" ADD COLUMN IF NOT EXISTS "unit_cost" DECIMAL(12,2);

CREATE TABLE IF NOT EXISTS "supply_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "number" SERIAL NOT NULL,
  "status" VARCHAR NOT NULL DEFAULT 'new',
  "comment" TEXT,
  "decision_comment" TEXT,
  "idempotency_key" UUID NOT NULL,
  "created_by" UUID,
  "decided_by" UUID,
  "decided_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "supply_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "supply_request_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "request_id" UUID NOT NULL,
  "ingredient_id" UUID,
  "name" VARCHAR NOT NULL,
  "unit" VARCHAR NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "received" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "supply_request_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "stock_operations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "idempotency_key" UUID NOT NULL,
  "type" VARCHAR NOT NULL,
  "reason" TEXT,
  "profile_id" UUID,
  "request_id" UUID,
  "kitchen_operation_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "stock_operations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "stock_movements" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "operation_id" UUID NOT NULL,
  "ingredient_id" UUID NOT NULL,
  "request_item_id" UUID,
  "quantity" DECIMAL(14,3) NOT NULL,
  "balance_after" DECIMAL(14,3) NOT NULL,
  "unit_cost" DECIMAL(12,2),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "supply_requests_number_key" ON "supply_requests"("number");
CREATE UNIQUE INDEX IF NOT EXISTS "supply_requests_idempotency_key_key" ON "supply_requests"("idempotency_key");
CREATE INDEX IF NOT EXISTS "supply_requests_status_created_at_idx" ON "supply_requests"("status", "created_at");
CREATE INDEX IF NOT EXISTS "supply_request_items_request_id_idx" ON "supply_request_items"("request_id");
CREATE UNIQUE INDEX IF NOT EXISTS "stock_operations_idempotency_key_key" ON "stock_operations"("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "stock_operations_kitchen_operation_id_key" ON "stock_operations"("kitchen_operation_id");
CREATE INDEX IF NOT EXISTS "stock_operations_created_at_idx" ON "stock_operations"("created_at");
CREATE INDEX IF NOT EXISTS "stock_movements_ingredient_id_created_at_idx" ON "stock_movements"("ingredient_id", "created_at");
CREATE INDEX IF NOT EXISTS "stock_movements_operation_id_idx" ON "stock_movements"("operation_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'ingredients_name_lower_key') THEN
    BEGIN
      CREATE UNIQUE INDEX "ingredients_name_lower_key" ON "ingredients" (lower("name"));
    EXCEPTION WHEN unique_violation THEN
      RAISE NOTICE 'ingredients: есть названия, отличающиеся только регистром — индекс без учёта регистра не создан';
    END;
  END IF;
END $$;

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('ingredients', 'ingredients_stock_check', 'CHECK ("stock" >= 0)'),
      ('ingredients', 'ingredients_min_stock_check', 'CHECK ("min_stock" IS NULL OR "min_stock" >= 0)'),
      ('tech_cards', 'tech_cards_batch_portions_check', 'CHECK ("batch_portions" BETWEEN 1 AND 1000)'),
      ('tech_card_items', 'tech_card_items_source_check', 'CHECK ("ingredient_id" IS NOT NULL OR ("name" IS NOT NULL AND "unit" IN (''kg'', ''l'', ''pcs'') AND "unit_cost" >= 0))'),
      ('supply_requests', 'supply_requests_status_check', 'CHECK ("status" IN (''new'', ''review'', ''approved'', ''rejected'', ''partial'', ''done''))'),
      ('supply_requests', 'supply_requests_created_by_fkey', 'FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL'),
      ('supply_requests', 'supply_requests_decided_by_fkey', 'FOREIGN KEY ("decided_by") REFERENCES "profiles"("id") ON DELETE SET NULL'),
      ('supply_request_items', 'supply_request_items_request_id_fkey', 'FOREIGN KEY ("request_id") REFERENCES "supply_requests"("id") ON DELETE CASCADE'),
      ('supply_request_items', 'supply_request_items_ingredient_id_fkey', 'FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT'),
      ('supply_request_items', 'supply_request_items_unit_check', 'CHECK ("unit" IN (''kg'', ''l'', ''pcs''))'),
      ('supply_request_items', 'supply_request_items_quantity_check', 'CHECK ("quantity" > 0)'),
      ('supply_request_items', 'supply_request_items_received_check', 'CHECK ("received" >= 0)'),
      ('stock_operations', 'stock_operations_type_check', 'CHECK ("type" IN (''receipt'', ''adjustment'', ''writeoff'', ''cooking''))'),
      ('stock_operations', 'stock_operations_profile_id_fkey', 'FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL'),
      ('stock_operations', 'stock_operations_request_id_fkey', 'FOREIGN KEY ("request_id") REFERENCES "supply_requests"("id") ON DELETE RESTRICT'),
      ('stock_operations', 'stock_operations_kitchen_operation_id_fkey', 'FOREIGN KEY ("kitchen_operation_id") REFERENCES "kitchen_operations"("id") ON DELETE RESTRICT'),
      ('stock_movements', 'stock_movements_operation_id_fkey', 'FOREIGN KEY ("operation_id") REFERENCES "stock_operations"("id") ON DELETE RESTRICT'),
      ('stock_movements', 'stock_movements_ingredient_id_fkey', 'FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT'),
      ('stock_movements', 'stock_movements_request_item_id_fkey', 'FOREIGN KEY ("request_item_id") REFERENCES "supply_request_items"("id") ON DELETE RESTRICT'),
      ('stock_movements', 'stock_movements_quantity_check', 'CHECK ("quantity" <> 0)'),
      ('stock_movements', 'stock_movements_balance_check', 'CHECK ("balance_after" >= 0)')
    ) AS t(tbl, name, def)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', c.tbl, c.name, c.def);
    END IF;
  END LOOP;
END $$;

ALTER TABLE "supply_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supply_request_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_operations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;
