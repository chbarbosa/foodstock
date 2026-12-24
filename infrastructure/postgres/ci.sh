#!/usr/bin/env bash
set +x
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export COMPOSE_DISABLE_ENV_FILE=1 MSYS_NO_PATHCONV=1

random_hex() {
  node -p "require('node:crypto').randomBytes($1).toString('hex')"
}

project="foodstock-ci-$(random_hex 8)"
POSTGRES_ADMIN_PASSWORD="$(random_hex 24)"
POSTGRES_MIGRATION_PASSWORD="$(random_hex 24)"
POSTGRES_RUNTIME_PASSWORD="$(random_hex 24)"
POSTGRES_DISPATCHER_PASSWORD="$(random_hex 24)"
export POSTGRES_ADMIN_PASSWORD POSTGRES_MIGRATION_PASSWORD POSTGRES_RUNTIME_PASSWORD POSTGRES_DISPATCHER_PASSWORD
fixture_password="$(random_hex 24)"

if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  for secret in "$POSTGRES_ADMIN_PASSWORD" "$POSTGRES_MIGRATION_PASSWORD" \
    "$POSTGRES_RUNTIME_PASSWORD" "$POSTGRES_DISPATCHER_PASSWORD" "$fixture_password"; do
    printf '::add-mask::%s\n' "$secret"
  done
fi

compose=(docker compose --project-name "$project" -f infrastructure/compose.yaml -f infrastructure/compose.ci.yaml)
cleanup() {
  "${compose[@]}" down --volumes
}
trap cleanup EXIT

run_sql() {
  local database="$1" role="$2" password_variable="$3"
  "${compose[@]}" exec -T postgres sh -ec '
    PGPASSWORD=$(printenv "$1") exec psql -X -w -h 127.0.0.1 \
      -U "$2" -d "$3" -v ON_ERROR_STOP=1
  ' sh "$password_variable" "$role" "$database"
}

check_sql() {
  local file="$1" role="$2" password_variable="$3"
  printf '\nRunning %s as %s\n' "$file" "$role"
  run_sql foodstock "$role" "$password_variable" < "infrastructure/postgres/$file"
}

"${compose[@]}" up -d --wait --wait-timeout 90
"${compose[@]}" exec -T postgres sh /opt/foodstock/smoke.sh

{
  git ls-files -z -- backend ':!backend/test/integration/fixture-operator.cjs'
  printf '%s\0' backend/test/integration/fixture-operator.cjs
  printf '%s\0' infrastructure/postgres/check-jest-results.cjs
} | tar --null -T - -cf - | "${compose[@]}" exec -T backend tar -xf -

"${compose[@]}" exec -T -w /work/backend backend bash -eu -c '
  npm ci
  npx --no-install prisma generate --config prisma.config.ts
  npm run prisma:validate
  npm run build
  npm run lint
  npm test
'

"${compose[@]}" exec -T -w /work/backend \
  -e "PRISMA_MIGRATION_DATABASE_URL=postgresql://foodstock_migration:$POSTGRES_MIGRATION_PASSWORD@127.0.0.1:5432/foodstock?schema=public" \
  backend npx --no-install prisma migrate deploy

check_sql schema-security.sql foodstock_migration POSTGRES_MIGRATION_PASSWORD
check_sql fixtures.sql foodstock_admin POSTGRES_PASSWORD
check_sql auth-fixtures.sql foodstock_admin POSTGRES_PASSWORD
check_sql auth-security.sql foodstock_runtime POSTGRES_RUNTIME_PASSWORD
check_sql runtime-security.sql foodstock_runtime POSTGRES_RUNTIME_PASSWORD
check_sql dispatcher-security.sql foodstock_dispatcher POSTGRES_DISPATCHER_PASSWORD

# The SQL lookup assertion above uses its fixed synthetic hash. Give the HTTP
# sign-in tests a new matching password and hash generated for this run.
fixture_hash="$(
  FIXTURE_PASSWORD="$fixture_password" node -e '
    const { randomBytes, scryptSync } = require("node:crypto");
    const salt = randomBytes(16);
    const hash = scryptSync(process.env.FIXTURE_PASSWORD, salt, 64);
    process.stdout.write(["scrypt", salt.toString("base64url"), hash.toString("base64url")].join("$"));
  '
)"
printf "UPDATE public.users SET password_hash = '%s' WHERE email = 'manager@example.invalid';\n" "$fixture_hash" |
  run_sql foodstock foodstock_admin POSTGRES_PASSWORD

database=foodstock
runtime_role=foodstock_runtime
run_postgres_suite() {
  local suite="$1" minimum_tests="$2"
  local next_database="foodstock_${suite}_test" next_role="foodstock_${suite}_runtime"

  # The existing suites check their assigned names. Renaming these disposable
  # objects keeps the migrated schema, grants, and role identity intact.
  printf 'ALTER DATABASE %s RENAME TO %s;\nALTER ROLE %s RENAME TO %s;\n' \
    "$database" "$next_database" "$runtime_role" "$next_role" |
    run_sql postgres foodstock_admin POSTGRES_PASSWORD
  database="$next_database"
  runtime_role="$next_role"

  local cluster=''
  if [[ "$suite" == integration ]]; then
    cluster="$("${compose[@]}" exec -T postgres psql -XAt -U foodstock_admin -d "$database" -c 'SELECT system_identifier FROM pg_control_system()')"
    [[ "$cluster" =~ ^[0-9]+$ ]]
  fi
  {
    if [[ "$suite" == integration ]]; then
      printf '%s\n' "$POSTGRES_ADMIN_PASSWORD" "$cluster"
    fi
  } | "${compose[@]}" exec -T -w /work/backend \
    -e "DATABASE_URL=postgresql://$runtime_role:$POSTGRES_RUNTIME_PASSWORD@127.0.0.1:5432/$database?schema=public" \
    -e "FOODSTOCK_IDENTITY_TEST_PASSWORD=$fixture_password" \
    backend bash -eu -c '
      runner=(node)
      if [[ "$1" == integration ]]; then
        runner+=(test/integration/fixture-operator.cjs)
      fi
      "${runner[@]}" --experimental-vm-modules ./node_modules/jest/bin/jest.js --runInBand \
        --config "test/$1/jest.postgres.config.cjs" --json --outputFile="/work/$1.json"
      node /work/infrastructure/postgres/check-jest-results.cjs "/work/$1.json" "$1" "$2"
    ' bash "$suite" "$minimum_tests"
}

run_postgres_suite identity 4
run_postgres_suite restaurant 2
run_postgres_suite inventory 6
run_postgres_suite integration 7
