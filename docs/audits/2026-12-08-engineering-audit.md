# FoodStock — Engineering Audit, 2026-12-08

## 1. Executive summary

This is a sanitized, structured archival transcription of the consolidated evidence-based audit supplied by the project owner, not a new audit. Original classifications and severities are retained separately from the human-approved remediation priorities.

Three native Codex specialists independently reviewed the same revision concurrently: Architecture (14 criteria), Code Quality (14), and Security (17). The supplied report records all 45 criteria, 15 consolidated findings (3 Medium, 11 Low, 1 Informational), and no demonstrated High or Critical findings. It reports no demonstrated cross-tenant access failure. Dependency advisory coverage and historical agent isolation remain incomplete. The absence of High/Critical findings is not a security certification.

## 2. Baseline and methodology

- Audited branch: main, clean before and after the review, as reported.
- Revision: [5bc7f221815c229b469110928fdb66e73442a6ab](https://github.com/chbarbosa/foodstock/commit/5bc7f221815c229b469110928fdb66e73442a6ab). Local and remote main matched at the time.
- Existing CI: [run 47441406055](https://github.com/chbarbosa/foodstock/actions/runs/47441406055), successful PostgreSQL security gate on the audited revision.
- External verification date reported by auditors: December 8, 2026.
- Evidence-based static review of AGENTS.md, nine ADRs, README, OpenAPI and contracts, source/test assertions, Git history, Issues, PRs, ruleset, existing CI, and selected external sources.
- No tests, builds, dynamic scans, database operations or changes were performed. Private configuration and credential stores were excluded.
- Implemented scope: sign-in, membership discovery, restaurant read/rename, ingredient create/list/detail/rename and stock reads; Flutter sign-in and membership discovery; PostgreSQL roles, RLS, schema and CI foundation.
- Planned scope: receipts/withdrawals, movement history, minimum-stock updates, outbox dispatch and consumption, notification history, remaining Flutter workflows. Missing planned features are not defects merely because unfinished.

## 3. Findings summary (original)

| Primary domain | Critical | High | Medium | Low | Informational |
|---|---:|---:|---:|---:|---:|
| Architecture | 0 | 0 | 0 | 4 | 0 |
| Code quality | 0 | 0 | 1 | 4 | 1 |
| Security and governance | 0 | 0 | 2 | 3 | 0 |
| Total | 0 | 0 | 3 | 11 | 1 |

Criterion dispositions: 20 PASS, 23 FINDING, 0 NOT APPLICABLE, 2 NOT VERIFIED. Multiple criteria can relate to one finding.

## 4. Consolidated findings

All file/line evidence refers to the audited revision, not necessarily current main. Confidence is high for the source or visible configuration observations as reported; runtime behavior and coverage limitations are explicitly distinguished.

### Medium

**F01 — Zero required approving reviews. Confirmed defect (Q12, S13).** AGENTS.md:15–18,54–62 calls for a distinct second human; [ruleset 28783901](https://github.com/chbarbosa/foodstock/rules/28783901) requires PostgreSQL but zero reviews. Reviewed merged PRs #14, #15, #17 and #19 showed same-account authorship and review. This leaves distinct review to process. Recommend eligible separate reviewer or documented exception. Confirm aggregate settings and off-platform approvals with owner. Human disposition: intentional solo-project limitation; document temporary exception without treating an AI review as human review (#31).

**F02 — Flutter excluded from required CI. Technical debt (Q07, Q12, Q13, S13).** .github/workflows/postgres-security.yml:3–23 and infrastructure/postgres/ci.sh:55–62,102–115 cover backend/database; frontend/integration_test/app_test.dart:6–15 is startup-only smoke coverage. PR #19 reports manual Flutter validations, not required CI. Add required analysis, tests and web build, plus repeatable synthetic same-origin sign-in and membership discovery; verify enforcement (#20, High).

**F03 — Committed permission changes lack real PostgreSQL same-JWT HTTP coverage. Technical debt (A01, Q07, Q12, S02, S14).** ADR-005:24–26 requires verification. backend/test/identity/identity.spec.ts:125–160 covers mocked changes; backend/test/integration/day-5.postgres.ts:116–179 covers fixed grants. backend/src/identity/identity.service.ts:63–91 queries fresh membership. Test committed downgrade and revocation with the same valid JWT, denial and unchanged business data, with independent validation. This is a coverage gap, not a proven authorization failure (#4, High).

### Low

**F04 — Cloud Run ingress and shutdown. Planned functionality (A08, Q10).** backend/src/main.ts:4–9 honors PORT but binds loopback and omits Nest signal shutdown hooks. backend/src/identity/identity-database.ts:25–27 contains lifecycle cleanup. Validate 0.0.0.0, actual Linux container entry point and graceful termination. References: [Cloud Run contract](https://docs.cloud.google.com/run/docs/container-contract#port), [Nest lifecycle](https://docs.nestjs.com/fundamentals/lifecycle-events#application-shutdown). Existing #2 expanded; no public deployment authorized.

**F05 — Identity parser errors can become 500. Confirmed defect (A05, A09, Q02, Q04, Q08, Q14).** backend/src/identity/identity-http.filter.ts:11–27 maps parser errors such as 413/415 to generic 500; Restaurant and Inventory error policies differ (backend/src/restaurant/restaurant-error.filter.ts:5–27; backend/src/inventory/ingredients.controller.ts:24–60). Client input may look like a server incident; diagnosis suffers. Centralize safe policy, preserve Bearer challenges, test HTTP boundaries, clarify malformed transport precedence relative to docs/api/openapi.yaml:13–21. References: [Express parser errors](https://expressjs.com/en/resources/middleware/body-parser/#errors), [pinned Nest error handling](https://raw.githubusercontent.com/nestjs/nest/v11.2.12/packages/core/router/routes-resolver.ts). Source branches support the finding; runtime cases need testing (#23, High).

**F06 — Inconsistent Unicode name validation. Confirmed defect (A05, Q02, Q08, S05).** backend/src/inventory/ingredient-input.ts:17–49,69–73 permits unpaired UTF-16 surrogates; backend/src/restaurant/restaurant.service.ts:54–65 rejects them under common display-name schema docs/api/openapi.yaml:716–720. Persistence may substitute or reject invalid text at UTF-8 boundary. Align validators, preserve valid supplementary characters and verify round trips and filtering (#25, Normal).

**F07 — Missing automated module boundaries. Architecture violation (A01, A02).** docs/adr/001-architecture.md:29–32 requires checks; backend/eslint.config.mjs:5–11 and infrastructure/postgres/ci.sh:55–62 do not enforce dependency boundaries. Current imports use approved Identity interfaces. Approve public entry points and test permitted/prohibited dependencies in CI (#21, High).

**F08 — Authorization telemetry gap. Technical debt (A09).** ADR-005:20–22 requires authorization latency and pool monitoring; backend/src/identity/identity.service.ts:63–91 is not instrumented; backend/src/inventory/ingredients.controller.ts:37–60 logs sanitized codes without request correlation. Define bounded metrics, correlated structured logs and traces without sensitive fields; verify platform collection/redaction separately (#27, Normal, Week 2).

**F09 — Duplicate ingredient DTO mapping. Technical debt (A04, A14).** backend/src/inventory/ingredients.service.ts:12–24,32–54,76–106 duplicates response shape and decimal serialization in SQL and TypeScript. Query type cannot guarantee SQL projection conforms. Evaluate shared mapper/typed projection or explicit conformance tests across list/detail/create/rename; retain exact decimals and single-statement count/page snapshot (#26, Normal).

**F10 — Gate checks minimum counts but not mandatory case identity. Technical debt (Q07, Q13, S13, S14).** infrastructure/postgres/check-jest-results.cjs:5–16 and infrastructure/postgres/ci.sh:102–115 reject failed/pending/todo/undersized suites, not omission of a specific mandatory scenario if the count stays sufficient. Approve stable scenario identities and expected outcomes, retain review of assertions and gate changes. No actual bypass established (#22, High).

**F11 — Sequential PostgreSQL fixture renames. Technical debt (Q09, Q13).** infrastructure/postgres/ci.sh:88–115 renames shared database/runtime login to satisfy suite-specific names (backend/test/inventory/ingredients.postgres.ts:18–27; backend/test/identity/identity.postgres.ts:68–75). Centralize connection safety and make fixtures independently repeatable without weakening grants or mandatory assertions (#28, Low).

**F12 — No repository-defined sign-in abuse limit. Improvement opportunity (S01).** backend/src/main.ts:4–6; backend/src/identity/identity.controller.ts:12–24; backend/src/identity/identity.service.ts:32–38; backend/src/identity/identity-passwords.ts:7–17. Database lookup and scrypt are used for well-formed requests; local-only listener limits current exposure. Approve rate/concurrency controls with consistent unknown-account/wrong-password behavior before external ingress; validate perimeter configuration separately (#24, High per human decision).

**F13 — Historical contact metadata. Confirmed defect in original audit (S09).** The supplied report records historical contact metadata in public Git history and PR #17's publication-risk disclosure. No personal values are reproduced. Human disposition: preserve current repository/history, document known risk and retain privacy-preserving future commit identity. No history rewrite or visibility change authorized. See #16 and #17. Final publication acceptance was unverified in original audit; this archive records the subsequent decision to preserve history, not consent to republish individual values.

**F14 — Deprecated Jest development dependencies. Technical debt (S17).** backend/package.json:33–37 pins Jest 29.7.0; backend/package-lock.json:4972–4985,5276–5286 includes glob 7.2.3 and inflight 1.0.6. CI shows deprecation warnings. The audit cited Jest 30.5.2 and glob 15.0.3 as available at its verification date. Review compatible parent upgrades; verify test toolchain. Selected advisories did not establish a vulnerability in these versions (#29, Low).

### Informational

**F15 — Optional database diagnostic has no assertion. Improvement opportunity (Q11).** backend/test/inventory/database-url.diagnostic.cjs:4–6,20–50 prints failures, duplicates URL checks, is outside backend/jest.config.cjs:1–5 and backend/test/inventory/jest.postgres.config.cjs:1–8. Determine whether used; document meaningful exit status or retire safely. Operator usage unverified (#30, Low).

## 5. Traceability matrix (original dispositions)

PASS refers to audited implemented scope and available evidence, not unfinished requirements.

| Criterion | Status | Evidence summary | Findings |
|---|---|---|---|
| A01 ADR compliance | FINDING | ADR-001 boundary and ADR-005 revocation gaps; ADR-002/003/006 reflected in interfaces/context/roles; ADR-009 decimal behavior; ADR-004/007/008 planned | F03, F07 |
| A02 Module boundaries | FINDING | Current public Identity interface; no lint/CI boundary enforcement | F07 |
| A03 Coupling/cycles | PASS | backend/src/app.module.ts:3–10; no reverse Identity dependency observed | — |
| A04 SOLID/separation | FINDING | ingredients.service.ts:12–57 splits wire serialization across SQL/app | F09 |
| A05 REST/OpenAPI | FINDING | Identity/Restaurant/Inventory HTTP error and display-name behavior | F05, F06 |
| A06 Transactions/concurrency | PASS | identity.service.ts:63–91 authorized transaction; ingredients.service.ts:26–56 count/page snapshot; withdrawals planned | — |
| A07 Flutter state architecture | PASS | frontend/lib/main.dart:22–47 owns controller lifecycle; separate screens/API | — |
| A08 Cloud Run/scaling | FINDING | backend/src/main.ts:4–9 loopback, shutdown hooks absent | F04 |
| A09 Observability | FINDING | ADR-005 monitoring expectation; limited logs and correlation | F05, F08 |
| A10 Complexity | PASS | List query consistency, narrow insert grants, session identity guards | — |
| A11 Data model/migrations | PASS | Prisma mappings, keys, indexes; both migrations applied in existing CI | — |
| A12 External calls in transactions | PASS | Authorized callbacks await SQL/local mapping; password verification outside interactive transaction | — |
| A13 Request/response DTOs | PASS | Input parsing and validation; response projections exclude persistence-only data and hashes | — |
| A14 DTO mapping | FINDING | SQL JSON and app mapper duplicate wire shape | F09 |
| Q01 Readability/naming | PASS | shared/authorization.ts:1–33; session_controller.dart:7–24 | — |
| Q02 Duplication | FINDING | Error mapping and core name validation duplicated | F05, F06 |
| Q03 Complexity | PASS | Bounded service methods; CTE maintains count/page consistency | — |
| Q04 Exception/HTTP consistency | FINDING | Global parser handling on Identity; other mappings vary | F05 |
| Q05 Type safety | PASS | backend/tsconfig.json:3–12 strict; boundary narrowing and Dart response checks | — |
| Q06 Abstraction/DI | PASS | Nest authorization injection token, typed Flutter transport | — |
| Q07 Test quality | FINDING | Substantive existing assertions; browser, revocation, scenario identity gaps | F02, F03, F10 |
| Q08 Negative/boundary tests | FINDING | Parser and Unicode regression cases inconsistent | F05, F06 |
| Q09 Fragility/mocks | FINDING | Suite-specific DB/role names coordinated by CI | F11 |
| Q10 Resources/async | FINDING | Nest signal hooks absent for Prisma cleanup | F04 |
| Q11 Dead code/dependencies | FINDING | Optional assertion-free diagnostic unconfigured | F15 |
| Q12 AGENTS/DoD | FINDING | Approval, Flutter CI and revocation gaps | F01, F02, F03 |
| Q13 CI maintainability | FINDING | Backend-only checks, fixture renames, minimum test counts | F02, F10, F11 |
| Q14 Centralized exceptions | FINDING | Global/local filters and guard share policy | F05 |
| S01 Authentication/JWT | FINDING | HS256/signature/expiry/subject/optional nbf checks present; no sign-in throttling | F12 |
| S02 Authorization/RBAC | PASS | identity.service.ts:63–91 fresh membership and role; separate same-JWT coverage gap | F03 |
| S03 Tenant isolation/RLS | PASS | Transaction-local context, forced RLS, tenant FKs and connection-reuse assertions | — |
| S04 Least privilege | PASS | infrastructure/postgres/10-roles.sql:7–19 and migrations separate roles and constrain grants/lookup | — |
| S05 Injection/input | FINDING | Bound parameters and input validation; Unicode divergence | F06 |
| S06 XSS/CORS/CSRF | PASS | Same-origin explicit bearer/no ambient credentials/text rendering; hosting headers unverified | — |
| S07 Token storage | PASS | identity_api.dart:17–21,65–70; session_controller.dart:108–122; memory-only | — |
| S08 Session isolation | PASS | Session identity guards and stale-response tests | — |
| S09 Sensitive information | FINDING | Historical metadata risk documented; full secret detection not verified | F13 |
| S10 Known vulnerabilities | NOT VERIFIED | Selected advisory ranges checked, full transitive/SDK/image inventory incomplete | — |
| S11 Logging secrets | PASS | Fixed public responses, sanitized codes, generated credentials masked | — |
| S12 GitHub Actions | PASS | PR events, read-only contents access, pinned checkout, no persisted checkout credential; no DB published port | — |
| S13 Gate bypass risks | FINDING | Zero required reviews, Flutter absent, count-only checks | F01, F02, F10 |
| S14 Security test coverage | FINDING | Existing substantive isolation assertions; same-JWT and scenario identity gaps | F03, F10 |
| S15 Agent isolation | NOT VERIFIED | Documented constraints and restricted audit; historical enforcement/provenance unverified | — |
| S16 IDOR/BOLA | PASS | Tenant-scoped queries and real-PG equivalent 404/unchanged-resource assertions | — |
| S17 Dependency maintenance | FINDING | Deprecated dev dependencies in lockfile and CI | F14 |

## 6. Historical comparison

The original audit could not locate previous specialist reports; previous dispositions were NOT VERIFIED. It did independently confirm the documented historical correction: invalid credentials use HTTP 400, failed protected bearer authentication uses HTTP 401 with Bearer challenge.

Subsequent human review used the earlier coaching audit summary (not an independently recovered original report):
- Missing mandatory PostgreSQL CI: resolved by #1/PR #15 and Protect main required check, according to earlier configuration verification.
- Loopback listener: open, F04/#2.
- Movement processing and outbox/notification features: planned backlog, not defects.
- Static Flutter scaffold: partially resolved, authentication and session refactoring delivered (#3/#18).
- Earlier dispatcher cross-tenant read scope concern: not specifically revalidated; related to #12.
- Same-JWT revocation testing: open, F03/#4.

## 7. Approved remediation backlog

Original finding severity is unchanged. Priority below is the human-approved delivery priority, not a reclassification. Supporting investigations have separately proposed scheduling.

| Wave | Finding | Priority | Issue |
|---|---|---|---|
| 1 | F02 Flutter CI | High | [#20](https://github.com/chbarbosa/foodstock/issues/20) |
| 1 | F07 Module boundaries | High | [#21](https://github.com/chbarbosa/foodstock/issues/21) |
| 1 | F10 Mandatory scenario IDs | High | [#22](https://github.com/chbarbosa/foodstock/issues/22) |
| 2 | F03 Revocation | High | [#4](https://github.com/chbarbosa/foodstock/issues/4) |
| 2 | F05 Exception handling | High | [#23](https://github.com/chbarbosa/foodstock/issues/23) |
| 2 | F12 Rate limiting | High | [#24](https://github.com/chbarbosa/foodstock/issues/24) |
| 2 | F06 Unicode validation | Normal | [#25](https://github.com/chbarbosa/foodstock/issues/25) |
| 2 | F09 DTO mapping | Normal | [#26](https://github.com/chbarbosa/foodstock/issues/26) |
| 3 | F08 Observability | Normal | [#27](https://github.com/chbarbosa/foodstock/issues/27) |
| 4 | F11 Provisioning | Low | [#28](https://github.com/chbarbosa/foodstock/issues/28) |
| 4 | F14 Development dependencies | Low | [#29](https://github.com/chbarbosa/foodstock/issues/29) |
| 4 | F15 Diagnostic | Low | [#30](https://github.com/chbarbosa/foodstock/issues/30) |
| Special | F01 Solo review exception | Governance | [#31](https://github.com/chbarbosa/foodstock/issues/31) |
| Special | F04 Ingress/shutdown | Existing High | [#2](https://github.com/chbarbosa/foodstock/issues/2) |
| Special | F13 Historical metadata | Document decision | [#16](https://github.com/chbarbosa/foodstock/issues/16) |
| Special | S10 Complete advisory inventory | Normal proposed | [#32](https://github.com/chbarbosa/foodstock/issues/32) |
| Special | S15 Isolation evidence | Deferred | [#33](https://github.com/chbarbosa/foodstock/issues/33) |
| Documentation | Archive audit | Normal proposed | [#34](https://github.com/chbarbosa/foodstock/issues/34) |

Recommended sequencing: F10 before or coordinated with F03; F05 before F12 where practical; F12 before external API exposure; avoid overlapping writes for F05/F06. Existing #1 is closed; residual gate improvements receive separate issues. Existing #3/#18 record shipped Flutter functionality and manual validation; #5–13 retain planned feature work. No remediation was performed as part of this audit.

## 8. Original recommendations

Strengthen approval and Flutter checks and verify mandatory test identities; prove revocation with real PostgreSQL; close ingress, termination and authentication-abuse gaps before external deployment; standardize error/name handling and DTO mapping; enforce module boundaries and improve CI fixture independence. The subsequent human prioritization above adapts these recommendations to the solo experiment.

## 9. Limitations and external dependency evidence

The original audit reported active ruleset and branch summary access; classic protection detail returned 403 and aggregate effective rules were unavailable through its connector. Off-platform approvals, actual deployment configuration, production grants, hosting headers, alerting and historical agent isolation were not verified. No builds/tests were rerun. The audit does not establish complete security, operational readiness, or productivity gains.

Selected advisory checks reported on December 8, 2026 (not independently rechecked for this archive):

| Dependency | Audited version | Affected range / fixed version as reported | Advisory |
|---|---|---|---|
| @nestjs/platform-express | 11.2.12 | <11.2.10 or >=12.0.0 <12.5.0; fixed 11.2.10/12.5.0 | [GHSA-c8fr-c7pf-58pf](https://github.com/nestjs/nest/security/advisories/GHSA-c8fr-c7pf-58pf) |
| body-parser | 2.4.0 | <1.20.9 or >=2.0.0 <2.4.0; fixed 1.20.9/2.4.0 | [GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828) |
| multer | 2.5.0 | >=2.0.0 <2.5.0; fixed 2.5.0 | [GHSA-q7qp-rjg7-q26m](https://github.com/advisories/GHSA-q7qp-rjg7-q26m) |
| effect | 3.22.5 | <=3.22.0; fixed 3.22.1 | [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) |
| qs | 6.17.1 | >=6.7.0 <=6.16.0; fixed 6.16.1 | [GHSA-6pq8-jhm2-2vcw](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw) |
| glob | 7.2.3 | >=10.2.0 <10.5.0 or >=11.0.0 <11.1.0; fixed 10.5.0/11.1.0; separate >=13.0.5 <=14.0.5 fixed 14.0.6 | [GHSA-5j98-mcp5-4vw2](https://github.com/advisories/GHSA-5j98-mcp5-4vw2), [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) |

Auditors reported these locked versions outside the selected affected ranges. S10 remains NOT VERIFIED. Version comparisons alone do not establish vulnerabilities: the report cited PostgreSQL 17.12 as current 17 minor, Express 5.2.1 vs 5.3.0, Flutter 3.50.1 vs 3.50.2, material_ui 1.11.1 vs 1.13.0. Verify current registry data and the complete dependency inventory separately (#32). Sources: [PostgreSQL support](https://www.postgresql.org/support/versioning/), [Express release](https://github.com/expressjs/express/releases/tag/v5.3.0), [Flutter release](https://github.com/flutter/flutter/releases/tag/3.50.2), [material_ui registry](https://pub.dev/packages/material_ui).

## 10. Subagent execution and follow-up

The supplied report confirms exactly three concurrent native subagents completed independent reviews: Architecture A01–A14 (14), Code Quality Q01–Q14 (14), Security S01–S17 (17). The orchestrator consolidated findings and reconciled differences: Architecture rated F03 Low, the other specialists Medium (final Medium); Security rated F13 Informational (final Low). F05 transport-parser behavior was established from source, with contract precedence left to Tech Lead interpretation.

Timing, cost/token usage, human review effort and false-positive rate were not reported or measured. Preserve these metrics in future audits where available. Future audits should compare findings against this pinned baseline and validate actual remediation evidence, rather than assume a closed issue proves resolution.

Human approval remains required for remediation proposals, test scenarios and integration in accordance with AGENTS.md. No personal address values or credentials are included in this archival transcription.
