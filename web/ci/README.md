# React CI scenario inventory

The React quality gate runs on pull requests, merge groups and pushes to main.
It uses the existing Vitest and Playwright JSON reports and checks every
parameter-expanded mandatory test identity in `mandatory-tests.json`. The
inventory captures the existing #47 and #50 client-side suites; P12 is #61.
Each required identity must occur the recorded number of times and pass. All
other reported tests must also pass. The report check fails on missing, skipped,
pending, failed, or unexpectedly successful tests. A runner failure also fails
the job. Reports remain on the runner and are not uploaded.

Vitest generates identical names for some different parameter values. The
inventory preserves their multiplicity, but a same-named replacement can
obscure a removed parameter case. Review changes to test bodies and matrices;
the report cannot prove assertion semantics. Any removal or weakening of an
approved scenario requires the applicable human approval. Security-test
changes also require independent validation.

This check does not change required contexts: #49 owns R08 after separate
ruleset approval. The PostgreSQL security gate remains independently required;
#21's boundary lint continues within it. Existing Flutter validation remains
unchanged. #20 remains open with its final disposition and browser
sign-in/discovery criterion pending. Terraform and LocalStack runtime are #62
and #56 respectively.
