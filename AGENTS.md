# FoodStock — Agent Instructions

FoodStock is a multi-tenant SaaS for restaurant inventory management and an AI-first engineering demonstration with human technical leadership.

## Decision authority and scope

- The human technical lead owns architectural decisions and approves changes to shared contracts, frameworks, dependencies and architectural patterns. Follow accepted ADRs, report conflicts before implementation and preserve approved business requirements.
- Read applicable instructions, ADRs and available contracts before implementation. Confirm scope and acceptance criteria, identify dependencies and affected files, and report missing context instead of inventing decisions.
- Stay within assigned files and module ownership. Preserve others' changes and avoid unrelated refactoring. The designated integration owner coordinates shared contracts and database migrations. Define contracts before parallel implementation.

## Team development workflow

- Start development from a GitHub Issue with an assigned developer, a clear scope, testable acceptance criteria and known dependencies. Organize business features into small vertical slices that deliver a testable outcome across the layers involved.
- The assigned developer owns delivery through review and integration and personally reviews all agent-generated code before submitting it for review.
- Use subagents only when parallelization provides a clear benefit. Give each concurrent write task its own branch and worktree and agree on file ownership before editing.
- Consult shared DBA, Security and Quality specialists on demand. Architectural, shared contract and security changes require explicit Tech Lead approval before implementation. Have someone who did not make a security test change independently validate it and record the evidence in the pull request.
- Deliver each Issue through one focused pull request linked to that Issue. A second human, distinct from the developer who owns delivery, must review and approve the pull request before integration.
- Integrate into `main` only after all required quality gates pass and a human approves the integration.

## Pre-implementation Test Scenario Review

- Before coding, analyze the GitHub Issue, its acceptance criteria, and the applicable contracts and ADRs. Propose applicable unit, integration, end-to-end (E2E) and security test scenarios with an expected outcome for each. Scale the test plan to the Issue's complexity and risk.
- Publish the test plan as a comment on the GitHub Issue and wait for the required human approval before starting implementation. The responsible developer approves ordinary test scenarios. Tech Lead approval is required for changes involving security, architecture, concurrency, data integrity or shared contracts.
- Obtain human approval before removing or weakening any approved scenario. Apply the same approval authority to the revised scenarios.
- Trivial documentation changes are exempt from pre-implementation test scenario review.

## Stack and architecture

- Use NestJS and TypeScript, React and TypeScript with Vite, PostgreSQL and Prisma, and OpenAPI. Use Jest and Supertest for backend tests and Vitest, React Testing Library and Playwright for frontend tests. Prefer a simple React SPA with local React state and shared session management. Additional state-management frameworks or Next.js require a justified architectural decision.
- Use Docker Compose and real PostgreSQL for local infrastructure. Target AWS with Terraform and evaluate LocalStack for local AWS emulation, subject to approved service coverage and licensing. Use GitHub Actions for CI/CD, OpenTelemetry for observability under ADR-010, and Codex for agent work. Detailed AWS service choices and tool versions require separate approval. Keep local and real AWS credentials, endpoints and Terraform state isolated.
- During migration, keep the existing Flutter/Dart client and validation until React behavioral and security parity, equivalent coverage, quality gates and retirement have human approval. Preserve pending movement keys and payloads across restarts and keep bearer tokens in memory. See ADR-011.
- Obtain technical lead approval before installing technologies outside the approved stack. Stack approval does not authorize dependency installation during documentation-only tasks.
- Use a modular monolith with Identity, Restaurant, Inventory and Notification. Use approved public interfaces and domain events across boundaries. Never access another module's internal repositories. Microservices require a new approved ADR.

## Security

- Use a shared PostgreSQL database and schema with application authorization and RLS. Identity authenticates with JWT and checks current restaurant permissions against PostgreSQL on every protected request, including replays. The initial MVP uses no permission cache.
- Authorize any client-supplied restaurant identifier before setting tenant context. Set context in the transaction that runs tenant-owned queries and deny access when context is missing or invalid. Verify isolation on reused connections after commit and rollback.
- Separate runtime, migration and administrative database roles. Runtime must never own tenant tables, bypass RLS or assume privileged roles. Use tenant-aware foreign keys, reject unauthorized tenant ownership changes and avoid disclosing unauthorized resources through database errors.
- Keep agents in isolated development environments with synthetic data and enforced filesystem, network and critical-command limits. Keep an audit trail of tasks, commands, changes, approvals and validation. Never hardcode credentials or expose secrets, customer data or sensitive information in logs or audit records. Agents must never receive production credentials or administrative cloud access.

