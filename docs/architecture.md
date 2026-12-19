# FoodStock architecture

FoodStock is a multi-tenant SaaS for restaurant inventory management and a demonstration of agentic software engineering under human technical leadership. The MVP covers restaurant-specific authorization, ingredients and stock movements, and notifications on entry into low stock.

The ADRs describe the accepted design. The human technical lead approved the 12 REST operations, nine permissions, API wire shapes and error mappings, Identity interface and v1 low-stock event envelope, subject to final verification. The initial Prisma migration and PostgreSQL security tests cover the database foundation. Application implementation, deployments and operational CI/CD gates are planned. [OpenAPI](api/openapi.yaml) · [Authorization contract](api/authorization-contract.md) · [Low-stock event schema](api/events/inventory-low-stock.v1.schema.json) · [Acceptance criteria](api/acceptance-criteria.md)

## Initial demonstration scope

The demonstration uses synthetic, predefined users, restaurants and memberships. Each membership has one fixed business role. MANAGER has all nine permissions and EMPLOYEE has five. Identity accepts email and password for sign-in and uses JWTs for protected requests. Users can discover their own active memberships and access restaurant resources only with the required current permission. Restaurant updates change only the name.

Inventory supports ingredient creation at zero stock without a low-stock event, ingredient and stock reads, name-only ingredient updates, receipts, withdrawals and movement history. Minimum-stock updates use a separate endpoint. Ingredients, movements and persisted low-stock notifications have filtered, deterministically ordered page-based lists. Notifications are a simple history without read/unread state. Public signup, credential recovery, restaurant provisioning, invitations, role assignment and membership management are outside the demonstration. Commercial requirements for these workflows need separate decisions.

## Technology stack

| Area | Approved stack |
| --- | --- |
| Backend | NestJS and TypeScript |
| Frontend | React, TypeScript and Vite |
| Data | PostgreSQL and Prisma |
| API contracts | OpenAPI |
| Tests | Jest and Supertest for the backend, Vitest, React Testing Library and Playwright for the frontend |
| Local infrastructure | Docker Compose, real PostgreSQL and LocalStack (subject to validation) |
| Target cloud and IaC | AWS and Terraform |
| Observability | OpenTelemetry |
| CI/CD and agent tooling | GitHub Actions and Codex |

