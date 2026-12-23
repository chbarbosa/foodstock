# ADR-011 — Frontend and Cloud Technology Baseline

Status: Accepted

The Tech Lead approved the technology direction in [Epic #45](https://github.com/chbarbosa/foodstock/issues/45) on 2026-12-19 and the architecture baseline proposal in [Issue #46](https://github.com/chbarbosa/foodstock/issues/46)'s review. Publication and integration of this document require human review.

## Context

At the time of this decision, the FoodStock prototype used a Flutter web client for sign-in, restaurant membership discovery and session management. The previous deployment target was Google Cloud Platform (Cloud Run). FoodStock is a long-term Human-Led Agentic Engineering lab. The baseline needs a simple, reproducible web and cloud engineering stack while preserving the approved MVP scope and existing implementation evidence.

## Decision

- Adopt React, TypeScript and Vite for the web client. Use a simple SPA with feature-oriented organization, local React state and shared session management. Additional state-management frameworks, including Redux, and frameworks such as Next.js require a justified architectural decision.
- Use Vitest, React Testing Library and Playwright for client unit, component and browser validation. Retain Jest and Supertest for NestJS.
- Target AWS for the horizontally scalable NestJS modular monolith. Use Terraform for infrastructure as code and Docker Compose for local infrastructure. Evaluate LocalStack for local AWS emulation, subject to approved service coverage, versions and licensing. Detailed AWS service selection and deployment topology belong to [Issue #48](https://github.com/chbarbosa/foodstock/issues/48).
- Retain GitHub Actions, Codex, NestJS, Prisma, PostgreSQL, OpenAPI and OpenTelemetry. Preserve the existing local PostgreSQL and agentic telemetry validation.
- Flutter validation was required until parity, equivalent coverage, the CI transition and retirement had human approval. [Issue #68](https://github.com/chbarbosa/foodstock/issues/68#issuecomment-8001404357) records that approval. Preserve the [final baseline and parity mapping](../../web/README.md#flutter-retirement-evidence).

## Rationale

A shared TypeScript language reduces context switching across the client and backend. A lightweight SPA fits the existing same-origin REST API and web-only MVP. Terraform makes infrastructure changes reviewable and reproducible. Local emulation can support selected cloud integration checks without involving real AWS resources during the initial phase.

## Alternatives considered

- **Continue Flutter and GCP.** This would reduce migration work but would leave the project on the previous stack.
- **Adopt Next.js or an additional state-management framework.** These add framework capabilities and complexity beyond the current MVP needs.
- **Develop directly against an AWS environment.** This could provide higher service fidelity, but increases provisioning, credential, isolation and cost requirements. Production-equivalent checks will still be needed for behavior that cannot be verified locally.

## Consequences and constraints

- Frontend migration entails temporary maintenance of two clients and their validation. Preserve the implemented sign-in, membership discovery and session behavior defined by #3 and #18, including invalid-credential handling, loading, retry, empty results, expiry, logout, stale asynchronous responses, duplicate submit prevention, lifecycle cleanup and same-origin API access.
- Bearer tokens remain in memory. Future movement workflows must persist the pending operation key and payload across restarts and reuse them on retry, as already specified in the OpenAPI contract. Continue to verify authorization on the server for every protected request, including replays. Frontend business quantities remain exact decimal strings and use exact arithmetic.
- Preserve the 12 REST operations, nine permissions, API wire shapes and error mappings, v1 low-stock event contract, module ownership, database roles, RLS, tenant-aware constraints, request authorization, exact decimal rules, atomic inventory transactions and durable outbox requirements.
- Maintain real PostgreSQL tests using production-equivalent restricted runtime roles and independent connections for concurrency. LocalStack is evaluated for AWS services. The existing required PostgreSQL security gate and all approved scenarios must be retained.
- Keep local and real AWS credentials, endpoints, Terraform configuration and state isolated. Local validation uses synthetic data and scoped dummy credentials. Document supported services, emulation gaps, licensing and production-only checks. Agents must never receive production credentials or administrative cloud access. Real provisioning, external telemetry export and paid subscriptions require explicit Tech Lead approval.
- Version selection, package installation, AWS service design, Terraform implementation, mandatory CI gate changes and deployments require their applicable separate approvals.

## Supersession and existing decisions

| ADR | Effect |
| --- | --- |
| [ADR-001](001-architecture.md) | Supersedes the Cloud Run on Google Cloud Platform target with AWS. Keeps the single horizontally scalable modular monolith. |
| [ADR-004](004-inventory-consistency.md) | Generalizes Cloud Run instance references to backend instances. |
| [ADR-007](007-request-idempotency.md) | Generalizes Flutter references to the web client. Retry and persistence requirements continue to apply. |
| [ADR-008](008-transactional-outbox.md) | Generalizes Cloud Run scheduling to multiple instances and recoverable delivery when backend instances are unavailable or scaled to zero. |
| [ADR-009](009-inventory-business-rules.md) | Applies exact TypeScript decimal arithmetic to the React client and required exact Dart arithmetic during the transition. |

ADR-002, ADR-003, ADR-005, ADR-006 and ADR-010 remain accepted in full. The business and security decisions and mandatory tests in the affected ADRs remain in force. The earlier technology baseline and historical evidence remain traceable in Git and the [December 8 engineering audit](../audits/2026-12-08-engineering-audit.md).

## Migration order and dependencies

The following sequence records the original migration plan. The React client now owns the migrated journeys. [Issue #49](https://github.com/chbarbosa/foodstock/issues/49#issuecomment-8001227654) records ordinary PR enforcement and outstanding limitations.

1. Complete architecture baseline review in [#46](https://github.com/chbarbosa/foodstock/issues/46). AWS design exploration in [#48](https://github.com/chbarbosa/foodstock/issues/48) may proceed independently, with separate Tech Lead approval before infrastructure implementation.
2. Establish the React foundation in [#47](https://github.com/chbarbosa/foodstock/issues/47) after baseline approval. Migrate existing client behavior and map each approved Flutter test scenario to equivalent coverage in [#50](https://github.com/chbarbosa/foodstock/issues/50) after #46 and #47. Validate the built app against isolated NestJS and real PostgreSQL with synthetic users.
3. Establish Terraform and validated LocalStack foundations in [#51](https://github.com/chbarbosa/foodstock/issues/51) after #46 and #48. Validate formatting, configuration, plans and disposable local smoke scenarios for supported services.
4. Adapt CI/CD in [#49](https://github.com/chbarbosa/foodstock/issues/49) after #46, #47, #50 and #51. Preserve the required PostgreSQL gate and demonstrate effective enforcement of approved frontend and infrastructure checks before retiring Flutter.

## Backlog reconciliation

| Issue | Proposed disposition |
| --- | --- |
| [#2](https://github.com/chbarbosa/foodstock/issues/2) | Generalize Cloud Run listener compatibility to container ingress, bind to 0.0.0.0, honor PORT, and validate the actual container entry point, SIGTERM and Prisma cleanup. Coordinate with #48 and #24 before external exposure. |
| [#3](https://github.com/chbarbosa/foodstock/issues/3), [#18](https://github.com/chbarbosa/foodstock/issues/18) | Preserve completed Flutter evidence and use it as input to #50. |
| [#5](https://github.com/chbarbosa/foodstock/issues/5), [#6](https://github.com/chbarbosa/foodstock/issues/6), [#7](https://github.com/chbarbosa/foodstock/issues/7), [#8](https://github.com/chbarbosa/foodstock/issues/8), [#9](https://github.com/chbarbosa/foodstock/issues/9), [#10](https://github.com/chbarbosa/foodstock/issues/10), [#11](https://github.com/chbarbosa/foodstock/issues/11), [#13](https://github.com/chbarbosa/foodstock/issues/13) | Target React for planned web workflows and retain each issue's business acceptance criteria and dependencies. |
| [#12](https://github.com/chbarbosa/foodstock/issues/12) | Coordinate dispatcher scheduling with #48. Preserve database privileges, atomic processing, retry, concurrency and tenant isolation. |
| [#20](https://github.com/chbarbosa/foodstock/issues/20) | Preserve the historical gaps and replacement coverage. Close as superseded only after the #68 retirement PR merges. |
| [#40](https://github.com/chbarbosa/foodstock/issues/40) | Reassess the planned Flutter reporting increment for React test reports. Keep the approved Jest-first design and telemetry security. |

Coordinate related audit work on mandatory security scenario identity (#22), authentication abuse (#24), application observability (#27), dependency vulnerability inventory (#32) and agent isolation (#33). The backlog changes above require review and traceable updates to the corresponding issues.
