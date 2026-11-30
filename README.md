# FoodStock — Human-led, AI-first Software Engineering

## Project Overview

FoodStock is a multi-tenant restaurant inventory SaaS prototype and a practical experiment in human-governed agentic software development. Its business goal is to give restaurant teams an accurate record of what is in stock, how it changed and when it needs replenishment.

The initial demonstration covers 12 REST operations and nine permissions. It uses synthetic, predefined users, restaurants and memberships with a MANAGER or EMPLOYEE role per membership. Users sign in with email and password, use a JWT on protected requests, discover their own memberships and, with the required grants, read restaurant details or change the restaurant name.

Inventory operations cover ingredient creation at zero stock without a low-stock event, ingredient and stock reads, name-only ingredient updates, receipts, withdrawals, movement history, separate minimum-stock updates and consultation of persisted low-stock notifications. Ingredient, movement and notification lists are paginated. Public signup, credential recovery, restaurant provisioning, invitations, role assignment and membership management are outside the demonstration. Commercial requirements for those workflows remain to be defined.

The repository contains accepted architecture decisions and MVP contracts approved by the human technical lead, subject to final verification. Sign-in uses HTTP 400 for invalid credentials, and protected routes use HTTP 401 with a Bearer challenge when JWT authentication fails. Application directories are scaffolded. [Authentication acceptance criteria](docs/api/acceptance-criteria.md#authentication)

## Target Technology Stack

| Area | Approved technology |
| --- | --- |
| Backend and API | NestJS, TypeScript and OpenAPI |
| Client | Flutter and Dart |
| Data | PostgreSQL and Prisma |
| Testing | Jest and Supertest for the backend, Flutter Test and `integration_test` for the client |
| Infrastructure and delivery | Docker Compose, GitHub Actions and Google Cloud Run |
| Agent work | Codex |

OpenAPI documents the contract, and Codex has been used for documentation and review. Framework initialization, test infrastructure and delivery tooling are planned.

## Architecture

The planned NestJS modular monolith contains Identity, Restaurant, Inventory and Notification. Identity checks current restaurant permissions in PostgreSQL on every protected request, including movement replays. The shared PostgreSQL schema will use row-level security with tenant context set inside authorized transactions.

Inventory uses exact decimal arithmetic and atomic conditional withdrawals. One transaction claims the request idempotency key, updates stock, records the movement, writes a low-stock outbox event when applicable and stores the successful result. A Transactional Outbox makes committed events recoverable, and Notification processes repeat deliveries idempotently. [Architecture overview](docs/architecture.md) · [Accepted ADRs](docs/adr/)

## Agentic Engineering

The technical lead owns architectural and shared-contract decisions. `AGENTS.md` gives role-specialized agents the scope, security and validation context for their work. The stages exercised so far used manual, sequential orchestration and artifact-based handoffs. Independent agents reviewed the architecture and contract baseline, the lead approved decisions, and a targeted correction pass applied them and checked the documents and schemas. [Agentic workflow](docs/agentic-workflow.md)

```mermaid
flowchart LR
    Decisions["Human decisions and AGENTS.md"] --> Draft["Architecture and contract artifacts"]
    Draft --> Review["Independent review"]
    Review --> Approval["Human approval"]
    Approval --> Corrections["Targeted corrections and validation"]
```

## Repository Navigation

| Artifact | Location |
| --- | --- |
| Agent instructions | [AGENTS.md](AGENTS.md) |
| Architecture and workflow | [Architecture overview](docs/architecture.md) · [Agentic workflow](docs/agentic-workflow.md) |
| Architecture decisions | [Accepted ADRs](docs/adr/) |
| REST API | [OpenAPI contract](docs/api/openapi.yaml) |
| Domain event | [Low-stock event schema](docs/api/events/inventory-low-stock.v1.schema.json) |
| Authorization and verification | [Authorization contract](docs/api/authorization-contract.md) · [Acceptance criteria](docs/api/acceptance-criteria.md) |

## Roadmap

Architecture decisions, contract design, baseline review, human approval and targeted documentation corrections are complete. Final independent verification and GitHub publication are pending.

- Establish the engineering baseline and a runnable PostgreSQL test harness for isolation, rollback and concurrency tests.
- Implement the backend and Flutter client against the verified contracts.
- Exercise parallel agent execution with Git worktree isolation and enforce automated quality gates in GitHub Actions.
- Deploy the backend to Google Cloud Run after implementation and deployment checks pass.
