# ADR-005 — Module Ownership and Authorization

Status: Accepted

## Decision

| Module | Owns |
| --- | --- |
| Identity | Users, authentication, restaurant memberships, roles, permissions and authorization |
| Restaurant | Restaurants and restaurant configuration |
| Inventory | Ingredients, stock movements, stock thresholds, inventory request idempotency records and Inventory-produced outbox events |
| Notification | Notifications and processed event records |

Modules access capabilities and data owned by another module only through approved public contracts. A designated integration owner coordinates shared contracts and database migrations. See [ADR-001](001-architecture.md) and [ADR-002](002-inter-module-communication.md).

## Authorization

- A JWT establishes the authenticated user identity. Identity exposes a public authorization interface.
- Assign one predefined business role per restaurant membership. MANAGER has all nine permissions. EMPLOYEE has the five permissions listed in the [authorization contract](../api/authorization-contract.md). The MVP has no individual permission customization.
- For every protected request, including replays, Identity reads the user's current membership and its MANAGER or EMPLOYEE role from PostgreSQL. Identity derives effective permissions from a static TypeScript mapping. PostgreSQL stores the role on each membership. The MVP schema has no role or permission lookup tables. Committed revocations and role changes take effect on the next authorization check even when the JWT is still valid.
- Set transaction-scoped `app.user_id` from the verified JWT subject before membership queries. Establish transaction-scoped `app.restaurant_id` only after successful request authorization. Apply the transaction and RLS requirements in [ADR-003](003-multi-tenancy.md).
- The initial MVP uses no permission cache. Monitor authorization latency, database load, connection pool utilization, API latency and operational costs. Introduce distributed caching only when measurements justify it and membership revocation guarantees can be preserved.

## Mandatory validation

Verify both role mappings across restaurants. Verify that a subsequent protected request using a still-valid JWT is denied after membership revocation or a role change that removes the required permission.
