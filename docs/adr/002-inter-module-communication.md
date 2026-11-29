# ADR-002 — Inter-Module Communication

Status: Accepted

## Context

Modules own their internal data access. Notification reacts to entry into low stock, and producers and consumers need an agreed event contract. See [ADR-001](001-architecture.md) and [ADR-005](005-module-ownership-and-authorization.md).

## Decision

- Modules communicate through approved public interfaces and domain events. Consumers must never access a producer's internal repositories.
- Persist domain events in the same PostgreSQL transaction as the corresponding business operation.
- The MVP requires a Transactional Outbox for low-stock events. Inventory produces those events and Notification consumes them. See [ADR-004](004-inventory-consistency.md) and [ADR-008](008-transactional-outbox.md).
- Event consumers must process events idempotently. The MVP requires no external message broker.

## Rationale and consequences

Public interfaces preserve ownership and make dependencies explicit. The outbox keeps a committed stock change and its low-stock event consistent through application failures. Consumers depend on the shared event contract and must handle repeat delivery.

## Alternatives considered

- **Direct access to another module's repositories.** This exposes internal data access and breaks module boundaries.
- **Direct invocation for notification generation.** This couples Inventory's execution path to Notification's workflow.
- **An external message broker for the MVP.** This adds infrastructure and operational work. Revisit a broker if distributed communication becomes necessary.

## Mandatory constraints

Define shared event contracts before parallel implementation. Changes to shared contracts require approval from the human technical lead.

## Superseded decision

The earlier prototype allowance for in-memory-only low-stock delivery and the option to defer durable delivery are superseded. MVP delivery must satisfy [ADR-008](008-transactional-outbox.md).