## Inventory and delivery

- Use exact decimal quantities, positive movements, nonnegative stock and atomic conditional withdrawals. Follow ADR-009 for precision, serialization, validation, approved units and the normal-to-low transition.
- In one PostgreSQL transaction, claim the movement idempotency key, perform the inventory update, write movement history, persist the low-stock outbox event and store the successful result, as applicable. Rollback must leave no partial effects.
- Require a Transactional Outbox for MVP low-stock events and idempotent consumers. Notification must record the notification and processed event identity atomically.

## Validation and reporting

- Add automated tests for every new business rule. Required coverage includes unit, integration, REST API, frontend unit, component and browser (including retained Flutter unit, widget and integration scenarios during migration), cross-tenant security, concurrent withdrawals, rollback, idempotency, domain events and notifications. Follow the test cases in the ADRs.
- Run database security and concurrency tests against real PostgreSQL. Use production-equivalent runtime privileges for security tests and independent connections for concurrency tests. Never weaken security controls or security tests to make an implementation pass. Disabling, skipping or weakening failing tests and changing security policies or mandatory security tests require explicit human approval.
- Human approval requires satisfied acceptance criteria, successful relevant builds, tests and static analysis, respected module boundaries, satisfied security requirements and updated documentation where needed. Mandatory CI/CD checks must block merges and deployments that violate these requirements.
- Report the implementation summary, files changed, checks run and results, architectural and security concerns, assumptions and limitations, and remaining work. Claim success only for checks that ran successfully.

## Definition of Done

A GitHub Issue is done when all of the following are true.

- The Issue's acceptance criteria are met and its focused pull request is linked to it. Relevant documentation and contracts are current.
- The change respects module boundaries, accepted ADRs and security requirements. Required Tech Lead approvals and independent validation of any security test changes are recorded.
- Relevant builds, automated tests and static analysis pass. Every new business rule has automated coverage, and applicable mandatory ADR tests pass under the conditions specified above.
- The pull request records the changes, checks and results, and any concerns, assumptions, limitations or follow-up work. The delivery owner has reviewed all agent-generated code and a second human has approved the pull request.
- The pull request has been integrated into `main` after all required quality gates passed and a human approved integration.

## Operational restrictions

Without explicit human approval, do not commit, push, merge, deploy, provision cloud resources, access production environments, execute destructive database operations, or modify security policies or mandatory CI/CD quality gates. Stop and request guidance when the task requires exceeding these boundaries.

## Architecture references

- [ADR-001 — Modular Monolith](docs/adr/001-architecture.md)
- [ADR-002 — Inter-Module Communication](docs/adr/002-inter-module-communication.md)
- [ADR-003 — Multi-Tenancy and Row-Level Security](docs/adr/003-multi-tenancy.md)
- [ADR-004 — Inventory Consistency](docs/adr/004-inventory-consistency.md)
- [ADR-005 — Module Ownership and Authorization](docs/adr/005-module-ownership-and-authorization.md)
- [ADR-006 — Database Security and Agent Isolation](docs/adr/006-database-security-and-agent-isolation.md)
- [ADR-007 — Request Idempotency](docs/adr/007-request-idempotency.md)
- [ADR-008 — Transactional Outbox](docs/adr/008-transactional-outbox.md)
- [ADR-009 — Inventory Business Rules and Decimal Precision](docs/adr/009-inventory-business-rules.md)
- [ADR-010 — Agentic Observability](docs/adr/010-agentic-observability.md)
- [ADR-011 — Frontend and Cloud Technology Baseline](docs/adr/011-frontend-cloud-baseline.md)

See the [architecture overview](docs/architecture.md), the [agentic workflow](docs/agentic-workflow.md) and [API and event contracts](docs/api/) when available.
