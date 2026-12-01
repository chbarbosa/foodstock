BEGIN;

SET LOCAL search_path = public, pg_catalog;

-- CreateEnum
CREATE TYPE "membership_role" AS ENUM ('MANAGER', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "inventory_unit" AS ENUM ('UNIT', 'KG', 'G', 'L', 'ML');

-- CreateEnum
CREATE TYPE "movement_type" AS ENUM ('RECEIPT', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('INVENTORY_LOW_STOCK');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restaurants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "restaurants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "user_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "role" "membership_role" NOT NULL,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("user_id","restaurant_id")
);

-- CreateTable
CREATE TABLE "ingredients" (
    "restaurant_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "unit" "inventory_unit" NOT NULL,
    "quantity" DECIMAL(15,3) NOT NULL DEFAULT 0,
    "minimum_stock" DECIMAL(15,3) NOT NULL,

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("restaurant_id","id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "restaurant_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ingredient_id" UUID NOT NULL,
    "performed_by" UUID NOT NULL,
    "type" "movement_type" NOT NULL,
    "quantity" DECIMAL(15,3) NOT NULL,
    "unit" "inventory_unit" NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("restaurant_id","id")
);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "restaurant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "type" "movement_type" NOT NULL,
    "quantity" DECIMAL(15,3) NOT NULL,
    "response" JSONB,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("restaurant_id","user_id","key")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "restaurant_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "claim_token" UUID,
    "claimed_until" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_events" (
    "restaurant_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("restaurant_id","event_id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "restaurant_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ingredient_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "type" "notification_type" NOT NULL DEFAULT 'INVENTORY_LOW_STOCK',
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("restaurant_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "memberships_restaurant_id_idx" ON "memberships"("restaurant_id");

-- CreateIndex
CREATE INDEX "ingredients_restaurant_id_name_id_idx" ON "ingredients"("restaurant_id", "name", "id");

-- CreateIndex
CREATE INDEX "stock_movements_restaurant_id_ingredient_id_recorded_at_id_idx" ON "stock_movements"("restaurant_id", "ingredient_id", "recorded_at", "id");

-- CreateIndex
CREATE INDEX "stock_movements_performed_by_idx" ON "stock_movements"("performed_by");

-- CreateIndex
CREATE INDEX "idempotency_records_user_id_idx" ON "idempotency_records"("user_id");

-- CreateIndex
CREATE INDEX "idempotency_records_restaurant_id_ingredient_id_idx" ON "idempotency_records"("restaurant_id", "ingredient_id");

-- CreateIndex
CREATE INDEX "outbox_events_restaurant_id_ingredient_id_idx" ON "outbox_events"("restaurant_id", "ingredient_id");

-- CreateIndex
CREATE INDEX "outbox_events_delivered_at_available_at_id_idx" ON "outbox_events"("delivered_at", "available_at", "id");

-- CreateIndex
CREATE INDEX "notifications_restaurant_id_occurred_at_id_idx" ON "notifications"("restaurant_id", "occurred_at", "id");

-- CreateIndex
CREATE INDEX "notifications_restaurant_id_ingredient_id_occurred_at_id_idx" ON "notifications"("restaurant_id", "ingredient_id", "occurred_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_restaurant_id_event_id_key" ON "notifications"("restaurant_id", "event_id");

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_restaurant_id_ingredient_id_fkey" FOREIGN KEY ("restaurant_id", "ingredient_id") REFERENCES "ingredients"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_performed_by_fkey" FOREIGN KEY ("performed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_restaurant_id_ingredient_id_fkey" FOREIGN KEY ("restaurant_id", "ingredient_id") REFERENCES "ingredients"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_restaurant_id_ingredient_id_fkey" FOREIGN KEY ("restaurant_id", "ingredient_id") REFERENCES "ingredients"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "processed_events" ADD CONSTRAINT "processed_events_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_restaurant_id_ingredient_id_fkey" FOREIGN KEY ("restaurant_id", "ingredient_id") REFERENCES "ingredients"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_restaurant_id_event_id_fkey" FOREIGN KEY ("restaurant_id", "event_id") REFERENCES "processed_events"("restaurant_id", "event_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- NUMERIC accepts NaN; the upper bounds exclude it as well as non-finite values.
ALTER TABLE restaurants ADD CONSTRAINT restaurants_name_not_blank CHECK (name ~ '[^[:space:]]');
ALTER TABLE ingredients
  ADD CONSTRAINT ingredients_name_not_blank CHECK (name ~ '[^[:space:]]'),
  ADD CONSTRAINT ingredients_quantity_range CHECK (quantity BETWEEN 0 AND 999999999999.999),
  ADD CONSTRAINT ingredients_minimum_stock_range CHECK (minimum_stock BETWEEN 0 AND 999999999999.999);
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_quantity_range
  CHECK (quantity > 0 AND quantity <= 999999999999.999);
ALTER TABLE idempotency_records
  ADD CONSTRAINT idempotency_records_quantity_range CHECK (quantity > 0 AND quantity <= 999999999999.999),
  ADD CONSTRAINT idempotency_records_response_object CHECK (response IS NULL OR jsonb_typeof(response) = 'object');
ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_envelope_identity CHECK ((
    payload->>'eventId' = id::text AND
    payload->>'restaurantId' = restaurant_id::text AND
    payload->>'ingredientId' = ingredient_id::text AND
    payload->'eventType' = '"InventoryLowStockEvent"'::jsonb AND
    payload->'eventVersion' = '1'::jsonb
  ) IS TRUE),
  ADD CONSTRAINT outbox_events_attempt_count CHECK (attempt_count >= 0),
  ADD CONSTRAINT outbox_events_claim_pair CHECK ((claim_token IS NULL) = (claimed_until IS NULL)),
  ADD CONSTRAINT outbox_events_delivered_unclaimed CHECK (delivered_at IS NULL OR claim_token IS NULL);

-- A custom setting can be NULL or empty after a transaction ends. Invalid
-- values must also deny access without raising a UUID cast error.
CREATE FUNCTION foodstock_context_uuid(setting_name text) RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN setting_value ~ '\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\Z'
    THEN setting_value::uuid END
  FROM (SELECT current_setting(setting_name, true)) AS context(setting_value)
$$;
REVOKE ALL ON FUNCTION foodstock_context_uuid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION foodstock_context_uuid(text) TO foodstock_runtime;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE restaurants FORCE ROW LEVEL SECURITY;
ALTER TABLE ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingredients FORCE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records FORCE ROW LEVEL SECURITY;
ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events FORCE ROW LEVEL SECURITY;
ALTER TABLE processed_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE processed_events FORCE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;

CREATE POLICY memberships_read_self ON memberships FOR SELECT TO foodstock_runtime
  USING (user_id = (SELECT public.foodstock_context_uuid('app.user_id')));
CREATE POLICY restaurants_tenant ON restaurants TO foodstock_runtime
  USING (id = (SELECT public.foodstock_context_uuid('app.restaurant_id')));
CREATE POLICY ingredients_tenant ON ingredients TO foodstock_runtime
  USING (restaurant_id = (SELECT public.foodstock_context_uuid('app.restaurant_id')));
CREATE POLICY movements_read_tenant ON stock_movements FOR SELECT TO foodstock_runtime
  USING (restaurant_id = (SELECT public.foodstock_context_uuid('app.restaurant_id')));
CREATE POLICY movements_insert_actor ON stock_movements FOR INSERT TO foodstock_runtime
  WITH CHECK (
    restaurant_id = (SELECT public.foodstock_context_uuid('app.restaurant_id'))
    AND performed_by = (SELECT public.foodstock_context_uuid('app.user_id'))
  );
CREATE POLICY idempotency_scope ON idempotency_records AS RESTRICTIVE TO foodstock_runtime
  USING (
    restaurant_id = (SELECT public.foodstock_context_uuid('app.restaurant_id'))
    AND user_id = (SELECT public.foodstock_context_uuid('app.user_id'))
  );
CREATE POLICY idempotency_read ON idempotency_records FOR SELECT TO foodstock_runtime USING (true);
CREATE POLICY idempotency_claim ON idempotency_records FOR INSERT TO foodstock_runtime
  WITH CHECK (response IS NULL);
CREATE POLICY idempotency_complete ON idempotency_records FOR UPDATE TO foodstock_runtime
  USING (response IS NULL) WITH CHECK (response IS NOT NULL);
CREATE POLICY outbox_runtime_tenant ON outbox_events TO foodstock_runtime
  USING (restaurant_id = (SELECT public.foodstock_context_uuid('app.restaurant_id')));
CREATE POLICY outbox_dispatcher_read ON outbox_events FOR SELECT TO foodstock_dispatcher
  USING (true);
CREATE POLICY outbox_dispatcher_update ON outbox_events FOR UPDATE TO foodstock_dispatcher
  USING (delivered_at IS NULL) WITH CHECK (true);
CREATE POLICY processed_events_tenant ON processed_events TO foodstock_runtime
  USING (restaurant_id = (SELECT public.foodstock_context_uuid('app.restaurant_id')));
CREATE POLICY notifications_tenant ON notifications TO foodstock_runtime
  USING (restaurant_id = (SELECT public.foodstock_context_uuid('app.restaurant_id')));

-- The bootstrap grants schema ownership only to the migration role. Keep
-- protected data access and mutations explicit for each application login.
GRANT SELECT ON memberships, restaurants, ingredients, stock_movements,
  idempotency_records, outbox_events, processed_events, notifications TO foodstock_runtime;
GRANT UPDATE (name) ON restaurants TO foodstock_runtime;
GRANT INSERT (restaurant_id, id, name, unit, minimum_stock),
  UPDATE (name, quantity, minimum_stock) ON ingredients TO foodstock_runtime;
GRANT INSERT ON stock_movements, processed_events, notifications TO foodstock_runtime;
GRANT INSERT (restaurant_id, user_id, key, ingredient_id, type, quantity),
  UPDATE (response) ON idempotency_records TO foodstock_runtime;
GRANT INSERT (id, restaurant_id, ingredient_id, payload) ON outbox_events TO foodstock_runtime;
GRANT SELECT (id, restaurant_id, payload, available_at, attempt_count, claim_token, claimed_until, delivered_at),
  UPDATE (available_at, attempt_count, claim_token, claimed_until, delivered_at)
  ON outbox_events TO foodstock_dispatcher;

COMMIT;