[ADR-011](adr/011-frontend-cloud-baseline.md) records the technology baseline and transition. The existing Flutter web client and its validation continue until equivalent React behavior, security coverage and quality gates have been verified and retirement approved. The React target is a simple SPA using local React state and shared session management. Preserve same-origin API access and in-memory bearer tokens. Detailed AWS service selection is tracked in [Issue #48](https://github.com/chbarbosa/foodstock/issues/48).

## Modular monolith and ownership

One NestJS application contains four business modules with explicit ownership. Modules use approved public contracts across boundaries. The human technical lead is the integration owner, shared contract owner and database migration coordinator. See [ADR-001](adr/001-architecture.md), [ADR-002](adr/002-inter-module-communication.md) and [ADR-005](adr/005-module-ownership-and-authorization.md).

| Module | Owns |
| --- | --- |
| Identity | Users, authentication, restaurant memberships, roles, permissions and authorization |
| Restaurant | Restaurants and restaurant configuration |
| Inventory | Ingredients, stock movements, thresholds, inventory request idempotency records and Inventory-produced outbox events |
| Notification | Notifications and processed event records |

The map uses an inventory movement to illustrate the dependency on Identity's public interface and the event flow from Inventory to Notification.

```mermaid
flowchart LR
    Client["Web client (React target)"] --> API["NestJS request boundary"]
    subgraph Modules["NestJS business modules"]
        Identity
        Restaurant
        Inventory -->|"Committed low-stock event via outbox"| Notification
    end
    API -->|"Authenticate and authorize"| Identity
    API -->|"Authorized movement"| Inventory
```

## Authentication and tenant isolation

Sign-in accepts email and password in a JSON body. HTTP 400 uses `INVALID_CREDENTIALS` with the same outward behavior for known and unknown accounts, or `VALIDATION_ERROR` for malformed or invalid payloads. Protected routes return HTTP 401 with `WWW-Authenticate: Bearer` when the JWT is missing, expired or otherwise invalid. [Authentication acceptance criteria](api/acceptance-criteria.md#authentication)

1. The backend authenticates the user through a JWT.
2. Before any membership query, Identity sets transaction-scoped `app.user_id` from the verified JWT subject. Membership RLS permits reads only of that user's own memberships. On each protected restaurant request, including a replay, Identity reads the current membership role from PostgreSQL and derives permissions through a static TypeScript mapping. Revocations and role changes take effect on the next check, even with a still-valid JWT. The initial MVP has no permission cache.
3. After authorization, the backend sets transaction-scoped `app.restaurant_id` inside the transaction that executes tenant-owned queries. PostgreSQL RLS denies access when the required context is missing or invalid. Neither setting carries over on a reused connection after commit or rollback.

PostgreSQL uses a shared database and schema. Tenant-owned records carry a restaurant identifier. Tenant-aware foreign keys protect relationships, and the database rejects unauthorized tenant ownership changes. Runtime, migration and administrative roles are separate. The runtime role cannot own tenant tables, bypass RLS or assume privileged roles. Errors must avoid disclosing unauthorized resources. See [ADR-003](adr/003-multi-tenancy.md) and [ADR-006](adr/006-database-security-and-agent-isolation.md).

The request boundary must set context with `SET LOCAL` or parameterized `set_config(..., true)` inside the transaction. PostgreSQL treats these settings as assertions from the trusted application. Business permissions and safe API error mapping remain application responsibilities. Validate decimal input scale before database writes because PostgreSQL coerces values to the declared scale of `NUMERIC(15,3)`.

## Inventory transactions and request idempotency

The client generates a unique `Idempotency-Key` for each new movement, persists it with the pending payload across restarts and reuses it after an interrupted connection or a retryable failure. Inventory scopes the key by restaurant and authenticated user. Replay requires current authorization and visibility of the target ingredient. A canonical payload match, including equivalent decimal values, returns the original successful status and body. A conflicting payload returns HTTP 409. A contender can proceed after rollback. If the server-side waiting deadline expires, the contender receives retryable HTTP 503 with `Retry-After` when an appropriate interval can be provided. Concurrent uses of the same scoped key can produce at most one successful movement. Records are retained throughout the MVP. See [ADR-007](adr/007-request-idempotency.md) and the [OpenAPI contract](api/openapi.yaml) for the approved resolutions to its contract questions.

For a new operation, one PostgreSQL transaction claims the key, updates stock, records the movement with `performedBy` from the verified JWT subject, persists any low-stock outbox event and stores the successful result, as applicable. Withdrawals use an atomic conditional update. If stock is insufficient, the frontend informs the user of the conflict and refreshes current inventory. Rollback leaves no partial effects. See [ADR-004](adr/004-inventory-consistency.md).

Stock and thresholds use `NUMERIC(15,3)` and exact decimal arithmetic, with decimal strings on the wire. Movements must be positive and stock must stay nonnegative. The low-stock state starts at or below `minimumStock`. Only entry into that state, including entry caused by a threshold change, produces an event. Replenishment above the threshold permits a later notification. See [ADR-009](adr/009-inventory-business-rules.md).

## Transactional Outbox and notifications

```mermaid
flowchart LR
    Transaction["Inventory business transaction"]
    Outbox["Committed PostgreSQL outbox event"]
    Dispatcher["Dispatcher"]
    Consumer["Notification consumer"]
    Result["Notification and processed event ID committed together"]
    Transaction -->|"Commit"| Outbox
    Outbox -->|"Recoverable after application failure"| Dispatcher
    Dispatcher -->|"At-least-once delivery with stable event ID"| Consumer
    Consumer --> Result
```

Events are available to consumers only after commit. The dispatcher supports retries, and Notification uses the stable event ID to deduplicate delivery. Concurrent dispatchers must preserve one business effect. The MVP requires no external broker. Monitor failures, retries and pending events. See [ADR-008](adr/008-transactional-outbox.md).

The dedicated `foodstock_dispatcher` role uses explicit grants and RLS policies for necessary outbox reads and delivery metadata updates. It has no superuser, BYPASSRLS or privileged function access. Notification handles the trusted committed event through separate access, setting transaction-scoped `app.restaurant_id` from the event before atomically storing the notification and processed event ID under RLS. [ADR-006](adr/006-database-security-and-agent-isolation.md) · [ADR-008](adr/008-transactional-outbox.md)

## Deployment target and implementation prerequisites

Target AWS for one horizontally scalable backend application. Each backend instance runs all four modules, so the modules scale together. Dispatcher design must account for multiple instances and recoverable delivery when backend instances are unavailable or scaled to zero. Terraform will manage infrastructure with separate local and real AWS state and configuration. LocalStack evaluation must document supported services, limitations and production-only verification. See [ADR-001](adr/001-architecture.md), [ADR-008](adr/008-transactional-outbox.md) and [ADR-011](adr/011-frontend-cloud-baseline.md).

- Authorization on every protected request can affect PostgreSQL load and connection pool utilization. Monitor authorization latency, database load, pool utilization, API latency and operational costs. Consider distributed permission caching only with measurements and preserved revocation guarantees.
- Identity's sign-in database boundary uses `public.lookup_auth_credentials(text)` before tenant context is established. The Prisma transaction and connection-pool strategy still needs to enforce both transaction-scoped settings and verify isolation after commit and rollback in the application. [Authorization contract](api/authorization-contract.md)
- Exact dispatcher grants, outbox policy predicates and the consumer's tenant-scoped access require implementation design and review.
- Idempotency implementation still needs a waiting deadline and retry interval policy, a database contention strategy and client persistence. The contract defines the externally observable behavior.
- Outbox scheduling, event claiming and permanent-failure handling need implementation design and human review. Scheduling must account for delivery when backend instances are unavailable or scaled to zero.
