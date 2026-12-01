-- Optional local-only credentials for the existing synthetic manager account.
-- The scrypt digest is a synthetic test vector for the database lookup.
BEGIN;

DO $$
BEGIN
  UPDATE public.users
  SET password_hash = 'scrypt$kJHVwPymOBPwMztfaniLLA$4Yh7CieIOqL0r27_5eKCcU-ouNoAjRxx4S7WzPgArEvuHvSwuQX1l0XMNuxJo2wIlROKtczmD5CqgeXunJcDpw'
  WHERE id = '00000000-0000-0000-0000-000000000001'
    AND email = 'manager@example.invalid' AND password_hash = '!';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected the disabled synthetic manager fixture';
  END IF;
END;
$$;

COMMIT;
