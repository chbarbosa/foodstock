#!/bin/sh
set -eu

check_login() {
  PGPASSWORD="$2" psql -X --no-password --host=127.0.0.1 --username="$1" \
    --dbname=foodstock --set=ON_ERROR_STOP=1 --command='SELECT current_user, current_database();'
}

check_login foodstock_admin "$POSTGRES_PASSWORD"
check_login foodstock_migration "$POSTGRES_MIGRATION_PASSWORD"
check_login foodstock_runtime "$POSTGRES_RUNTIME_PASSWORD"
check_login foodstock_dispatcher "$POSTGRES_DISPATCHER_PASSWORD"

PGPASSWORD="$POSTGRES_PASSWORD" psql -X --no-password --host=127.0.0.1 \
  --username=foodstock_admin --dbname=foodstock --set=ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM pg_roles AS login_role
    WHERE login_role.rolname IN ('foodstock_runtime', 'foodstock_dispatcher')
      AND (login_role.rolsuper OR login_role.rolbypassrls OR login_role.rolcreaterole
        OR login_role.rolcreatedb OR login_role.rolreplication
        OR EXISTS (SELECT FROM pg_auth_members WHERE member = login_role.oid)
        OR has_database_privilege(login_role.oid, current_database(), 'CREATE,TEMP')
        OR has_schema_privilege(login_role.oid, 'public', 'CREATE'))
  ) THEN
    RAISE EXCEPTION 'Runtime or dispatcher has unexpected privileges';
  END IF;

  IF NOT has_schema_privilege('foodstock_migration', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Migration role cannot create objects in the application schema';
  END IF;
END;
$$;
SQL
