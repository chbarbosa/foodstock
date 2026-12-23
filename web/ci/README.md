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

## Required checks on main

[Protect main](https://github.com/chbarbosa/foodstock/rules/28783901) requires four independent GitHub Actions checks on up-to-date branches.

- `PostgreSQL security gate` includes backend boundary lint and real database checks.
- `React quality gate` covers lint, types, unit and component tests, the build and browser tests.
- `React integration gate` runs P12 with NestJS and disposable PostgreSQL.
- `Terraform quality gate` covers offline validation, mocks, SPA rewrites and guards. LocalStack runtime remains with #56.

[#49 enforcement evidence](https://github.com/chbarbosa/foodstock/issues/49#issuecomment-8001227654) covers ordinary pull requests. Merge-group execution remains unverified. Preserve the [historical baseline and parity mapping](../README.md#flutter-retirement-evidence).
