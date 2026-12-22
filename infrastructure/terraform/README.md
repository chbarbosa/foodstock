# Terraform and LocalStack foundation

Issue #51 follows ADR-011 and ADR-012. The AWS root describes the approved topology for review. All real AWS lifecycle operations, account access, backend bootstrap, provisioning and deployment require separate approval.

## Version inputs and offline validation

The approved candidates are Terraform 1.16.2, hashicorp/aws 6.70.0 and LocalStack for AWS 2026.12.0. Both Terraform roots use exact constraints. Verify vendor release checksums and the image manifest/digest for the intended platform before use. Record the reviewed digest by supplying the complete tag and digest in `FOODSTOCK_TERRAFORM_IMAGE` and `FOODSTOCK_LOCALSTACK_IMAGE`. Floating tags are rejected.

Dependency setup requires authorization. Both roots now have separate `.terraform.lock.hcl` files generated from the filesystem mirror for linux_amd64 and windows_amd64. The mirror and portable Windows CLI are ignored under `.tooling/`. Obtain the exact ZIP archives from the official [Terraform distribution](https://releases.hashicorp.com/terraform/1.16.2/) and [AWS provider distribution](https://releases.hashicorp.com/terraform-provider-aws/6.70.0/), compare each SHA-256 with the vendor manifest, and place the provider ZIP archives under `.tooling/provider-mirror/registry.terraform.io/hashicorp/aws/`. Terraform's offline lock command does not authenticate packages against the registry; verification against the published vendor checksums is required before constructing the mirror. Commit the reviewed locks when authorized. This setup only downloads vendor/provider artifacts; it must never activate an AWS backend.

The Windows Terraform CLI and both platform provider ZIPs were verified against the official SHA-256 manifests during the Issue #51 validation run. The Terraform quality gate uses Linux amd64 only. Its separate `ci-prepare.sh` downloads the official archives and signed SHA-256 manifests, checks the HashiCorp release-key fingerprint against its [published security page](https://www.hashicorp.com/en/trust/security), verifies the signatures, and checks the archive hashes against both those manifests and reviewed constants. It pulls `hashicorp/terraform:1.16.2@sha256:199904af90964ff5e06fb11ac391173211e53144f6da574afb8d4e255c5fd78a` and compares its Terraform binary byte-for-byte with the verified official Linux archive. Docker verifies the pulled image digest; this binary comparison does not authenticate every image layer independently. The AWS ZIP is copied into the offline mirror, where both committed locks are enforced by readonly initialization. Acquisition needs network access; validation containers do not. Missing or mismatched inputs fail the job.

On an isolated Linux amd64 runner with Bash, curl, GPG, unzip, Docker, PowerShell and Node already available, run `bash infrastructure/terraform/ci-prepare.sh`, set `FOODSTOCK_TERRAFORM_IMAGE` to the exact image reference above, and run the validation command below from this directory. The workflow additionally checks the mandatory mock, SPA and guard test results. It runs on pull requests to `main`, merge groups and pushes to `main`; it does not itself make a status required. HashiCorp's [HCSEC-2026-64 bulletin](https://discuss.hashicorp.com/t/hcsec-2026-64-security-update-regarding-hashicorp-ci-systems-updated-december-17-2026/78844) reports a CI security incident and vendor release-integrity review; keep versions pinned and reassess upstream guidance when updating artifacts.

Once verified artifacts exist, from this directory:

```powershell
pwsh -NoProfile -File ./Validate-Terraform.ps1
```

The command mounts each root read-only in an isolated Docker container with no network, runs `fmt -check -recursive`, `init -backend=false -lockfile=readonly`, `validate`, and runs the AWS mock-provider architecture test. It has no real credentials. Do not run `plan` against the AWS root or initialize its S3 backend during local development.

With the repository's existing Node runtime, `node --test aws/tests/spa-rewrite.test.js` verifies the frontend-only rewrite function without installing dependencies. The Terraform mock test separately verifies that API behaviors do not associate this function.

## Local emulator

Hobby eligibility is conditional on noncommercial use. An eligible open source project can apply for sponsorship. The vendor requires an auth token and may need external licence-validation connectivity. No subscription, signup or credential issuance is part of this implementation.

Current free Hobby entitlement includes S3, EC2/VPC, IAM, STS, Secrets Manager, ACM and CloudWatch Logs/Metrics. ECS/Fargate, ECR, RDS, ALB and CloudFront require Base; IAM policy enforcement and emulator persistence require Base; X-Ray requires Ultimate. ACM is optional and intentionally omitted from the minimal smoke resources. API support, policy enforcement, and actual AWS behavior must be assessed separately. See [LocalStack plans](https://docs.localstack.cloud/aws/licensing/) and [auth tokens](https://docs.localstack.cloud/aws/getting-started/auth-token/).

The independent Compose project uses an isolated internal IPv4 network, ephemeral emulator storage and a unique project-local state volume. There are no exposed ports, public network, host cloud credentials, or Docker socket mounts. Terraform and AWS CLI operations use dummy credentials and explicit emulator endpoints only. The image and provider mirror are prepared separately. If licensing cannot activate with the restricted network, stop and seek review of a narrowly constrained licence-only egress design before running Terraform. Do not attach an ordinary internet-connected network as a workaround.

Only after eligibility, token, digest, provider mirror and lock files are verified, set the token in the process securely without echoing it, then run:

```powershell
pwsh -NoProfile -File ../localstack/Run-LocalAws.ps1 -LicenseConfirmed
```

The script selects a random project, checks isolation and synthetic caller identity, initializes the local backend, checks formatting/validation, plans, applies its saved local plan, checks metadata/roundtrips, verifies no drift, destroys and cleans only that project and its temporary volumes. On failure it stops and attempts project cleanup. Inspect the result; a failed or interrupted run never counts as acceptance. To repeat, run the same command with fresh project state. No token is passed to the Terraform container. The local runner refuses AWS, Terraform, Docker, Compose and proxy environment overrides; use a dedicated clean process. Never inspect or publish raw token, raw plan, state or container configuration with secrets.

```powershell
pwsh -NoProfile -File ../localstack/Test-LocalAwsGuards.ps1
```

These guard tests use synthetic inputs and stop before Docker. Full T03/T04 negative endpoint and network tests still require the approved environment, including controlled denied-egress checks and verification of absence of AWS packets.

## Real AWS root

Real infrastructure uses separate AWS credentials and state. The template `aws/backend.hcl.example` is deliberately nonoperational. Before any future approved action, establish an encrypted, private, versioned and access-restricted S3 backend per environment with lockfile locking, and validate the account/region and OIDC privilege boundaries. Real secret values are populated outside Terraform; RDS uses an AWS-managed master secret. Task secrets contain references only. PostgreSQL roles, TLS connection strings and JWT rotation procedures are future approved operational prerequisites.

The root models the interface-endpoint egress option (ECR, Secrets Manager, logs, S3 gateway), subject to cost and region approval. NAT and sizing remain separate architecture decisions. CloudFront's service-managed security group must be available in the VPC before the final ALB rule can be supplied; the reviewed AWS bootstrap must explicitly use the AWS origin-facing prefix-list stage, then restrict to the service-managed SG. Establish DNS/certificates with correct region and origin hostname, confirm CloudFront forwarded Host compatibility, verify readiness/shutdown/migration and application secret consumption, and review the release task networking and least-privilege policies before provisioning. The current NestJS listener and readiness constraints are owned by #2. #12, #24, #27 and #49 remain dependencies for their respective implementation/exposure/release scopes.

The mock test checks private network topology, role and secret separation, immutable ECS/ECR intent, RDS and S3 protection, and API edge routing/caching. CloudFront caching, effective IAM/OAC/SG enforcement, production TLS, RDS backup/restore, managed failover, actual Fargate lifecycle, and approved observability export must be validated later in authorized AWS. The local alternative for each unavailable service remains real PostgreSQL, local Linux containers, local frontend/API routing and the existing local OTel collector respectively. See ADR-012 for production verification.

## PostgreSQL preservation

Keep using the existing `infrastructure/compose.yaml`, `compose.ci.yaml` and mandatory PostgreSQL security gate. This project does not mount, start, stop or delete their resources. Run the existing `bash infrastructure/postgres/ci.sh` unchanged in its intended disposable CI environment when Docker and its prerequisites are available.
