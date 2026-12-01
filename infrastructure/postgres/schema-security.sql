-- Run under the migration login. Inspect ownership, RLS and bootstrap grants.
DO $$
DECLARE
  domain_tables text[] := ARRAY['users', 'memberships', 'restaurants', 'ingredients', 'stock_movements',
    'idempotency_records', 'outbox_events', 'notifications', 'processed_events'];
  auth_function regprocedure := 'public.lookup_auth_credentials(text)'::regprocedure;
  auth_owner regrole := 'foodstock_auth_owner'::regrole;
BEGIN
  IF current_user <> 'foodstock_migration' OR session_user <> current_user THEN
    RAISE EXCEPTION 'Expected a direct migration login';
  END IF;
  IF (SELECT array_agg(relname::text ORDER BY relname) FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> '_prisma_migrations')
      IS DISTINCT FROM (SELECT array_agg(name ORDER BY name) FROM unnest(domain_tables) AS t(name))
      OR EXISTS (
        SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY(domain_tables)
          AND (relowner <> current_user::regrole OR NOT relrowsecurity OR NOT relforcerowsecurity)
      ) THEN
    RAISE EXCEPTION 'Unexpected domain tables, ownership or RLS configuration';
  END IF;
  IF EXISTS (
    SELECT FROM pg_roles AS r
    WHERE r.rolname IN ('foodstock_runtime', 'foodstock_dispatcher', 'foodstock_migration')
      AND (NOT r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb
        OR r.rolreplication OR EXISTS (
          SELECT FROM pg_auth_members WHERE member = r.oid
            AND NOT (r.rolname = 'foodstock_migration' AND roleid = auth_owner
              AND set_option AND NOT inherit_option AND NOT admin_option)
        )
        OR has_database_privilege(r.oid, current_database(), 'CREATE,TEMP')
        OR (r.rolname <> 'foodstock_migration' AND has_schema_privilege(r.oid, 'public', 'CREATE')))
  ) OR NOT has_schema_privilege(current_user, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'An application role has incorrect privileges';
  END IF;
  IF EXISTS (
    SELECT FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND prosecdef
      AND has_function_privilege('foodstock_dispatcher', oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'Dispatcher can invoke a privileged application function';
  END IF;
  IF EXISTS (
    SELECT FROM pg_roles
    WHERE oid = auth_owner AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolinherit
      OR rolcreaterole OR rolcreatedb OR rolreplication)
  ) OR EXISTS (
    SELECT FROM pg_auth_members WHERE member = auth_owner
      OR (roleid = auth_owner AND member <> 'foodstock_migration'::regrole)
  ) OR has_database_privilege(auth_owner, current_database(), 'CONNECT,CREATE,TEMP')
    OR has_schema_privilege(auth_owner, 'public', 'CREATE')
    OR has_table_privilege(auth_owner, 'public.users', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR NOT has_column_privilege(auth_owner, 'public.users', 'password_hash', 'SELECT')
    OR EXISTS (
      SELECT FROM unnest(domain_tables) AS t(name) WHERE name <> 'users'
        AND has_any_column_privilege(auth_owner, format('public.%I', name), 'SELECT,INSERT,UPDATE,REFERENCES')
    ) THEN
    RAISE EXCEPTION 'Authentication function owner has unexpected privileges';
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid = auth_function AND proowner = auth_owner AND prosecdef
      AND proconfig = ARRAY['search_path=pg_catalog, pg_temp']
  ) OR EXISTS (
    SELECT FROM pg_proc AS p, LATERAL aclexplode(p.proacl) AS acl
    WHERE p.oid = auth_function AND acl.privilege_type = 'EXECUTE'
      AND acl.grantee NOT IN (auth_owner, 'foodstock_runtime'::regrole)
  ) OR NOT has_function_privilege('foodstock_runtime', auth_function, 'EXECUTE')
    OR has_function_privilege('foodstock_migration', auth_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'Authentication function owner, search path, or execution grants are incorrect';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY(domain_tables)
        AND data_type = 'numeric' AND numeric_precision = 15 AND numeric_scale = 3) <> 4 THEN
    RAISE EXCEPTION 'Quantity storage differs from NUMERIC(15,3)';
  END IF;
END;
$$;
