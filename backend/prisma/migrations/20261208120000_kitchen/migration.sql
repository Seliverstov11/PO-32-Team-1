-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "availability_changed_at" TIMESTAMPTZ(6),
ADD COLUMN     "available_quantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "is_combo" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "menu_days" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "daily_plan" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "menu_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_items" (
    "id" UUID NOT NULL,
    "menu_day_id" UUID NOT NULL,
    "dish_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "added_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "break_plans" (
    "id" UUID NOT NULL,
    "menu_day_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "expected_visitors" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "break_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendations" (
    "id" UUID NOT NULL,
    "break_plan_id" UUID NOT NULL,
    "dish_id" UUID,
    "title" TEXT NOT NULL,
    "portions" INTEGER,
    "reason" TEXT NOT NULL,
    "is_urgent" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kitchen_operations" (
    "id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "type" VARCHAR NOT NULL,
    "dish_id" UUID NOT NULL,
    "profile_id" UUID,
    "amount" INTEGER,
    "available" BOOLEAN,
    "applied" BOOLEAN NOT NULL,
    "result_quantity" INTEGER NOT NULL,
    "result_available" BOOLEAN NOT NULL,
    "client_created_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kitchen_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "menu_days_date_key" ON "menu_days"("date");

-- CreateIndex
CREATE UNIQUE INDEX "menu_items_menu_day_id_dish_id_key" ON "menu_items"("menu_day_id", "dish_id");

-- CreateIndex
CREATE INDEX "break_plans_menu_day_id_starts_at_idx" ON "break_plans"("menu_day_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "kitchen_operations_idempotency_key_key" ON "kitchen_operations"("idempotency_key");

-- CreateIndex
CREATE INDEX "kitchen_operations_dish_id_created_at_idx" ON "kitchen_operations"("dish_id", "created_at");

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_menu_day_id_fkey" FOREIGN KEY ("menu_day_id") REFERENCES "menu_days"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_plans" ADD CONSTRAINT "break_plans_menu_day_id_fkey" FOREIGN KEY ("menu_day_id") REFERENCES "menu_days"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_break_plan_id_fkey" FOREIGN KEY ("break_plan_id") REFERENCES "break_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kitchen_operations" ADD CONSTRAINT "kitchen_operations_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kitchen_operations" ADD CONSTRAINT "kitchen_operations_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- CreateConstraints
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_available_quantity_check" CHECK ("available_quantity" >= 0);
ALTER TABLE "menu_days" ADD CONSTRAINT "menu_days_daily_plan_check" CHECK ("daily_plan" >= 0);
ALTER TABLE "break_plans" ADD CONSTRAINT "break_plans_visitors_check" CHECK ("expected_visitors" IS NULL OR "expected_visitors" >= 0);
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_portions_check" CHECK ("portions" IS NULL OR "portions" > 0);
ALTER TABLE "kitchen_operations" ADD CONSTRAINT "kitchen_operations_amount_check" CHECK ("amount" IS NULL OR "amount" > 0);
ALTER TABLE "kitchen_operations" ADD CONSTRAINT "kitchen_operations_type_check" CHECK ("type" IN ('restock', 'availability'));

-- EnableRowLevelSecurity
ALTER TABLE "menu_days" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "break_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recommendations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_operations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "settings" ENABLE ROW LEVEL SECURITY;
