# Restaurant authorization contract

The human technical lead approved this public interface and permission vocabulary for the MVP demonstration, subject to final verification. Identity owns authentication, membership, roles, permissions and authorization. Every protected restaurant request, including a successful movement replay, checks current grants in PostgreSQL without a permission cache. See [ADR-003](../adr/003-multi-tenancy.md), [ADR-005](../adr/005-module-ownership-and-authorization.md) and [ADR-006](../adr/006-database-security-and-agent-isolation.md).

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

Identity evaluates current membership and the required grant together. A check after revocation is committed returns `denied` even if the JWT remains valid. The grant is specific to the checked restaurant, user and operation. Callers must obtain a fresh result for each protected request and must never reuse the context across users or requests. JWT claims establish identity and cannot substitute for current restaurant grants.

On `allowed`, the caller establishes the authorized restaurant context inside the transaction running tenant-owned queries and uses it for the entire transaction. Tenant-owned queries require valid transaction context. The API uses the same generic HTTP 404 `RESOURCE_NOT_FOUND` for `denied` and missing or inaccessible resources. A missing, expired or otherwise invalid bearer JWT produces HTTP 401 `UNAUTHENTICATED` with `WWW-Authenticate: Bearer`. A known authorization dependency outage produces HTTP 503 `SERVICE_UNAVAILABLE`. Unexpected failures terminate the request with a generic HTTP 500 `INTERNAL_ERROR`. Failure paths must stop before tenant queries or movement replay and exclude internal exception, membership, permission and database details from responses. [Authentication acceptance criteria](acceptance-criteria.md#authentication)

`GET /me/restaurant-memberships` uses the JWT subject alone. Identity reads the subject's current active memberships and effective MVP grants from PostgreSQL, excludes revoked memberships, and returns each restaurant ID and its current permissions. An active membership with zero grants appears with `permissions: []` and grants no restaurant resource access. Discovery carries no validated tenant context. Flutter may use the result for navigation. Every protected request still requires a fresh server-side authorization check and denies access by default. Restaurant details require `restaurant:read`.

## Approved MVP permissions

| Permission | Operation |
| --- | --- |
| `restaurant:read` | Read restaurant details. |
| `restaurant:update` | Update the restaurant name. |
| `inventory:ingredients:read` | List ingredients and read ingredient details and stock. |
| `inventory:ingredients:create` | Create an ingredient. |
| `inventory:movements:create` | Record a receipt or withdrawal and replay an authorized successful movement. |
| `inventory:movements:read` | List movement history for an ingredient. |
| `inventory:thresholds:update` | Update an ingredient's minimum stock threshold. |
| `notifications:read` | List persisted low-stock notifications. |

Permissions are explicit. A write grant does not imply a separate read grant. The response to a successful write includes the result defined by that write operation. The demonstration uses predefined synthetic users, restaurants and memberships with different grants. Commercial role names, grant assignment rules and membership management workflows require separate business decisions.

## Module boundaries

Restaurant, Inventory and Notification use Identity's public interface for user authorization. Identity serves discovery from its own membership data. Cross-module calls use approved public interfaces or domain events and never use another module's internal repositories. Notification consumes the committed Inventory event through the outbox and uses its own repositories. The dispatcher and consumer require separately reviewed, least-privilege tenant-scoped access under ADR-008. This interface remains part of Identity.
