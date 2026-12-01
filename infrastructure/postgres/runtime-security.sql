-- Run on one connection logged in directly as foodstock_runtime.
DO $$
BEGIN
  IF current_user <> 'foodstock_runtime' OR session_user <> current_user THEN
    RAISE EXCEPTION 'Expected a direct runtime login';
  END IF;
END;
$$;

BEGIN;
DO $$
DECLARE
  table_name text;
  row_count integer;
  setting_value text;
BEGIN
  FOREACH setting_value IN ARRAY ARRAY[NULL, '', 'not-a-uuid', 'ffffffff-ffff-ffff-ffff-ffffffffffff']::text[] LOOP
    IF setting_value IS NOT NULL THEN
      PERFORM set_config('app.user_id', setting_value, true);
      PERFORM set_config('app.restaurant_id', setting_value, true);
    END IF;
    FOREACH table_name IN ARRAY ARRAY['memberships', 'restaurants', 'ingredients', 'stock_movements',
      'idempotency_records', 'outbox_events', 'processed_events', 'notifications'] LOOP
      EXECUTE format('SELECT count(*) FROM %I', table_name) INTO row_count;
      IF row_count <> 0 THEN
        RAISE EXCEPTION 'Missing or invalid context exposed rows in %', table_name;
      END IF;
    END LOOP;
    BEGIN
      INSERT INTO ingredients (restaurant_id, name, unit, minimum_stock)
      VALUES ('10000000-0000-0000-0000-000000000001', 'Forbidden', 'KG', 0);
      RAISE EXCEPTION 'Missing or invalid tenant context allowed an insert';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    UPDATE ingredients SET name = 'Forbidden';
    IF FOUND THEN RAISE EXCEPTION 'Missing or invalid tenant context allowed an update'; END IF;
  END LOOP;
END;
$$;
ROLLBACK;

BEGIN;
SET LOCAL app.user_id = '00000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF (SELECT array_agg(role ORDER BY restaurant_id) FROM memberships)
      IS DISTINCT FROM ARRAY['MANAGER', 'EMPLOYEE']::membership_role[]
      OR EXISTS (SELECT FROM memberships WHERE user_id <> current_setting('app.user_id')::uuid)
      OR EXISTS (SELECT FROM restaurants) THEN
    RAISE EXCEPTION 'Discovery must show only the subject memberships before setting tenant context';
  END IF;
END;
$$;
SET LOCAL app.restaurant_id = '10000000-0000-0000-0000-000000000001';
DO $$
DECLARE
  tenant_a constant uuid := '10000000-0000-0000-0000-000000000001';
  tenant_b constant uuid := '10000000-0000-0000-0000-000000000002';
  ingredient_a constant uuid := '20000000-0000-0000-0000-000000000001';
  ingredient_b constant uuid := '20000000-0000-0000-0000-000000000002';
  user_a constant uuid := '00000000-0000-0000-0000-000000000001';
  user_b constant uuid := '00000000-0000-0000-0000-000000000002';
  event_b constant uuid := '40000000-0000-0000-0000-000000000002';
  new_event constant uuid := '40000000-0000-0000-0000-000000000003';
  new_key constant uuid := '50000000-0000-0000-0000-000000000002';
  table_name text;
  visible_tenants uuid[];
  target_id uuid;
  fk_detail text;
  foreign_detail text;
  denied_sql text;
  invalid_quantity numeric;
  envelope jsonb;
