# Restaurant authorization contract

The human technical lead approved this public interface and permission vocabulary for the MVP demonstration, subject to final verification. Identity owns authentication, membership, roles, permissions and authorization. For each protected restaurant request, including a successful movement replay, Identity reads the current membership role from PostgreSQL and derives permissions through a static TypeScript mapping without a permission cache. See [ADR-003](../adr/003-multi-tenancy.md), [ADR-005](../adr/005-module-ownership-and-authorization.md) and [ADR-006](../adr/006-database-security-and-agent-isolation.md).

## Sign-in database boundary

Identity calls `public.lookup_auth_credentials(text)` with a bound email parameter before setting request context. PostgreSQL trims surrounding spaces and lowercases the email for an exact match, with normalized uniqueness enforced on stored addresses. The function returns the user ID and password hash for one match or zero rows for an unknown email. Only the runtime login receives an execution grant. Identity must keep hashes and lookup results out of logs and responses and preserve the same observable invalid-credential behavior for unknown accounts and wrong passwords. [Authentication acceptance criteria](acceptance-criteria.md#authentication)

## Identity public interface

`Identity.authorizeRestaurant(request) → AuthorizationOutcome` is an in-process contract. The application request boundary or an authorized calling module supplies the inputs below.

| Input | Meaning |
| --- | --- |
| `authenticatedUserId` | Trusted user identifier from Identity's verified JWT principal. The caller must obtain it through the authentication boundary. |
| `requestedRestaurantId` | Untrusted restaurant identifier supplied by the client, e.g. the route parameter. |
| `requiredPermission` | One permission from the table below, selected by the server for the operation. |

| Outcome | Meaning |
| --- | --- |
| `allowed` | Returns a validated tenant context containing the authorized `restaurantId` bound to the authenticated user and checked permission for this request. Only Identity can issue this context. |
| `denied` | Returns no context. Missing or revoked membership, absent grants, unknown restaurants, and unknown permissions deny by default. |
| `unavailable` | Returns no context. The authoritative permission check could not complete because a required dependency was unavailable. |

Before querying memberships, Identity sets transaction-scoped `app.user_id` from the verified JWT subject. Membership RLS permits reads only of that user's own memberships and denies access if the context is missing or invalid. Identity evaluates current active membership and the required grant from its assigned role together. Membership revocation or a role change takes effect on the next check after commit, even with a still-valid JWT. The grant is specific to the checked restaurant, user and operation. Callers must obtain a fresh result for each protected request and must never reuse the context across users or requests. JWT claims establish identity and cannot substitute for current restaurant grants.

On `allowed`, the caller sets transaction-scoped `app.restaurant_id` inside the transaction running tenant-owned queries. Tenant-owned queries require valid restaurant context. Neither database context carries over after commit or rollback. The API uses the same generic HTTP 404 `RESOURCE_NOT_FOUND` for `denied` and missing or inaccessible resources. A missing, expired or otherwise invalid bearer JWT produces HTTP 401 `UNAUTHENTICATED` with `WWW-Authenticate: Bearer`. A known authorization dependency outage produces HTTP 503 `SERVICE_UNAVAILABLE`. Unexpected failures terminate the request with a generic HTTP 500 `INTERNAL_ERROR`. Failure paths must stop before tenant queries or movement replay and exclude internal exception, membership, permission and database details from responses. [Authentication acceptance criteria](acceptance-criteria.md#authentication)

`GET /me/restaurant-memberships` uses the JWT subject alone. Identity reads the subject's current active memberships under self-only RLS, excludes revoked memberships, and returns each restaurant ID and its assigned role's effective permissions. Discovery carries no validated tenant context. Flutter may use the result for navigation. Every protected request still requires a fresh server-side authorization check and denies access by default. Restaurant details require `restaurant:read`.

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
