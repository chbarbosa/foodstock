# Restaurant authorization contract

The human technical lead approved this public interface and permission vocabulary for the MVP demonstration, subject to final verification. Identity owns authentication, membership, roles, permissions and authorization. For each protected restaurant request, including a successful movement replay, Identity reads the current membership role from PostgreSQL and derives permissions through a static TypeScript mapping without a permission cache. See [ADR-003](../adr/003-multi-tenancy.md), [ADR-005](../adr/005-module-ownership-and-authorization.md) and [ADR-006](../adr/006-database-security-and-agent-isolation.md).

## Sign-in database boundary

Identity calls `public.lookup_auth_credentials(text)` with a bound email parameter before setting request context. PostgreSQL trims surrounding spaces and lowercases the email for an exact match, with normalized uniqueness enforced on stored addresses. The function returns the user ID and password hash for one match or zero rows for an unknown email. Only the runtime login receives an execution grant. Identity must keep hashes and lookup results out of logs and responses and preserve the same observable invalid-credential behavior for unknown accounts and wrong passwords. [Authentication acceptance criteria](acceptance-criteria.md#authentication)

## Identity public interface

[`RestaurantAuthorization`](../../backend/src/shared/authorization.ts) is Identity's in-process contract. Consumers inject it with the NestJS `RESTAURANT_AUTHORIZATION` token. The application request boundary or an authorized calling module supplies the inputs below.

After installing backend dependencies, run `npx prisma generate --config prisma.config.ts` from `backend/` to generate the `Prisma.TransactionClient` type before building or type-checking.

| Input | Meaning |
| --- | --- |
| `userId` | Trusted user identifier from Identity's verified JWT principal. The caller must obtain it through the authentication boundary. |
| `restaurantId` | Untrusted restaurant identifier supplied by the client, e.g. the route parameter. |
| `permission` | One permission from the table below, selected by the server for the operation. |
| `operation` | Async callback that uses the supplied `Prisma.TransactionClient` for tenant-owned queries. |

### Transaction and RLS lifecycle

1. `executeAuthorized` opens a transaction and sets transaction-local `app.user_id` from the verified JWT subject before querying memberships. Membership RLS limits reads to that user's own memberships and denies access if the user context is missing or invalid.
2. Identity checks the current active membership and effective role grant for the requested restaurant in PostgreSQL on every call, including replays. Committed revocations and role changes take effect on the next check even if the JWT remains valid.
3. Only after the check succeeds, Identity sets transaction-local `app.restaurant_id` and invokes `operation(tx)` in the same transaction. Tenant RLS denies access if the restaurant context is missing or invalid. The callback must await all work that uses `tx` and use it only within the callback.
4. `executeAuthorized` resolves with the callback result only after commit. A rejected callback rolls back and its error propagates. Both context settings expire on commit or rollback, including when PostgreSQL reuses the connection.

### Failure semantics

Authorization failures reject `executeAuthorized` before invoking the callback, running tenant queries or returning a stored movement result. The HTTP boundary uses these mappings and excludes internal exception, membership, permission and database details from responses.

| Condition | HTTP response |
| --- | --- |
| Missing or revoked membership, absent grant, unknown restaurant or unknown permission | `404 RESOURCE_NOT_FOUND`, with the same generic body as a missing or inaccessible resource |
| A known authorization dependency outage prevents the check | `503 SERVICE_UNAVAILABLE` |
| Unexpected failure | Generic `500 INTERNAL_ERROR` |
| Missing, expired or invalid bearer JWT, rejected by authentication before calling `executeAuthorized` | `401 UNAUTHENTICATED` with `WWW-Authenticate: Bearer` |

### Functional tests

Register [`mockRestaurantAuthorization`](../../backend/test/support/authorization.mock.ts) in a Nest testing module with a synthetic grant and a fixture transaction client. It invokes the callback only for the exact grant and otherwise rejects with the generic 404. Real PostgreSQL tests with the production authorization provider are required to verify RLS and transaction behavior.

`GET /me/restaurant-memberships` uses the JWT subject alone. Identity reads the subject's current active memberships under self-only RLS, excludes revoked memberships, and returns each restaurant ID and its assigned role's effective permissions. Discovery carries no validated tenant context. The client may use the result for navigation. Every protected request still requires a fresh server-side authorization check and denies access by default. Restaurant details require `restaurant:read`.

## Approved MVP permissions

| Permission | Operation | MANAGER | EMPLOYEE |
| --- | --- | --- | --- |
| `restaurant:read` | Read restaurant details. | Yes | Yes |
| `restaurant:update` | Update the restaurant name. | Yes | |
| `inventory:ingredients:read` | List ingredients and read ingredient details and stock. | Yes | Yes |
| `inventory:ingredients:create` | Create an ingredient. | Yes | |
| `inventory:ingredients:update` | Update the ingredient name. | Yes | |
| `inventory:movements:create` | Record a receipt or withdrawal and replay an authorized successful movement. | Yes | Yes |
| `inventory:movements:read` | List movement history for an ingredient. | Yes | Yes |
| `inventory:thresholds:update` | Update an ingredient's minimum stock threshold. | Yes | |
| `notifications:read` | List persisted low-stock notifications. | Yes | Yes |

Each restaurant membership stores one predefined business role. The static mapping grants MANAGER all nine permissions and EMPLOYEE the five shown above. The MVP has no individual permission customization. Permissions are explicit. A write grant does not imply a separate read grant. The response to a successful write includes the result defined by that write operation. The demonstration uses predefined synthetic users, restaurants and role assignments. Role assignment and membership management workflows remain outside the demonstration.

## Module boundaries

Restaurant, Inventory and Notification use Identity's public interface for user authorization. Identity serves discovery from its own membership data. Cross-module calls use approved public interfaces or domain events and never use another module's internal repositories. The dedicated `foodstock_dispatcher` database role has outbox-only access. Notification uses its own repositories under RLS in a transaction scoped to the committed event's restaurant. [ADR-008](../adr/008-transactional-outbox.md)