BEGIN
  IF (SELECT array_agg(id) FROM restaurants) IS DISTINCT FROM ARRAY[tenant_a] THEN
    RAISE EXCEPTION 'Restaurant read escaped tenant scope';
  END IF;
  FOREACH table_name IN ARRAY ARRAY['ingredients', 'stock_movements', 'idempotency_records',
    'outbox_events', 'processed_events', 'notifications'] LOOP
    EXECUTE format('SELECT array_agg(restaurant_id) FROM %I', table_name) INTO visible_tenants;
    IF visible_tenants IS DISTINCT FROM ARRAY[tenant_a] THEN
      RAISE EXCEPTION 'Unfiltered read had the wrong scope in %', table_name;
    END IF;
  END LOOP;

  UPDATE restaurants SET name = name WHERE id = tenant_a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authorized restaurant update failed'; END IF;
  UPDATE ingredients SET name = name WHERE restaurant_id = tenant_b;
  IF FOUND THEN RAISE EXCEPTION 'Cross-tenant update succeeded'; END IF;

  FOREACH denied_sql IN ARRAY ARRAY[
    format('INSERT INTO ingredients (restaurant_id,name,unit,minimum_stock) VALUES (%L,''Forbidden'',''KG'',0)', tenant_b),
    format('UPDATE ingredients SET restaurant_id = %L WHERE id = %L', tenant_b, ingredient_a),
    format('DELETE FROM ingredients WHERE restaurant_id = %L', tenant_b),
    format('INSERT INTO processed_events (restaurant_id,event_id) VALUES (%L,%L)', tenant_b, event_b),
    format('INSERT INTO notifications (restaurant_id,ingredient_id,event_id,occurred_at) VALUES (%L,%L,%L,now())', tenant_b, ingredient_b, event_b),
    format('INSERT INTO stock_movements (restaurant_id,ingredient_id,performed_by,type,quantity,unit) VALUES (%L,%L,%L,''RECEIPT'',1,''KG'')', tenant_a, ingredient_a, user_b),
    format('INSERT INTO idempotency_records (restaurant_id,user_id,key,ingredient_id,type,quantity) VALUES (%L,%L,%L,%L,''RECEIPT'',1)', tenant_a, user_b, new_key, ingredient_a),
    'SELECT password_hash FROM users',
    'UPDATE memberships SET role = ''MANAGER''',
    'UPDATE outbox_events SET delivered_at = now()',
    'ALTER TABLE ingredients DISABLE ROW LEVEL SECURITY',
    'SET ROLE foodstock_migration',
    'SET ROLE foodstock_dispatcher',
    'SET ROLE foodstock_admin'
  ] LOOP
    BEGIN
      EXECUTE denied_sql;
      RAISE EXCEPTION 'Runtime operation unexpectedly allowed: %', denied_sql;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;

  FOREACH target_id IN ARRAY ARRAY[ingredient_b, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid] LOOP
    BEGIN
      INSERT INTO stock_movements (restaurant_id, ingredient_id, performed_by, type, quantity, unit)
      VALUES (tenant_a, target_id, user_a, 'RECEIPT', 1, 'KG');
      RAISE EXCEPTION 'Invalid ingredient reference was accepted';
    EXCEPTION WHEN foreign_key_violation THEN
      GET STACKED DIAGNOSTICS fk_detail = PG_EXCEPTION_DETAIL;
      IF foreign_detail IS NULL THEN
        foreign_detail := replace(fk_detail, target_id::text, '<ingredient>');
      ELSIF foreign_detail IS DISTINCT FROM replace(fk_detail, target_id::text, '<ingredient>') THEN
        RAISE EXCEPTION 'Foreign and missing targets produced distinguishable constraint details';
      END IF;
    END;
  END LOOP;
  BEGIN
    INSERT INTO notifications (restaurant_id, ingredient_id, event_id, occurred_at)
    VALUES (tenant_a, ingredient_a, event_b, now());
    RAISE EXCEPTION 'Notification referenced another tenant processed event';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  FOREACH invalid_quantity IN ARRAY ARRAY[-0.001, 'NaN'::numeric, 'Infinity'::numeric, 1000000000000] LOOP
    BEGIN
      UPDATE ingredients SET quantity = invalid_quantity WHERE id = ingredient_a;
      RAISE EXCEPTION 'Invalid stock quantity was accepted';
    EXCEPTION WHEN check_violation OR numeric_value_out_of_range THEN NULL;
    END;
    BEGIN
      UPDATE ingredients SET minimum_stock = invalid_quantity WHERE id = ingredient_a;
      RAISE EXCEPTION 'Invalid threshold was accepted';
    EXCEPTION WHEN check_violation OR numeric_value_out_of_range THEN NULL;
    END;
  END LOOP;
  FOREACH invalid_quantity IN ARRAY ARRAY[0, -0.001, 'NaN'::numeric] LOOP
    BEGIN
      INSERT INTO stock_movements (restaurant_id, ingredient_id, performed_by, type, quantity, unit)
      VALUES (tenant_a, ingredient_a, user_a, 'RECEIPT', invalid_quantity, 'KG');
      RAISE EXCEPTION 'Invalid movement quantity was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  BEGIN
    UPDATE ingredients SET name = E' \t' WHERE id = ingredient_a;
    RAISE EXCEPTION 'Blank name was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO ingredients (restaurant_id, name, unit, minimum_stock)
    VALUES (tenant_a, 'Unsupported unit', 'OZ', 0);
    RAISE EXCEPTION 'Unsupported unit was accepted';
  EXCEPTION WHEN invalid_text_representation THEN NULL;
  END;

  UPDATE ingredients SET quantity = 999999999999.999 WHERE id = ingredient_a;
  IF (SELECT quantity::text FROM ingredients WHERE id = ingredient_a) <> '999999999999.999' THEN
    RAISE EXCEPTION 'Maximum quantity did not round trip exactly';
  END IF;
  INSERT INTO ingredients (restaurant_id, name, unit, minimum_stock)
  VALUES (tenant_a, 'Temporary ingredient', 'KG', 0.001);
  IF (SELECT quantity::text FROM ingredients WHERE name = 'Temporary ingredient') <> '0.000' THEN
    RAISE EXCEPTION 'New ingredient did not default to zero stock';
  END IF;
  INSERT INTO stock_movements (restaurant_id, ingredient_id, performed_by, type, quantity, unit)
  VALUES (tenant_a, ingredient_a, user_a, 'WITHDRAWAL', 0.001, 'KG');

  INSERT INTO idempotency_records (restaurant_id, user_id, key, ingredient_id, type, quantity)
  VALUES (tenant_a, user_a, new_key, ingredient_a, 'RECEIPT', 0.100);
  INSERT INTO idempotency_records (restaurant_id, user_id, key, ingredient_id, type, quantity)
  VALUES (tenant_a, user_a, new_key, ingredient_a, 'RECEIPT', 0.100)
  ON CONFLICT (restaurant_id, user_id, key) DO NOTHING;
  IF FOUND THEN RAISE EXCEPTION 'A duplicate key was inserted'; END IF;
  UPDATE idempotency_records SET response = '{"quantityAfter":"0.100"}' WHERE key = new_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Could not complete the idempotency claim'; END IF;
  UPDATE idempotency_records SET response = '{}' WHERE key = new_key;
  IF FOUND THEN RAISE EXCEPTION 'An existing idempotency result was overwritten'; END IF;

  SELECT jsonb_set(payload, '{eventId}', to_jsonb(new_event)) INTO STRICT envelope FROM outbox_events;
  BEGIN
    INSERT INTO outbox_events (id, restaurant_id, ingredient_id, payload)
    VALUES (new_event, tenant_b, ingredient_b, envelope);
    RAISE EXCEPTION 'Runtime inserted an outbox event into another tenant';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO outbox_events (id, restaurant_id, ingredient_id, payload)
    VALUES (new_event, tenant_a, ingredient_a, envelope - 'restaurantId');
    RAISE EXCEPTION 'Runtime inserted an outbox event with a mismatched envelope';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO outbox_events (id, restaurant_id, ingredient_id, payload)
  VALUES (new_event, tenant_a, ingredient_a, envelope);

  INSERT INTO processed_events (restaurant_id, event_id) VALUES (tenant_a, new_event);
  INSERT INTO processed_events (restaurant_id, event_id) VALUES (tenant_a, new_event)
  ON CONFLICT (restaurant_id, event_id) DO NOTHING;
  IF FOUND THEN RAISE EXCEPTION 'A delivered event was processed twice'; END IF;
  INSERT INTO notifications (restaurant_id, ingredient_id, event_id, occurred_at)
  VALUES (tenant_a, ingredient_a, new_event, now());
  BEGIN
    INSERT INTO notifications (restaurant_id, ingredient_id, event_id, occurred_at)
    VALUES (tenant_a, ingredient_a, new_event, now());
    RAISE EXCEPTION 'A second notification was inserted for an event';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  PERFORM set_config('app.user_id', user_b::text, true);
  IF EXISTS (SELECT FROM idempotency_records) THEN
    RAISE EXCEPTION 'Another member could read the original idempotency result';
  END IF;
