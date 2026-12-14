# ADR-010 — Agentic Observability

Status: Accepted

The Tech Lead approved the architectural decisions in [Issue #36](https://github.com/chbarbosa/foodstock/issues/36). This ADR and its integration require human review.

## Context

FoodStock needs to observe its agent-assisted engineering workflow to understand where runs fail, where time is spent, and where the available evidence has gaps. This is engineering-process observability. Application observability is tracked separately in [Issue #27](https://github.com/chbarbosa/foodstock/issues/27).

## Decision

- Use OpenTelemetry and OTLP as the common telemetry standard. Prefer telemetry emitted by the agent harness, starting with Codex, and collect it through a central collection point. Add complementary instrumentation only when an experiment identifies a gap that justifies the additional maintenance and data exposure.
- Start with metrics only, using a local OpenTelemetry Collector and local output. Keep logs and traces disabled until separately reviewed.
- Where the signal and harness support it, correlate the ticket, branch, run, agent, skill, trace, and span. Keep high-cardinality individual identifiers out of metric dimensions. Trace and span correlation is subject to the later review of those signals.
- Keep GitHub authoritative for approvals and CI authoritative for mandatory validation. Telemetry can support investigation and measurement.

## Rationale and consequences

A common protocol gives FoodStock a consistent collection path across harnesses. Using native signals first limits custom code and allows the team to measure which gaps need attention. A local, metrics-only start limits exposure and operational overhead while providing an initial view of the workflow. Run-level reconstruction and skill lifecycle analysis may be incomplete, and reports must account for missing signals and delivery loss.

## Alternatives considered

- **Custom instrumentation from the outset.** It could expose workflow events missing from the harness, with added maintenance and data exposure before the gaps are understood.
- **Enable logs and traces with metrics from the start.** This would provide more diagnostic context and expand the amount and sensitivity of data requiring review.
- **Export directly to a hosted backend.** This would add external data transfer and a service dependency during the experiment.

## Security policy

- Source-side allowlisting is recommended when the harness supports it. Disable capture of excluded content wherever the harness provides controls. Exclude personal data, customer data, secrets, credentials, raw prompts, and sensitive tool payloads.
- Treat the Collector as a trusted security boundary. It must enforce a default-deny allowlist of approved signals, metric names, and attributes, including permitted values where needed, before any persistence or downstream export. This applies to local output and diagnostic sinks. If filtering fails, the affected telemetry must be dropped or rejected.
- When the harness cannot filter at the source, unfiltered attributes may be present in Collector memory before filtering. Access to the Collector process, host, or memory dumps can expose that data. Restrict that access and keep raw capture, payload logging, and diagnostic dumps disabled. Internal Collector logs must suppress or redact payloads and attribute values that have not passed the allowlist, including on parsing and processor error paths.
- Keep telemetry output local during the initial phase. External telemetry export requires explicit Tech Lead approval before activation, including approval of the destination and data to be sent.
- Preserve module ownership, use of approved public interfaces, and request authorization under [ADR-005](005-module-ownership-and-authorization.md). Preserve database least privilege, agent isolation, synthetic data, enforced filesystem, network, and command limits, and human approval for sensitive operations under [ADR-006](006-database-security-and-agent-isolation.md). Collection grants no additional access to application data, production credentials, or administrative cloud privileges.
- Keep the required audit trail of agent tasks, commands, modifications, approvals, and validation results free of secrets and customer data. Missing mandatory security evidence or human approval blocks integration regardless of telemetry availability.

## Resilience strategy

Use bounded buffering and retries where the harness and Collector support them. Agents continue working during a Collector or output outage, subject to the existing approval and validation gates. Treat telemetry delivery as best effort. Durable buffering and recovery across process restarts require experimental validation. Measure loss and revisit the strategy after two to three sprints of observation.

## Retention policy

For a future persistent telemetry store, retain detailed events and traces for 30 days and aggregate metrics for 12 months. The initial phase uses local output. Keep architectural decisions and audit records in Git and approvals in GitHub, subject to applicable access and retention policies.

## Open experimental questions

- **Native emission and correlation.** Which metrics and safe attributes does each Codex surface and version actually emit? Can the source suppress excluded content and attach the approved correlation attributes without introducing high-cardinality metric dimensions? Evaluate native log and trace coverage only after separate review of those signals.
- **Skill lifecycle.** Can native signals distinguish a skill being available or read from its actual invocation, completion, failure, or cancellation? Can those observations be tied to the same run? Establish which lifecycle events are observable before relying on skill execution counts or deciding whether complementary instrumentation is justified.
- **Outage behavior and loss.** What queues, limits, retry behavior, and drop indicators are available at the source and Collector? Measure delivery loss and impact on agent execution during Collector unavailability, queue saturation, and process shutdown or restart, using controlled runs with synthetic data.
