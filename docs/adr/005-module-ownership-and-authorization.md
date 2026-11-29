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
- For every protected request, Identity checks the user's current permissions for the requested restaurant against PostgreSQL. A revoked membership must be denied on the next authorization check even when the JWT is still valid.
- Establish tenant context only after successful authorization. Apply the transaction and RLS requirements in [ADR-003](003-multi-tenancy.md).
- The initial MVP uses no permission cache. Monitor authorization latency, database load, connection pool utilization, API latency and operational costs. Introduce distributed caching only when measurements justify it and membership revocation guarantees can be preserved.

## Mandatory validation

Verify that an authorized user has access and that a subsequent protected request using a still-valid JWT is denied after membership revocation.
