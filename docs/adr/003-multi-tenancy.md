# ADR-003 — Multi-Tenancy and Row-Level Security

Status: Accepted

## Context

FoodStock stores data for multiple restaurants. Requests must be confined to the restaurants and operations the authenticated user is authorized to access. A PostgreSQL connection may serve requests for different tenants over time.

## Decision

- Use a shared PostgreSQL database and shared schema. Every tenant-owned record must contain a restaurant identifier.
- Enforce tenant isolation with application-level authorization and PostgreSQL Row-Level Security (RLS).
- Before querying memberships, set transaction-scoped `app.user_id` from the verified JWT subject. Membership RLS permits reads only of that user's own memberships and denies access when `app.user_id` is missing or invalid. Membership lookup requires no restaurant context.
- For requests, set transaction-scoped `app.restaurant_id` only after checking current membership and the required permission for the requested restaurant. Set it inside the transaction that runs tenant-owned queries. Deny access when restaurant context is missing or invalid. Neither context may carry over on a reused connection after commit or rollback. See [ADR-005](005-module-ownership-and-authorization.md) and [ADR-008](008-transactional-outbox.md) for the separate event processing path.
- Use tenant-aware foreign keys to prevent cross-tenant relationships and reject unauthorized tenant ownership changes.
- Separate runtime, migration and administrative roles. The runtime role must never own tenant tables, bypass RLS or assume a privileged role.
- Handle database errors without disclosing sensitive information about unauthorized resources. See [ADR-006](006-database-security-and-agent-isolation.md).

## Rationale

A shared schema lets tenants use the same database structure. Application authorization verifies what the user may do for a restaurant. RLS enforces row access even when a query accidentally omits a tenant filter. Transaction scoping prevents tenant context from carrying over when a connection is reused.

## Alternatives considered

- **Separate database schemas per tenant.** This provides schema-level separation and requires tenant-specific schema selection and migrations.
- **Separate databases per tenant.** This provides database-level separation and requires tenant-specific provisioning, connections, and migrations.

## Mandatory constraints

- Changes to security policies or mandatory security tests require explicit approval from the human technical lead.
- Run the mandatory security tests against real PostgreSQL with production-equivalent runtime privileges. A failure must block pull request merges and production deployments.

### Mandatory security tests

- Authorized tenant access.
- Unauthorized cross-tenant reads, inserts, updates and deletions.
- Missing or invalid tenant context and queries that omit tenant filters.
- Cross-tenant foreign key rejection and unauthorized tenant ownership change rejection.
- Non-disclosing database errors when access to a resource is unauthorized.
- Self-only membership reads before restaurant context is set, including queries without a user filter and with missing or invalid user context.
- Isolation of both contexts on the same reused connection following commit and rollback.
