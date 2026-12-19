# ADR-009 — Inventory Business Rules and Decimal Precision

Status: Accepted

Client technology follows [ADR-011](011-frontend-cloud-baseline.md).

## Stock state and notifications

- An ingredient is in low stock when its quantity is less than or equal to `minimumStock`.
- Generate a low-stock event only when an ingredient transitions from normal stock into low stock. Notification processes that event idempotently. See [ADR-008](008-transactional-outbox.md).
- Further withdrawals while already in low stock produce no repeated notification. Replenishment above `minimumStock` permits a future low-stock notification on re-entry.
- A threshold change generates an event when it causes entry into low stock.
- Periodic reminders are outside the MVP.

## Units and precision

- Support `UNIT`, `KG`, `G`, `L` and `ML`. Automatic unit conversion and additional business rules require approval.
- Store inventory quantities and thresholds in PostgreSQL as `NUMERIC(15,3)`. Use Decimal.js or a compatible exact decimal representation in TypeScript across backend and React client. Require exact decimal arithmetic in the transitional Dart client.
- Represent quantities and thresholds as decimal strings in JSON and API contracts. Reject invalid and non-finite values, negative values where prohibited, and inputs with more than three decimal places. Never silently round inputs.
- Inventory must remain nonnegative and movement quantities must be strictly positive. Never use JavaScript `number` or Dart `double` for inventory arithmetic. See [ADR-004](004-inventory-consistency.md).

## Mandatory tests

- Cover equality at `minimumStock`, adjacent representable values above and below it, and the limits of the approved storage precision.
- Verify decimal string serialization and round trips without precision loss. Reject invalid, non-finite and over-scale inputs and prohibited signs, including a zero movement.
- Verify exact concurrent withdrawals against real PostgreSQL, with no overselling or negative inventory.
- Verify normal-to-low transitions, continued low stock, replenishment to and above the threshold, re-entry after replenishment, and threshold changes that do or do not cause entry into low stock.
