-- История цен блюд. Триггер записывает каждое изменение цены, в том числе сделанное вручную в Supabase.
-- По ней сервер принимает чек по цене, которую видел кассир, если эта цена действительно действовала.
CREATE TABLE IF NOT EXISTS "dish_price_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dish_id" UUID NOT NULL,
    "old_price" DECIMAL NOT NULL,
    "new_price" DECIMAL NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "dish_price_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "dish_price_history_dish_id_changed_at_idx" ON "dish_price_history"("dish_id", "changed_at");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dish_price_history_dish_id_fkey') THEN
    ALTER TABLE "dish_price_history" ADD CONSTRAINT "dish_price_history_dish_id_fkey"
      FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION "log_dish_price_change"() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO "dish_price_history" ("dish_id", "old_price", "new_price") VALUES (NEW."id", OLD."price", NEW."price");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "dishes_price_history" ON "dishes";
CREATE TRIGGER "dishes_price_history"
  AFTER UPDATE OF "price" ON "dishes"
  FOR EACH ROW
  WHEN (OLD."price" IS DISTINCT FROM NEW."price")
  EXECUTE FUNCTION "log_dish_price_change"();
