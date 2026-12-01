BEGIN;

-- Keep existing email spelling and reject ambiguous normalized identities.
CREATE UNIQUE INDEX users_normalized_email_key ON public.users
  (pg_catalog.lower(pg_catalog.btrim(email)));

GRANT USAGE ON SCHEMA public TO foodstock_auth_owner;
GRANT SELECT (email, id, password_hash) ON public.users TO foodstock_auth_owner;
CREATE POLICY users_auth_lookup ON public.users FOR SELECT TO foodstock_auth_owner USING (true);

CREATE FUNCTION public.lookup_auth_credentials(lookup_email text)
RETURNS TABLE (user_id uuid, password_hash text)
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
  SELECT u.id, u.password_hash
  FROM public.users AS u
  WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) =
    pg_catalog.lower(pg_catalog.btrim(lookup_email))
$function$;

REVOKE ALL ON FUNCTION public.lookup_auth_credentials(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_auth_credentials(text) TO foodstock_runtime;

-- PostgreSQL requires the new owner to have CREATE for the transfer only.
GRANT CREATE ON SCHEMA public TO foodstock_auth_owner;
ALTER FUNCTION public.lookup_auth_credentials(text) OWNER TO foodstock_auth_owner;
REVOKE CREATE ON SCHEMA public FROM foodstock_auth_owner;

COMMIT;
