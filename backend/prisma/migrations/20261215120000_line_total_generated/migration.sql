DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'order_items'
      AND column_name = 'line_total'
      AND is_generated = 'NEVER'
  ) THEN
    ALTER TABLE "order_items" DROP COLUMN "line_total";
    ALTER TABLE "order_items"
      ADD COLUMN "line_total" NUMERIC GENERATED ALWAYS AS (("quantity")::numeric * "unit_price") STORED;
  END IF;
END $$;
