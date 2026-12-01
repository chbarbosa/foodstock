-- Load as the local administrator into an empty, synthetic database.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT FROM users) OR EXISTS (SELECT FROM restaurants) THEN
    RAISE EXCEPTION 'Synthetic fixtures require an empty FoodStock database';
  END IF;
END;
$$;

INSERT INTO users (id, email, password_hash) VALUES
  ('00000000-0000-0000-0000-000000000001', 'manager@example.invalid', '!'),
  ('00000000-0000-0000-0000-000000000002', 'employee@example.invalid', '!');

INSERT INTO restaurants (id, name) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Test Kitchen A'),
  ('10000000-0000-0000-0000-000000000002', 'Test Kitchen B');

INSERT INTO memberships (user_id, restaurant_id, role) VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'MANAGER'),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'EMPLOYEE'),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'EMPLOYEE');

INSERT INTO ingredients (restaurant_id, id, name, unit, quantity, minimum_stock) VALUES
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Flour', 'KG', 1.000, 1.000),
  ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'Rice', 'KG', 1.000, 1.000);

INSERT INTO stock_movements (restaurant_id, id, ingredient_id, performed_by, type, quantity, unit, recorded_at)
SELECT i.restaurant_id, ('30000000-0000-0000-0000-00000000000' || right(i.id::text, 1))::uuid,
  i.id, ('00000000-0000-0000-0000-00000000000' || right(i.id::text, 1))::uuid,
  'WITHDRAWAL', 0.001, i.unit, '2026-01-01T00:00:00Z'
FROM ingredients AS i;

INSERT INTO outbox_events (id, restaurant_id, ingredient_id, payload)
SELECT event_id, m.restaurant_id, m.ingredient_id, jsonb_build_object(
  'eventId', event_id, 'eventType', 'InventoryLowStockEvent', 'eventVersion', 1,
  'restaurantId', m.restaurant_id, 'ingredientId', m.ingredient_id,
  'triggerType', 'INVENTORY_MOVEMENT', 'triggeringOperationId', m.id,
  'previousQuantity', '1.001', 'currentQuantity', '1.000',
  'previousMinimumStock', '1.000', 'currentMinimumStock', '1.000',
  'unit', m.unit, 'occurredAt', '2026-01-01T00:00:00Z'
)
FROM stock_movements AS m
CROSS JOIN LATERAL (VALUES (('40000000-0000-0000-0000-00000000000' || right(m.id::text, 1))::uuid)) AS e(event_id);

-- Historical notifications can coexist with an outbox row awaiting acknowledgment.
INSERT INTO processed_events (restaurant_id, event_id)
SELECT restaurant_id, id FROM outbox_events;

INSERT INTO notifications (restaurant_id, ingredient_id, event_id, occurred_at)
SELECT restaurant_id, ingredient_id, id, (payload->>'occurredAt')::timestamptz FROM outbox_events;

INSERT INTO idempotency_records (restaurant_id, user_id, key, ingredient_id, type, quantity, response)
SELECT restaurant_id, performed_by, '50000000-0000-0000-0000-000000000001', ingredient_id, type, quantity,
  jsonb_build_object('quantityAfter', '1.000', 'movement', jsonb_build_object(
    'movementId', id, 'restaurantId', restaurant_id, 'ingredientId', ingredient_id,
    'type', type, 'quantity', quantity::text, 'unit', unit, 'recordedAt', '2026-01-01T00:00:00Z', 'performedBy', performed_by
  ))
FROM stock_movements;

COMMIT;
