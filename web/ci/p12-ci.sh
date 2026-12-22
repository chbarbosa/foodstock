#!/usr/bin/env bash
set +x
set -euo pipefail
cd "$(dirname "$0")/../.."

image='postgres@sha256:c971265bf9c7e0a53d124a8d1d08ec8ced4d51476eba8ae119301a925f8b83f5'
export FOODSTOCK_P12_NONCE FOODSTOCK_P12_MARKER
FOODSTOCK_P12_NONCE="$(node -p "require('crypto').randomBytes(16).toString('hex')")"
FOODSTOCK_P12_MARKER="$(node -p "require('crypto').randomBytes(16).toString('hex')")"
random_secret() { node -p "require('crypto').randomBytes(24).toString('hex')"; }
export FOODSTOCK_P12_ADMIN_PASSWORD FOODSTOCK_P12_RUNTIME_PASSWORD FOODSTOCK_P12_MIGRATION_PASSWORD FOODSTOCK_P12_DISPATCHER_PASSWORD FOODSTOCK_P12_FIXTURE_PASSWORD FOODSTOCK_P12_JWT_SECRET
FOODSTOCK_P12_ADMIN_PASSWORD="$(random_secret)"
FOODSTOCK_P12_RUNTIME_PASSWORD="$(random_secret)"
FOODSTOCK_P12_MIGRATION_PASSWORD="$(random_secret)"
FOODSTOCK_P12_DISPATCHER_PASSWORD="$(random_secret)"
FOODSTOCK_P12_FIXTURE_PASSWORD="$(random_secret)"
FOODSTOCK_P12_JWT_SECRET="$(random_secret)"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  for secret in "$FOODSTOCK_P12_ADMIN_PASSWORD" "$FOODSTOCK_P12_RUNTIME_PASSWORD" "$FOODSTOCK_P12_MIGRATION_PASSWORD" "$FOODSTOCK_P12_DISPATCHER_PASSWORD" "$FOODSTOCK_P12_FIXTURE_PASSWORD" "$FOODSTOCK_P12_JWT_SECRET"; do printf '::add-mask::%s\n' "$secret"; done
fi
guard=(node web/ci/p12-guard.mjs)
owner_file="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/foodstock-p12-owner"
(set -C; : > "$owner_file") || { echo 'P12 owner file already exists' >&2; exit 1; }
cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "${FOODSTOCK_P12_CONTAINER_ID:-}" ]]; then
    if "${guard[@]}" cleanup; then rm -f -- "$owner_file"; else status=1; fi
  else
    rm -f -- "$owner_file"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# Capture ownership before starting so a port collision can still be cleaned up.
FOODSTOCK_P12_CONTAINER_ID="$(docker create --name foodstock-issue50-p12 \
  --label "foodstock.p12.owner=$FOODSTOCK_P12_NONCE" \
  -p 127.0.0.1:55439:5432 \
  -e POSTGRES_USER=foodstock_admin -e POSTGRES_DB=foodstock \
  -e "POSTGRES_PASSWORD=$FOODSTOCK_P12_ADMIN_PASSWORD" -e POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 \
  -e "POSTGRES_MIGRATION_PASSWORD=$FOODSTOCK_P12_MIGRATION_PASSWORD" \
  -e "POSTGRES_RUNTIME_PASSWORD=$FOODSTOCK_P12_RUNTIME_PASSWORD" \
  -e "POSTGRES_DISPATCHER_PASSWORD=$FOODSTOCK_P12_DISPATCHER_PASSWORD" "$image")"
export FOODSTOCK_P12_CONTAINER_ID
printf '%s\n%s\n' "$FOODSTOCK_P12_CONTAINER_ID" "$FOODSTOCK_P12_NONCE" > "$owner_file"
docker start "$FOODSTOCK_P12_CONTAINER_ID" >/dev/null
for attempt in {1..45}; do
  if docker exec "$FOODSTOCK_P12_CONTAINER_ID" pg_isready -h 127.0.0.1 -U foodstock_admin -d foodstock >/dev/null 2>&1; then break; fi
  if [[ "$attempt" == 45 ]]; then echo 'P12 database readiness timed out' >&2; exit 1; fi
  sleep 2
done
"${guard[@]}" bootstrap
# A rejected identity must not execute even a deliberately supplied mutation.
probe='CREATE TABLE public.p12_guard_should_not_exist (id integer);'
for field in id owner marker missing; do
  case "$field" in
    id) if printf '%s' "$probe" | FOODSTOCK_P12_CONTAINER_ID="$(printf '0%.0s' {1..64})" "${guard[@]}" sql 2>/dev/null; then exit 1; fi ;;
    owner) if printf '%s' "$probe" | FOODSTOCK_P12_NONCE="$(printf '0%.0s' {1..32})" "${guard[@]}" sql 2>/dev/null; then exit 1; fi ;;
    marker) if printf '%s' "$probe" | FOODSTOCK_P12_MARKER="$(printf '0%.0s' {1..32})" "${guard[@]}" sql 2>/dev/null; then exit 1; fi ;;
    missing) if printf '%s' "$probe" | FOODSTOCK_P12_MARKER='' "${guard[@]}" sql 2>/dev/null; then exit 1; fi ;;
  esac
done
if FOODSTOCK_P12_NONCE="$(printf '0%.0s' {1..32})" "${guard[@]}" cleanup 2>/dev/null; then exit 1; fi
printf '%s' "DO \$\$ BEGIN IF to_regclass('public.p12_guard_should_not_exist') IS NOT NULL THEN RAISE EXCEPTION 'Guard executed rejected SQL'; END IF; END \$\$;" | "${guard[@]}" sql
"${guard[@]}" sql < infrastructure/postgres/10-roles.sql
"${guard[@]}" sql < infrastructure/postgres/20-auth-owner.sql
"${guard[@]}" verify
(cd backend && PRISMA_MIGRATION_DATABASE_URL="postgresql://foodstock_migration:$FOODSTOCK_P12_MIGRATION_PASSWORD@127.0.0.1:55439/foodstock?schema=public" npx --no-install prisma migrate deploy)
"${guard[@]}" sql < infrastructure/postgres/fixtures.sql
node - <<'NODE' | "${guard[@]}" sql
const { randomBytes, scryptSync } = require('node:crypto');
const salt = randomBytes(16);
const hash = ['scrypt', salt.toString('base64url'), scryptSync(process.env.FOODSTOCK_P12_FIXTURE_PASSWORD, salt, 64).toString('base64url')].join('$');
process.stdout.write(`BEGIN; UPDATE public.users SET password_hash = '${hash}' WHERE email IN ('manager@example.invalid', 'employee@example.invalid'); INSERT INTO public.users (id, email, password_hash) VALUES ('00000000-0000-0000-0000-000000000003', 'empty@example.invalid', '${hash}'); COMMIT;`);
NODE
(
  cd web
  export PLAYWRIGHT_JSON_OUTPUT_NAME="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/foodstock-p12-report.json"
  npx --no-install playwright test --config playwright.real.config.ts --reporter=json
  node ci/check-p12-report.mjs "$PLAYWRIGHT_JSON_OUTPUT_NAME"
)
