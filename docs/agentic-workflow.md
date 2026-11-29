# FoodStock agentic engineering workflow

## Completed experiments

| Stage | Role and handoff |
| --- | --- |
| 1. Human architectural decisions | The technical lead established the architectural direction, stack and constraints for the SaaS. |
| 2. Repository initialization | The initialization agent established the repository scaffold for code, documentation and future infrastructure. |
| 3. AGENTS.md context engineering | The project recorded decision authority, scope, security and quality expectations in repository instructions. |
| 4. Read-only onboarding and context validation | An agent inspected repository structure and instructions and validated the context available for later tasks. |
| 5. Architecture documentation | The documentation agent recorded initial design decisions as ADRs. |
| 6. Independent architecture review | An independent reviewer produced findings for the technical lead without assuming ownership of the decisions. |
| 7. Human review of findings | The technical lead reviewed the findings and approved the decisions to consolidate. |
| 8. Architecture consolidation | The consolidation agent updated the ADRs and repository instructions and added an architecture overview and this workflow record. |
| 9. MVP contract design | The contract agent produced OpenAPI, the authorization interface and permission vocabulary, the v1 low-stock event schema and acceptance scenarios. |
| 10. Independent contract baseline review | An independent reviewer assessed the contracts and repository baseline and returned findings to the technical lead. |
| 11. Human contract approval | The technical lead approved the demonstration scope and shared contract decisions subject to final verification and took ownership of integration, shared contracts and migrations. |
| 12. Targeted correction | The correction agent applied the approved changes to the contracts and documentation, recorded the sign-in challenge issue and ran document and schema checks. |
| 13. Final authentication correction | The technical lead approved HTTP 400 for invalid JSON-body sign-in credentials and retained HTTP 401 with a Bearer challenge for failed JWT authentication on protected routes. The correction agent updated the contracts and the event schema approval label. |

## How work is handed off

The human technical lead assigns a role, task scope, acceptance criteria and file ownership. Agents read the repository instructions and relevant ADRs before editing. A producer hands off repository artifacts and validation results. An independent reviewer evaluates the artifacts and records findings for the technical lead, who approves architectural decisions and scope changes and coordinates shared contracts and database migrations. These stages used manual, sequential orchestration.

[AGENTS.md](../AGENTS.md) records operating restrictions and reporting expectations. The approved security requirements call for execution permissions that enforce isolation and traceability of tasks, commands, modifications, approvals and validation results. Audit records must exclude secrets and customer data. See [ADR-006](adr/006-database-security-and-agent-isolation.md).

## Planned capabilities

- Complete targeted independent verification before GitHub publication.
- Add automated build, test, static analysis, architectural boundary and security checks as implementation proceeds. Use GitHub Actions to enforce mandatory merge and deployment gates.
- Use isolated branches or worktrees for planned parallel agent work. Agree on shared contracts before parallel implementation and assign file ownership.
- Evaluate automated orchestration after the handoff and approval workflow is established. Automated orchestration, operational CI/CD gates and parallel agent execution are planned capabilities and have yet to be implemented or exercised.
