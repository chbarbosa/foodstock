# ADR-008 — Transactional Outbox

Status: Accepted

Deployment terminology follows [ADR-011](011-frontend-cloud-baseline.md).

## Decision

- Persist low-stock events in PostgreSQL within the inventory business transaction. Events become observable to consumers only after commit. See [ADR-004](004-inventory-consistency.md).
- Committed events must remain recoverable after application failure. Support retries and assume at-least-once delivery.
- Give each event a stable unique ID for consumer deduplication. Notification owns idempotent processing and must persist the notification and its processed event identity atomically. Multiple dispatchers must never cause duplicate business effects.
- The MVP requires no external message broker. Dispatcher execution must account for multiple backend instances and recoverable delivery when backend instances are unavailable or scaled to zero.
- Use the dedicated `foodstock_dispatcher` database role to discover committed outbox work across restaurants. Explicit grants and RLS policies limit the role to reading the outbox data needed for delivery and updating only delivery metadata for claiming, retrying and recording outcomes. Event identity, restaurant ownership and payload are immutable to this role. It has no access to memberships, inventory, notifications or processed-event records. Apply the role restrictions in [ADR-006](006-database-security-and-agent-isolation.md).
- Notification processes a trusted committed outbox event under separate, tenant-scoped RLS access. Set transaction-scoped `app.restaurant_id` from the event's restaurant before using Notification repositories. Both the notification and processed event identity are written within that scope, which is cleared on commit or rollback.
- Monitor processing failures, retries and pending events. Apply tenant isolation to outbox and notification processing. See [ADR-003](003-multi-tenancy.md) and [ADR-006](006-database-security-and-agent-isolation.md).

## Mandatory tests

- Before commit, an event is unavailable to consumers. Rollback leaves no event to deliver.
- Failure after commit leaves the event recoverable for delivery.
- Duplicate delivery and concurrent dispatchers produce no duplicate notification effects.
- A failed consumer transaction leaves no partial notification or processed-event record and permits retry.
- Dispatch and notification processing preserve tenant isolation.
- Against real PostgreSQL with production-equivalent dispatcher privileges, verify that required outbox operations succeed and that access to other data, changes to event identity, tenant or payload, and privilege escalation are denied.

## Open implementation questions

Dispatcher scheduling when backend instances are unavailable or scaled to zero, event claiming across instances, the permanent-failure policy and the exact outbox grants and RLS predicates remain for implementation design and human review.
