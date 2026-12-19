# ADR-004 — Inventory Consistency

Status: Accepted

Deployment terminology follows [ADR-011](011-frontend-cloud-baseline.md).

## Context

Requests may withdraw stock from the same inventory record concurrently, including from different backend instances. Successful movements need corresponding history, and Notification needs to know when stock enters the low-stock state.

## Decision

- Require strictly positive movement quantities. Use exact decimal arithmetic and storage as specified in [ADR-009](009-inventory-business-rules.md).
- Use an atomic conditional database update so a withdrawal succeeds only when available stock covers the requested quantity. Enforce nonnegative inventory with database constraints.
- In one PostgreSQL transaction, claim the request idempotency key, perform the atomic conditional inventory update, record the inventory movement, persist the low-stock outbox event, and persist the successful operation result, as applicable. See [ADR-007](007-request-idempotency.md) and [ADR-008](008-transactional-outbox.md).
- Record the verified JWT subject's user ID as `performedBy` on each movement. Include it in movement history and the stored successful result.
- A rollback must leave no partial business effects. A failed movement must leave inventory unchanged and create no movement history, low-stock outbox event or successful result.
- Return a business conflict when an authorized withdrawal cannot be fulfilled because stock is insufficient. The frontend must inform the user and refresh current inventory after that conflict.
- Persist a low-stock event on entry into the low-stock state, including when a threshold change causes that transition. See [ADR-009](009-inventory-business-rules.md).

## Rationale

PostgreSQL evaluates and applies the conditional withdrawal where concurrent requests share state. A database constraint guards against negative quantities. One transaction keeps successful inventory effects, event persistence and replayable results consistent.

## Alternatives considered

- **Application-level synchronization.** Synchronization within one backend instance cannot guarantee consistency across multiple backend instances.
- **Pessimistic locking.** Explicitly locking rows before checking and updating stock can serialize withdrawals and adds lock management and contention.
- **Optimistic locking.** Version checks detect conflicting writes and require handling version conflicts separately from insufficient stock.

## Mandatory constraints

- Do not rely on application-level synchronization for inventory consistency across backend instances.
- Do not disclose information about unauthorized resources. Apply [ADR-003](003-multi-tenancy.md) and [ADR-006](006-database-security-and-agent-isolation.md).
- Run concurrency tests against real PostgreSQL using independent database connections.

### Mandatory tests

- Successful withdrawal, insufficient stock and prevention of negative inventory.
- Concurrent withdrawals that compete for the same available stock.
- Rollback of the applicable transaction effects and prevention of cross-tenant access.
- Low-stock event generation and duplicate delivery handling. See [ADR-008](008-transactional-outbox.md) and [ADR-009](009-inventory-business-rules.md).
- Request replay and concurrent use of the same key. See [ADR-007](007-request-idempotency.md).
- Movement attribution from the verified JWT identity, including history and replay. Reject client-supplied `performedBy`.
