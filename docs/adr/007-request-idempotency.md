# ADR-007 — Request Idempotency

Status: Accepted

Client terminology follows [ADR-011](011-frontend-cloud-baseline.md).

## Decision

- The client generates a unique idempotency key for each new inventory movement operation. Retries of that operation reuse the original key.
- Persist idempotency records in PostgreSQL. Enforce uniqueness across restaurant, authenticated user and idempotency key.
- Detect reuse of a key with a different operation payload and return HTTP 409.
- Verify authorization before replaying a stored result. Replay of a successful operation returns its original result without repeating business effects. See [ADR-005](005-module-ownership-and-authorization.md).
- Claim the key and persist the successful result in the same PostgreSQL transaction as the inventory changes. Concurrent requests with the same scoped key may produce at most one successful business operation. See [ADR-004](004-inventory-consistency.md).
- Retain idempotency records throughout the MVP without automatic expiration.

## Mandatory tests

- Duplicate requests return the original successful result and apply business effects once.
- Concurrent requests with the same scoped key yield at most one successful business operation.
- Conflicting payloads that reuse a scoped key return HTTP 409.
- Keys and stored results remain isolated across restaurants and authenticated users.
- Revoked access prevents result replay even with a still-valid JWT.
- Rollback undoes the key claim made in the transaction and leaves no partial business effects or successful result.
- A retry after a response is lost following commit returns the original result without repeating the operation.

## Open implementation questions

- How will the API carry and validate the key, and how will the client preserve it across retries?
- How will the system compare operation payloads, including equivalent decimal representations?
- How will concurrent requests behave while the first transaction is unresolved?
- Which parts of the successful response will be stored and replayed, and how will failed operations affect key reuse?
