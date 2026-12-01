-- Run on one connection logged in directly as foodstock_dispatcher.
BEGIN;
DO $$
DECLARE
  first_event constant uuid := '40000000-0000-0000-0000-000000000001';
  denied_sql text;
BEGIN
  IF current_user <> 'foodstock_dispatcher' OR session_user <> current_user THEN
    RAISE EXCEPTION 'Expected a direct dispatcher login';
  END IF;
  IF (SELECT count(DISTINCT restaurant_id) FROM outbox_events WHERE delivered_at IS NULL) <> 2
      OR EXISTS (SELECT FROM outbox_events WHERE payload->>'eventId' <> id::text) THEN
    RAISE EXCEPTION 'Dispatcher could not read valid pending events across tenants';
  END IF;

  UPDATE outbox_events SET attempt_count = attempt_count + 1, claim_token = gen_random_uuid(),
    claimed_until = now() + interval '1 minute' WHERE id = first_event;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispatcher could not claim an event'; END IF;
  UPDATE outbox_events SET available_at = now() + interval '1 minute', claim_token = NULL,
    claimed_until = NULL WHERE id = first_event;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispatcher could not reschedule an event'; END IF;
  UPDATE outbox_events SET delivered_at = now() WHERE id = first_event;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispatcher could not record a delivery'; END IF;
  UPDATE outbox_events SET delivered_at = NULL WHERE id = first_event;
  IF FOUND THEN RAISE EXCEPTION 'Dispatcher reopened a delivered event'; END IF;
  BEGIN
    UPDATE outbox_events SET claim_token = gen_random_uuid() WHERE delivered_at IS NULL;
    RAISE EXCEPTION 'Dispatcher set a claim without its expiry';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  FOREACH denied_sql IN ARRAY ARRAY[
    'SELECT id FROM users', 'SELECT user_id FROM memberships', 'SELECT id FROM restaurants',
    'SELECT id FROM ingredients', 'SELECT id FROM stock_movements', 'SELECT key FROM idempotency_records',
    'SELECT id FROM notifications', 'SELECT event_id FROM processed_events',
    'SELECT migration_name FROM _prisma_migrations',
    'UPDATE outbox_events SET id = gen_random_uuid()',
    'UPDATE outbox_events SET restaurant_id = gen_random_uuid()',
    'UPDATE outbox_events SET ingredient_id = gen_random_uuid()',
    'UPDATE outbox_events SET payload = ''{}''::jsonb',
    'INSERT INTO outbox_events DEFAULT VALUES', 'DELETE FROM outbox_events',
    'SELECT public.foodstock_context_uuid(''app.restaurant_id'')',
    'SELECT * FROM public.lookup_auth_credentials(''manager@example.invalid'')',
    'SET ROLE foodstock_auth_owner',
    'SET ROLE foodstock_migration', 'SET ROLE foodstock_runtime', 'SET ROLE foodstock_admin'
  ] LOOP
    BEGIN
      EXECUTE denied_sql;
      RAISE EXCEPTION 'Dispatcher operation unexpectedly allowed: %', denied_sql;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
END;
$$;
ROLLBACK;
