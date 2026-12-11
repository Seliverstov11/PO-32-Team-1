ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMPTZ(6);

CREATE TABLE IF NOT EXISTS "shifts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "number" SERIAL NOT NULL,
  "status" VARCHAR NOT NULL DEFAULT 'open',
  "opening_cash" DECIMAL(12,2) NOT NULL,
  "opened_by" UUID,
  "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "open_key" UUID NOT NULL,
  "closed_by" UUID,
  "closed_at" TIMESTAMPTZ(6),
  "close_key" UUID,
  "cash_sales" DECIMAL(12,2),
  "kaspi_sales" DECIMAL(12,2),
  "expected_cash" DECIMAL(12,2),
  "counted_cash" DECIMAL(12,2),
  "difference" DECIMAL(12,2),
  "close_note" TEXT,
  CONSTRAINT "shifts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shifts_status_check" CHECK ("status" IN ('open', 'closed')),
  CONSTRAINT "shifts_opening_cash_check" CHECK ("opening_cash" >= 0),
  CONSTRAINT "shifts_counted_cash_check" CHECK ("counted_cash" IS NULL OR "counted_cash" >= 0),
  CONSTRAINT "shifts_opened_by_fkey" FOREIGN KEY ("opened_by") REFERENCES "profiles"("id") ON DELETE SET NULL,
  CONSTRAINT "shifts_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "profiles"("id") ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "shifts_number_key" ON "shifts"("number");
CREATE UNIQUE INDEX IF NOT EXISTS "shifts_open_key_key" ON "shifts"("open_key");
CREATE UNIQUE INDEX IF NOT EXISTS "shifts_close_key_key" ON "shifts"("close_key");
CREATE UNIQUE INDEX IF NOT EXISTS "shifts_single_open" ON "shifts"(("status")) WHERE "status" = 'open';

CREATE TABLE IF NOT EXISTS "cash_movements" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "shift_id" UUID NOT NULL,
  "type" VARCHAR NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "profile_id" UUID,
  "idempotency_key" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cash_movements_type_check" CHECK ("type" IN ('deposit', 'withdrawal')),
  CONSTRAINT "cash_movements_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "cash_movements_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT,
  CONSTRAINT "cash_movements_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "cash_movements_idempotency_key_key" ON "cash_movements"("idempotency_key");
CREATE INDEX IF NOT EXISTS "cash_movements_shift_id_created_at_idx" ON "cash_movements"("shift_id", "created_at");

ALTER TABLE "shifts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cash_movements" ENABLE ROW LEVEL SECURITY;
