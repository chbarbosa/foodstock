-- Run on one connection logged in directly as foodstock_runtime.
BEGIN;
SET LOCAL search_path = pg_catalog;

DO $$
DECLARE
  credentials record;
  manager_id constant uuid := '00000000-0000-0000-0000-000000000001';
BEGIN
  IF current_user <> 'foodstock_runtime' OR session_user <> current_user THEN
    RAISE EXCEPTION 'Expected a direct runtime login';
  END IF;

  SELECT * INTO STRICT credentials FROM public.lookup_auth_credentials('  MAnager@Example.Invalid  ');
  IF credentials.user_id IS DISTINCT FROM manager_id
      OR credentials.password_hash IS DISTINCT FROM
        'scrypt$kJHVwPymOBPwMztfaniLLA$4Yh7CieIOqL0r27_5eKCcU-ouNoAjRxx4S7WzPgArEvuHvSwuQX1l0XMNuxJo2wIlROKtczmD5CqgeXunJcDpw' THEN
    RAISE EXCEPTION 'Lookup returned unexpected credentials';
  END IF;
  IF EXISTS (SELECT FROM public.lookup_auth_credentials('unknown@example.invalid'))
      OR EXISTS (SELECT FROM public.lookup_auth_credentials('%@example.invalid'))
      OR EXISTS (SELECT FROM public.lookup_auth_credentials(NULL)) THEN
    RAISE EXCEPTION 'Lookup matched an unknown, wildcard, or null email';
  END IF;
  BEGIN
    PERFORM password_hash FROM public.users;
    RAISE EXCEPTION 'Runtime read hashes directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    SET ROLE foodstock_auth_owner;
    RAISE EXCEPTION 'Runtime assumed the authentication function owner role';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

ROLLBACK;
