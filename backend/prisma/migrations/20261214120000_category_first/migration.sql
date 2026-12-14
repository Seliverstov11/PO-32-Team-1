-- Категория супов называется «Первое». Переименовываем запись, id остаётся прежним, поэтому блюда не теряют связь.
-- Если «Первое» уже есть (например, создана вручную), переносим блюда в неё и выключаем «Первые» вместо удаления.
DO $$
DECLARE
  old_id UUID;
  new_id UUID;
BEGIN
  SELECT "id" INTO old_id FROM "categories" WHERE "name" = 'Первые';
  SELECT "id" INTO new_id FROM "categories" WHERE "name" = 'Первое';
  IF old_id IS NULL THEN
    RETURN;
  END IF;
  IF new_id IS NULL THEN
    UPDATE "categories" SET "name" = 'Первое' WHERE "id" = old_id;
  ELSE
    UPDATE "dishes" SET "category_id" = new_id WHERE "category_id" = old_id;
    UPDATE "categories" SET "is_active" = false WHERE "id" = old_id;
  END IF;
END $$;
