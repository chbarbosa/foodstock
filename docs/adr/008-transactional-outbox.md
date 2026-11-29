# ADR-008 — Transactional Outbox

Status: Accepted

## Decision

- Persist low-stock events in PostgreSQL within the inventory business transaction. Events become observable to consumers only after commit. See [ADR-004](004-inventory-consistency.md).
- Committed events must remain recoverable after application failure. Support retries and assume at-least-once delivery.
- Give each event a stable unique ID for consumer deduplication. Notification owns idempotent processing and must persist the notification and its processed event identity atomically. Multiple dispatchers must never cause duplicate business effects.
- The MVP requires no external message broker. Dispatcher execution must account for multiple Cloud Run instances and scale-to-zero.
- Monitor processing failures, retries and pending events. Apply tenant isolation to outbox and notification processing. See [ADR-003](003-multi-tenancy.md) and [ADR-006](006-database-security-and-agent-isolation.md).

## Mandatory tests

- Before commit, an event is unavailable to consumers. Rollback leaves no event to deliver.
- Failure after commit leaves the event recoverable for delivery.
- Duplicate delivery and concurrent dispatchers produce no duplicate notification effects.
- A failed consumer transaction leaves no partial notification or processed-event record and permits retry.
- Dispatch and notification processing preserve tenant isolation.

## Open implementation questions

Dispatcher scheduling under Cloud Run scale-to-zero, event claiming across instances, the permanent-failure policy and tenant-scoped dispatcher access remain for implementation design and human review.