END;
$$;
ROLLBACK;

-- Keep the same connection for the rest of the context lifecycle checks.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT FROM memberships) OR EXISTS (SELECT FROM ingredients) THEN
    RAISE EXCEPTION 'User or restaurant context survived rollback';
  END IF;
END;
$$;
SET LOCAL app.user_id = '00000000-0000-0000-0000-000000000002';
SET LOCAL app.restaurant_id = '10000000-0000-0000-0000-000000000002';
DO $$
BEGIN
  IF (SELECT array_agg(restaurant_id) FROM memberships)
      IS DISTINCT FROM ARRAY['10000000-0000-0000-0000-000000000002'::uuid]
      OR (SELECT array_agg(name::text) FROM ingredients) IS DISTINCT FROM ARRAY['Rice']
      OR (SELECT count(*) FROM idempotency_records) <> 1 THEN
    RAISE EXCEPTION 'Second subject did not get a fresh tenant scope';
  END IF;
END;
$$;
COMMIT;

BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT FROM memberships) OR EXISTS (SELECT FROM ingredients) THEN
    RAISE EXCEPTION 'User or restaurant context survived commit';
  END IF;
  BEGIN
    INSERT INTO processed_events (restaurant_id, event_id)
    VALUES ('10000000-0000-0000-0000-000000000002', gen_random_uuid());
    RAISE EXCEPTION 'A tenant write succeeded after commit without fresh context';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
SET LOCAL app.user_id = '00000000-0000-0000-0000-000000000001';
SET LOCAL app.restaurant_id = '10000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF (SELECT count(*) FROM memberships) <> 2
      OR (SELECT array_agg(name::text) FROM ingredients) IS DISTINCT FROM ARRAY['Flour']
      OR (SELECT quantity::text FROM ingredients) <> '1.000'
      OR (SELECT count(*) FROM stock_movements) <> 1
      OR (SELECT count(*) FROM idempotency_records) <> 1
      OR (SELECT count(*) FROM outbox_events) <> 1
      OR (SELECT count(*) FROM processed_events) <> 1
      OR (SELECT count(*) FROM notifications) <> 1 THEN
    RAISE EXCEPTION 'Fresh scope or rollback of tenant writes failed';
  END IF;
END;
$$;
ROLLBACK;
