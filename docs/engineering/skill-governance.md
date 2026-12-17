# Skill governance

Repository-local Codex skills are versioned review aids. GitHub’s mandatory CI gates remain authoritative for merge and deployment. Skill reports support human review, and integration still requires the approvals in [AGENTS.md](../../AGENTS.md).

## Backlog Refinement and Sprint Planning

During Backlog Refinement, identify the issue’s risks, acceptance criteria, and affected contracts. Record applicable approved skills and why they fit, along with the evidence each review should produce. Consider [data-protection-review](../../.agents/skills/data-protection-review/SKILL.md) for changes to tenant isolation, PostgreSQL roles or grants, or cross-tenant security coverage.

During Sprint Planning, the assigned developer confirms the selected skills and versions, when they will run, who will validate the findings, and where evidence will be linked. Developers may add an approved skill as new risks emerge. Record the skill, version, reason, and expected evidence on the issue or pull request. Changes to the skill itself follow human review.

## Approval, versions, and regression evaluation

Keep skill definitions in Git under `.agents/skills/`. Record the named version, approved scope, and immutable Git revision of each approved skill in the pull request or linked issue. Record a new version when instructions change review behavior, evidence requirements, or permissions. The PR should explain the change and link approval and validation evidence. The delivery owner reviews the diff, a second human reviews it before integration, and the Tech Lead explicitly approves security or other changes requiring Tech Lead approval under AGENTS.md.

Before approving a behavior change, compare the candidate and prior approved skill using previously reviewed Git revisions with human-adjudicated findings where available. Pin the target revision, skill versions, review prompt, model and settings, and available evidence. Use equivalent access to files and CI artifacts. Have a human compare control outcomes, findings, severity, citations, and verification gaps. Record regressions and unresolved disagreements in the PR before approval.

## Execution evidence and findings

Link the issue, review report, and available run evidence from the PR. Record the skill name and version, skill and target revisions, execution date, reviewer, scope, and constraints. Distinguish planned use, observed invocation and completion, and the evidence that supports each result. Separate test definitions from tests observed to run. Cite the run, revision, environment, effective role, and result when claiming PostgreSQL execution.

A human reviewer checks each finding against the cited artifact and requirement and records the disposition. Record false positives where a reported issue fails verification and false negatives where an independent review confirms an in-scope issue the skill missed. Keep unresolved findings open for adjudication. Record the impact and correction for confirmed findings, and exclude credentials and tenant data from review records.

## Initial baseline — December 17, 2026

The Tech Lead approved `data-protection-review` v1.0 for initial experimental use. The comparison used two read-only Codex reviews with the same reported model and reasoning setting. Neither review ran database tests. The skill-guided review inspected an existing CI job.

| Review | Revision and observed result |
| --- | --- |
| Without the skill | `c46410eec3ef9409aefd7db7f259d27f29428992`. The review reported the runtime context trust boundary, grants for planned features, deployment login risk, missing PostgreSQL HTTP coverage for committed permission changes, and limits of count-based CI assertions. It left test execution unverified. |
| With v1.0 | `23763a73cb939fe6598c951eac81761617eff5b4`, with the local skill explicitly requested. It reported DP-01, DP-03, and DP-05 as FAIL and DP-02, DP-04, and DP-06 as PASS within their stated scopes. It flagged dispatcher access to delivered outbox payloads, potential disclosure of outbox event existence, and gaps in idempotency and permission-change coverage. It cited [same-revision PostgreSQL CI evidence](https://github.com/chbarbosa/foodstock/actions/runs/48195891897/job/147935451695) for SQL checks and 19 passing PostgreSQL Jest cases. |

Both reviews flagged the lack of a real PostgreSQL HTTP case for committed permission changes with a still-valid JWT. The skill-guided report made control status and execution evidence explicit. The findings above reflect the two reports. Human adjudication of individual findings and error rates remains unrecorded.

This was one run per approach. The commits differed in `AGENTS.md` and ADR-010, and the unassisted worktree had a pre-existing ADR edit. The compared commits had identical application code, PostgreSQL migrations, and security tests. The prompts and use of CI artifacts differed, and deployed privileges and gate enforcement were outside the verified evidence. The comparison therefore establishes an initial record of report behavior. Skill effectiveness and false-positive and false-negative rates remain unmeasured.
