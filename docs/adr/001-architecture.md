# ADR-001 — Modular Monolith

Status: Accepted

## Context

FoodStock spans several restaurant inventory domains. Human contributors and AI agents need to develop those domains independently while sharing a backend deployment.

## Decision

- Build a modular monolith using NestJS and TypeScript. Organize modules around business domains.
- Start with Identity, Restaurant, Inventory, and Notification.
- Deploy the backend initially as a single application targeting AWS. Support horizontal scaling of the entire backend. The previous Cloud Run on Google Cloud Platform target is superseded by [ADR-011](011-frontend-cloud-baseline.md). Detailed AWS service selection remains subject to design approval.

## Rationale

Explicit module boundaries give contributors clear ownership and let humans and AI agents work independently against agreed interfaces. Deploying one application keeps initial operations together while allowing multiple backend instances to handle load.

## Alternatives considered

- **Traditional layered monolith.** Organizing code around technical layers can make business-domain ownership and boundaries harder to enforce.
- **Microservices architecture.** Separate deployments allow per-service scaling and release control and add distributed communication and operational complexity.

## Consequences

- Backend modules share a deployment and scale together. A module change can require a release of the whole backend.
- Independent development depends on explicit ownership and agreed interfaces. [ADR-002](002-inter-module-communication.md)

## Mandatory constraints

- Maintain explicit module boundaries. Modules must never directly access repositories owned by another module.
- Enforce architectural boundaries through automated checks and code reviews.
- Introducing microservices requires a new approved ADR.

## Future evolution

Consider extracting a module into an independent service only when measurable requirements justify it. Any move to microservices requires a new ADR approved by the technical lead.
