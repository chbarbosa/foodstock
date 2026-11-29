# ADR-006 — Database Security and Agent Isolation

Status: Accepted

## Database security

- Separate runtime, migration and administrative database roles. Apply least privilege and separation of duties. The runtime role must never own tenant tables, bypass RLS or assume a privileged role.
- Protect tenant-owned relationships with tenant-aware database constraints, including foreign keys, and reject unauthorized tenant ownership changes.
- Handle sensitive database errors without disclosing unauthorized resources.
- Set tenant context within the same database transaction that runs tenant-owned queries. Verify with real PostgreSQL and production-equivalent runtime privileges that tenant context is isolated across reused connections after both commit and rollback. See the mandatory security tests in [ADR-003](003-multi-tenancy.md).

## Agent isolation

- Run agent tasks in isolated development environments with synthetic data. Agents must never receive production credentials or administrative cloud access.
- Enforce limits on filesystem scope, network access and critical command execution. Require human approval for sensitive operations.
- Maintain traceability of agent tasks, commands, modifications, approvals and validation results. Keep secrets and customer data out of audit records.
- Use repository instructions to guide agent behavior and enforce permissions through the execution environment. See [AGENTS.md](../../AGENTS.md).
