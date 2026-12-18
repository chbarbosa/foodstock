---
name: data-protection-review
description: Review FoodStock PostgreSQL tenant isolation, runtime privileges, and security-test evidence.
---

# FoodStock data protection review

## Scope and evidence

- Perform a read-only review. Do not edit code, tests, or configuration, or modify database state. Do not run migrations, seed fixtures, start the database CI harness, or execute tests that write, even if they roll back. Keep credentials and tenant data out of the report.
- Record the reviewed revision and scope. Read `AGENTS.md`, ADR-003, ADR-005, ADR-006, ADR-008, and `docs/api/authorization-contract.md`. Use ADR-007 for idempotency scope.
- Trace the effective schema and privileges through `backend/prisma/schema.prisma`, all `backend/prisma/migrations/*/migration.sql`, and the role bootstrap and Compose configuration under `infrastructure/`. Follow runtime connection selection and transactions from `backend/src/identity/` into the calling modules.
- Inspect `infrastructure/postgres/*-security.sql`, the relevant `backend/test/**/*.postgres.ts` suites, and their wiring in `infrastructure/postgres/ci.sh` and `.github/workflows/postgres-security.yml`. Check assertions, fixtures, login privileges, and whether CI runs the relevant cases. Use available CI logs or supplied run artifacts to verify execution for the reviewed revision.

## Controls

### DP-01 — RLS coverage of tenant-owned tables

Inventory tenant-owned tables from the schema and migrations, including the restaurant root, memberships, idempotency, outbox, notifications, and processed events. Check enabled and forced RLS, effective policies for each role and operation, read predicates and write checks, and denial when required context is missing or invalid. Account for self-only membership reads and the dispatcher’s approved outbox-only policies.

### DP-02 — Transaction-scoped tenant context

Trace `app.user_id` from the verified JWT subject to self-only membership lookup. Check that each protected request, including a replay, checks current membership and permission before establishing `app.restaurant_id`. Verify `SET LOCAL` or `set_config(..., true)` and that tenant queries use the same transaction client before it closes. For Notification, check that context comes from a trusted committed event and is set in the transaction that processes it.

### DP-03 — Least-privilege SQL grants

Compare required operations with effective database, schema, table, column, sequence, and function privileges, including `PUBLIC`, default ACLs, and inherited grants. Check that runtime has no direct credential-table access, and that `lookup_auth_credentials(text)` has a restricted non-login owner, fixed search path, and runtime-only execution grant. Verify that dispatcher grants cover necessary outbox reads and delivery-state updates while protecting event identity, tenant, payload, and other tables.

### DP-04 — Runtime role cannot bypass RLS

Identify the login used by the app and by PostgreSQL security tests. Check that the runtime has neither superuser nor `BYPASSRLS` attributes, owns no tenant tables, cannot alter their RLS, and cannot inherit or assume privileged roles through direct or transitive membership. Check privileged views and `SECURITY DEFINER` functions for paths around tenant policies. Apply the same role restrictions to the dispatcher.

### DP-05 — Negative cross-tenant read and write test coverage

Map existing tests to denied cross-tenant SELECT, INSERT, UPDATE, and DELETE, with real PostgreSQL and production-equivalent runtime privileges. Require fixtures for two tenants and assertions that unfiltered reads exclude foreign rows and denied writes have no effect. Check missing and invalid context, tenant ownership changes, tenant-aware foreign keys, and non-disclosing errors. Record whether RLS or a SQL grant denies each case and identify gaps in database or application-path coverage. Report this control's coverage separately from test execution.

### DP-06 — Tenant context leakage across reused connections

Check both `app.user_id` and `app.restaurant_id` after commit and after rollback on the same physical connection, using real PostgreSQL and production-equivalent runtime privileges. Look for connection identity or guaranteed reuse, denied access before fresh context, and correct access under a different user and restaurant afterward. Use same-revision runtime evidence for a behavioral PASS. A test definition alone establishes coverage.

## Report

Provide one row per control with its ID, status, justification, and repository-relative `path:line` evidence. Cite the governing requirement and relevant implementation or test assertions. For missing evidence, cite where you checked and state what would resolve the gap.

- **PASS** — Evidence satisfies the control within the stated scope.
- **FAIL** — Evidence shows a violation, including a confirmed gap in required test coverage.
- **NOT VERIFIED** — The control applies and the evidence is insufficient.
- **NOT APPLICABLE** — The control cannot apply to the stated scope. Give the reason and supporting evidence.

List existing coverage with test names and locations. Separately list observed executions with run link or artifact, revision, environment, effective login, and outcome. Mark skipped cases and say when no execution was verified.

List findings with control ID, severity (Critical, High, Medium, or Low), impact, evidence, and a recommended correction. State verification gaps and their impact. Leave integration approval to humans and keep mandatory CI gates authoritative.
