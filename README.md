# FoodStock — Human-Led Agentic Engineering

## Project Overview

FoodStock is a multi-tenant restaurant inventory SaaS prototype and a Human-Led Agentic Engineering experiment. Its business goal is to give restaurant teams an accurate record of what is in stock, how it changed and when it needs replenishment. The technical lead owns architecture and shared contracts. Agents contribute implementation, tests and reviews under human approval.

[Local setup and validation](#local-setup-and-validation)

### Implemented prototype

- **Identity and restaurants.** The API supports email-and-password sign-in, JWT authentication on protected routes, and discovery of the signed-in user's restaurant memberships. Authorized users can read restaurant details or change the restaurant name. Local validation uses synthetic users, restaurants and memberships with a `MANAGER` or `EMPLOYEE` role per membership.
- **Ingredients and stock reads.** The API supports ingredient creation at zero stock without a low-stock event, detail and stock reads, and name-only updates. Ingredient lists support pagination, name and low-stock filters, and sorting by name.
- **Flutter web client (transitional).** The client signs in and displays restaurant membership IDs. See the client README for running the web app and Identity API on the same origin. [Flutter client](frontend/README.md)
- **Local infrastructure and CI.** The repository includes an API health route, a PostgreSQL schema with Prisma migrations, a Docker Compose smoke test and a GitHub Actions gate that runs the backend and PostgreSQL checks described below.

Invalid sign-in credentials return HTTP 400. Protected routes return HTTP 401 with a Bearer challenge when JWT authentication fails. [Authentication acceptance criteria](docs/api/acceptance-criteria.md#authentication)

### Planned MVP functionality

The OpenAPI contract defines the target of 12 REST operations and nine permissions. Remaining API work includes stock receipts and withdrawals, paginated movement history, separate minimum-stock updates, and paginated low-stock notification history. Low-stock event dispatch and notification processing are also planned. The React client will first reproduce existing sign-in, membership discovery and session behavior, then support the planned restaurant, inventory and notification workflows. [OpenAPI contract](docs/api/openapi.yaml)

Public signup, credential recovery, restaurant provisioning, invitations, role assignment and membership management are outside the demonstration scope.

## Target Technology Stack

| Area | Approved technology |
| --- | --- |
| Backend and API | NestJS, TypeScript and OpenAPI |
| Client | React, TypeScript and Vite |
| Data | PostgreSQL and Prisma |
| Testing | Jest and Supertest for the backend, Vitest, React Testing Library and Playwright for the client |
| Infrastructure and delivery | Docker Compose, AWS, Terraform, LocalStack (subject to validation) and GitHub Actions |
| Observability | OpenTelemetry |
| Agent work | Codex |

The target direction is recorded in [ADR-011](docs/adr/011-frontend-cloud-baseline.md). The React web foundation is available under `web/`, and its business workflows and local AWS tooling are planned. Existing Flutter validation and real PostgreSQL checks continue through migration. Detailed AWS service selection, dependency versions and emulator support require separate review. Terraform and LocalStack setup and validation instructions will be added in Issue #51.

## Local setup and validation

Use Node.js 24 LTS or 26 with npm 11, Flutter 3.50.1 with its bundled Dart 3.14.0, and Docker with Compose v2. The Compose file pins PostgreSQL 17.12. Run the examples from the repository root in PowerShell. On other shells, use `npm` in place of `npm.cmd` and `cp` in place of `Copy-Item`.

### Backend

```powershell
Set-Location backend
npm.cmd ci
npx.cmd prisma generate --config prisma.config.ts
npm.cmd run build
npm.cmd run lint
npm.cmd test
npm.cmd run prisma:validate
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
npm.cmd start
```

Copy the template on first setup. The health route and schema validation run without a database. With the backend running, use a second terminal to check process liveness. Expect HTTP 200 with `{"status":"ok"}`.

```powershell
curl.exe --fail http://127.0.0.1:3000/health
```

### Flutter client (transitional)

```powershell
Set-Location frontend
flutter pub get --enforce-lockfile
flutter analyze --no-pub
flutter test --no-pub
flutter build web --no-pub
flutter run -d web-server --web-hostname 127.0.0.1
```

Continue these checks until React behavioral and security parity, equivalent coverage, the quality-gate transition and Flutter retirement are approved.

For the browser integration smoke test, start a ChromeDriver version that matches your installed Chrome in a separate terminal, then run the Flutter driver from `frontend`. [Flutter integration-test instructions](https://docs.flutter.dev/testing/integration-tests)

```powershell
chromedriver --port=4444
```

```powershell
flutter drive --no-pub -d web-server --driver=test_driver/integration_test.dart --target=integration_test/app_test.dart
```

### React web foundation

The standalone React client is under [web/](web/). Use Node.js 24.24.0 LTS and npm 11.21.3 for its reproducible setup.

```powershell
Set-Location web
npm.cmd ci
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd exec -- playwright install chromium
npm.cmd run test:e2e
npm.cmd run dev
```

See the [React client README](web/README.md) for same-origin API setup, local ports and ownership.

### PostgreSQL

From the repository root, copy the infrastructure template once. Set four distinct local-only passwords in `infrastructure/.env` before running Compose. Random hexadecimal passwords work without URL escaping. Use synthetic data. Keep database administration, migration, and dispatcher credentials in the operator environment. Configure the assigned runtime `DATABASE_URL` with its URL-encoded password in the private, Git-ignored `backend/.env`. To run the Day 5 backend with sign-in enabled, also set a local `JWT_SECRET` of at least 32 bytes.

```powershell
if (-not (Test-Path -LiteralPath infrastructure/.env)) { Copy-Item infrastructure/.env.example infrastructure/.env }
Set-Location infrastructure
docker compose config --quiet
docker compose up -d --wait
docker compose exec -T postgres sh /opt/foodstock/smoke.sh
```

Compose binds PostgreSQL to `127.0.0.1:5432`. PostgreSQL creates the four logins and the non-login authentication function owner when it initializes an empty volume. Editing the environment file later does not rotate existing database passwords. The smoke script authenticates over TCP as each login and checks their privilege boundaries.

For an existing local volume initialized before the authentication change, run the owner bootstrap once as the administrator before applying the new migration. The migration rejects existing email addresses that collide after trimming and lowercasing.

```powershell
Get-Content -Raw postgres/20-auth-owner.sql | docker compose exec -T postgres sh -ec 'PGPASSWORD=$POSTGRES_PASSWORD exec psql -X -w -h 127.0.0.1 -U foodstock_admin -d foodstock -v ON_ERROR_STOP=1'
```

Set `PRISMA_MIGRATION_DATABASE_URL` in the migration process environment to the local `foodstock_migration` connection URL with `schema=public`. From `backend`, apply the centralized migration with `npx.cmd prisma migrate deploy`. Check the Prisma-managed schema with `npx.cmd prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`.

From `infrastructure`, load the fixtures once into a fresh, migrated synthetic database, then run the security checks as separate PostgreSQL logins. The main fixture creates disabled credentials. The optional auth fixture enables a synthetic credential for the local lookup test. The runtime and dispatcher checks roll back their test writes and can be rerun.

```powershell
function Invoke-FoodstockSql($file, $role, $passwordVariable) {
    Get-Content -Raw "postgres/$file" | docker compose exec -T postgres sh -ec 'PGPASSWORD=$(printenv $1) exec psql -X -w -h 127.0.0.1 -U $2 -d foodstock -v ON_ERROR_STOP=1' sh $passwordVariable $role
    if ($LASTEXITCODE -ne 0) { throw "Database check failed in $file" }
}
Invoke-FoodstockSql schema-security.sql foodstock_migration POSTGRES_MIGRATION_PASSWORD
Invoke-FoodstockSql fixtures.sql foodstock_admin POSTGRES_PASSWORD
Invoke-FoodstockSql auth-fixtures.sql foodstock_admin POSTGRES_PASSWORD
Invoke-FoodstockSql auth-security.sql foodstock_runtime POSTGRES_RUNTIME_PASSWORD
Invoke-FoodstockSql runtime-security.sql foodstock_runtime POSTGRES_RUNTIME_PASSWORD
Invoke-FoodstockSql dispatcher-security.sql foodstock_dispatcher POSTGRES_DISPATCHER_PASSWORD
docker compose stop
```

### Functional worktree databases

Use the assigned database at `127.0.0.1:5432` with Prisma schema `public`.

| Worktree | Database | Runtime login |
| --- | --- | --- |
| `foodstock-identity` | `foodstock_identity_test` | `foodstock_identity_runtime` |
| `foodstock-restaurant` | `foodstock_restaurant_test` | `foodstock_restaurant_runtime` |
| `foodstock-inventory` | `foodstock_inventory_test` | `foodstock_inventory_runtime` |
| `foodstock-integration` | `foodstock_integration_test` | `foodstock_integration_runtime` |

The Database Agent supplies each worktree's assigned runtime `DATABASE_URL` in its private, Git-ignored `backend/.env`. Use the form `postgresql://<runtime-login>:<encoded-password>@127.0.0.1:5432/<test-database>?schema=public`. Give each isolated agent access only to its assigned worktree's configuration.

From the assigned worktree's `backend` directory, clear any previously exported `DATABASE_URL` so it cannot override the file. Use `npm.cmd start` for the built app. For Jest, run Node with the environment file so the URL is available before Jest initializes the tests.

```powershell
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
node --env-file=.env node_modules/jest/bin/jest.js --runInBand
```

Keep administrator, migration, and dispatcher credentials and Docker access in the operator environment. The integration owner applies migrations and fixtures using the corresponding operator credentials. Keep `.env` contents out of Git, chat, and logs.

For the Day 5 suite, the Database Agent prepares the dedicated database with the existing migrations and synthetic fixtures, then supplies `DATABASE_URL` and `FOODSTOCK_IDENTITY_TEST_PASSWORD` in the private, Git-ignored `backend/.env`. The suite generates its own temporary JWT signing key. Run from `backend/` after generating Prisma Client.

```powershell
Remove-Item Env:DATABASE_URL,Env:FOODSTOCK_IDENTITY_TEST_PASSWORD -ErrorAction SilentlyContinue
node --experimental-vm-modules --env-file=.env ./node_modules/jest/bin/jest.js --runInBand --config test/integration/jest.postgres.config.cjs
```

The suite restores the original synthetic restaurant name and leaves a uniquely named synthetic ingredient in the dedicated database after each successful run.

### PostgreSQL security gate

Run `bash infrastructure/postgres/ci.sh` from the repository root with Node.js 24 or 26 and Docker Compose v2.24.4 or later. The gate creates its own Compose project with PostgreSQL 17.12 and a Node.js 24 backend container. It generates credentials for that run, publishes no database port, and removes the project and its database volume on exit.

The gate runs Prisma generation and validation, the backend build, lint, and default Jest suite. It applies migrations as `foodstock_migration`, loads synthetic fixtures as `foodstock_admin`, and executes the existing schema, authentication, runtime, and dispatcher SQL checks under their documented logins. The four PostgreSQL Jest suites run with the migrated runtime privileges. Each suite must meet its current minimum test count and pass every recorded test. Skipped, todo, failed, and missing results fail the gate.

#### Make the check required on `main`

1. After an authorized push, confirm that the pull request to `main` shows the **PostgreSQL security gate** check from GitHub Actions. Use the check name displayed in the pull request when selecting it in repository settings.
2. With separate Tech Lead approval, update the effective ruleset or branch protection for `main`. Enable required status checks, select **PostgreSQL security gate**, and select GitHub Actions as the expected source when offered. Preserve the other required checks and review rules. Review the bypass list so the intended merge restriction applies.
3. Verify enforcement separately from workflow execution. Inspect the effective rule for `main`, then confirm on a validation pull request that a pending or failing gate blocks merging and that a passing gate on the latest commit satisfies this requirement. If the repository uses a merge queue, confirm that the gate also runs for the merge group. Record the rule and pull request or check-run links as verification evidence.

See [GitHub's required status check troubleshooting guide](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).

## Architecture

The NestJS modular monolith contains Identity, Restaurant, Inventory and a Notification module scaffold. For implemented restaurant-scoped routes, the backend reads the current membership role from PostgreSQL, derives permissions and sets tenant context inside the authorized transaction. The shared PostgreSQL schema enforces row-level security.

The approved design calls for exact decimal arithmetic and atomic conditional withdrawals. The planned movement transaction will claim the request idempotency key, update stock, record the movement, write a low-stock outbox event when applicable and store the successful result. The planned Transactional Outbox will make committed events recoverable, and Notification will process repeat deliveries idempotently. [Architecture overview](docs/architecture.md) · [Accepted ADRs](docs/adr/)

## Human-Led Agentic Engineering

`AGENTS.md` records each agent's scope, security constraints and validation requirements. During the architecture baseline, agents drafted and independently reviewed decisions and contracts, and the technical lead approved them. Implementation extends that workflow through GitHub Issues, isolated worktrees and pull requests. Humans approve shared decisions, review agent-generated changes and authorize integration after the required checks. [Agentic workflow](docs/agentic-workflow.md)

```mermaid
flowchart LR
    Decisions["Human decisions and AGENTS.md"] --> Draft["Architecture and contract artifacts"]
    Draft --> Review["Independent review"]
    Review --> Approval["Human approval"]
    Approval --> Corrections["Targeted corrections and validation"]
```

## Repository Navigation

| Artifact | Location |
| --- | --- |
| Agent instructions | [AGENTS.md](AGENTS.md) |
| Architecture and workflow | [Architecture overview](docs/architecture.md) · [Agentic workflow](docs/agentic-workflow.md) |
| Architecture decisions | [Accepted ADRs](docs/adr/) |
| REST API | [OpenAPI contract](docs/api/openapi.yaml) |
| Domain event | [Low-stock event schema](docs/api/events/inventory-low-stock.v1.schema.json) |
| Authorization and verification | [Authorization contract](docs/api/authorization-contract.md) · [Acceptance criteria](docs/api/acceptance-criteria.md) |

## Roadmap

- Complete the planned inventory and notification workflows and validate concurrency, rollback, idempotency and tenant isolation against PostgreSQL.
- Establish the React frontend foundation, migrate the existing Flutter journeys with verified behavioral and security parity, and obtain approval before retiring Flutter.
- Design AWS deployment, establish Terraform and validated local emulation, and adapt CI/CD while preserving the required PostgreSQL security gate. [Migration roadmap (Epic #45)](https://github.com/chbarbosa/foodstock/issues/45)
- Extend the React client through the remaining restaurant, inventory and notification workflows.

## License

FoodStock is licensed under the [MIT License](LICENSE).
