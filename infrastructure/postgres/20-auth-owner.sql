-- One-time administrator bootstrap before the authentication migration.
BEGIN;

CREATE ROLE foodstock_auth_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS;

-- Only the migration login can transfer ownership of the function to this role.
GRANT foodstock_auth_owner TO foodstock_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;

COMMIT;
