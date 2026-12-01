# ADR-006 — Database Security and Agent Isolation

Status: Accepted

## Database security

- Separate runtime, migration and administrative database roles. Apply least privilege and separation of duties. The runtime role must never own tenant tables, bypass RLS or assume a privileged role.
- Identity may retrieve a single credential record by normalized email through `public.lookup_auth_credentials(text)`. The function is executable by the runtime login and runs under a dedicated non-login owner with an explicit RLS policy and read access to only the required user columns. Runtime cannot read the credential table directly.
- Use a dedicated `foodstock_dispatcher` role with explicit grants and RLS policies limited to the outbox reads and delivery-state changes needed to dispatch events. The role must never own tenant tables, be a superuser, have BYPASSRLS, assume a privileged role or use privileged database functions. Notification processing uses separate tenant-scoped access. See [ADR-008](008-transactional-outbox.md).
- Protect tenant-owned relationships with tenant-aware database constraints, including foreign keys, and reject unauthorized tenant ownership changes.
- Handle sensitive database errors without disclosing unauthorized resources.
- Set `app.user_id` within the transaction that queries memberships and `app.restaurant_id` only after request authorization within the transaction that runs tenant-owned queries. Verify with real PostgreSQL and production-equivalent privileges that both contexts are isolated across reused connections after commit and rollback. See the mandatory security tests in [ADR-003](003-multi-tenancy.md).

## Agent isolation

- Run agent tasks in isolated development environments with synthetic data. Agents must never receive production credentials or administrative cloud access.
- Enforce limits on filesystem scope, network access and critical command execution. Require human approval for sensitive operations.
- Maintain traceability of agent tasks, commands, modifications, approvals and validation results. Keep secrets and customer data out of audit records.
- Use repository instructions to guide agent behavior and enforce permissions through the execution environment. See [AGENTS.md](../../AGENTS.md).
