# ADR-012 — AWS Deployment Architecture

Status: Accepted architecture direction; document pending human review and publication.

The Tech Lead approved the AWS target architecture on 2026-12-19 in [Issue #48](https://github.com/chbarbosa/foodstock/issues/48#issuecomment-7870396225). This ADR records that decision. Implementation, detailed test scenarios, provisioning and publication require their applicable approvals.

## Context

[ADR-011 — Frontend and Cloud Technology Baseline](011-frontend-cloud-baseline.md), prepared under [Issue #46](https://github.com/chbarbosa/foodstock/issues/46), establishes React, TypeScript, Vite, AWS, Terraform and Docker Compose. It delegates AWS deployment choices to Issue #48. FoodStock retains its NestJS modular monolith, PostgreSQL/Prisma, OpenAPI, module ownership, supported business workflows and security guarantees.

The target must support a small, cost-conscious engineering lab and eventual production validation. The initial phase uses synthetic data, real local PostgreSQL and selective cloud emulation. Region, traffic estimates, budget, availability objectives and recovery objectives require separate decisions.

## Decision

Deploy the four NestJS modules as one horizontally scalable Amazon ECS service on AWS Fargate. Use Amazon RDS for PostgreSQL with the existing shared database and shared schema. Serve the React SPA from a private Amazon S3 bucket through Amazon CloudFront. Use a CloudFront VPC origin targeting an internal Application Load Balancer (ALB) for the same-origin REST API. Use Amazon ECR for backend images, AWS Secrets Manager for secrets, IAM for workload and deployment permissions, and OpenTelemetry with Amazon CloudWatch for approved application observability.

Declare infrastructure in Terraform and orchestrate delivery with GitHub Actions. Maintain local Docker Compose and real PostgreSQL validation. LocalStack is optional and limited to supported services under an eligible license.

### Deployment topology

~~~mermaid
flowchart TB
    Browser["Browser — React SPA and REST API"] -->|"HTTPS"| CF["CloudFront"]
    CF -->|"OAC-signed static requests"| S3["Private S3 — SPA assets"]
    CF -->|"HTTPS via VPC origin; API cache disabled"| ALB

    subgraph Region["AWS Region"]
        ECR["ECR — immutable backend image"]
        Secrets["Secrets Manager — distinct secrets"]
        Logs["CloudWatch — approved logs and metrics"]
        subgraph VPC["VPC — two Availability Zones"]
            subgraph Ingress["Private ingress subnets"]
                ALB["Internal ALB — HTTPS"]
            end
            subgraph App["Private application subnets"]
                ECS["ECS Fargate — NestJS modular monolith<br/>Identity · Restaurant · Inventory · Notification<br/>Outbox polling and OTLP collection"]
                Mig["One-off migration task"]
            end
            subgraph Data["Private database subnets"]
                DB["RDS PostgreSQL — shared schema and RLS<br/>Runtime / dispatcher / migration DB roles"]
            end
            ALB -->|"Configured app port; ALB SG"| ECS
            ECS -->|"Verified TLS; restricted runtime/dispatcher roles"| DB
            Mig -->|"Verified TLS; migration role"| DB
        end
        ECR --> ECS
        ECR --> Mig
        Secrets -->|"Runtime / dispatcher / JWT"| ECS
        Secrets -->|"Migration secret"| Mig
        ECS -->|"Approved app telemetry"| Logs
    end

    CI["GitHub Actions — approved OIDC roles"] -->|"Publish digest"| ECR
    CI -->|"Publish SPA"| S3
    CI -->|"Run migration"| Mig
    CI -->|"Roll ECS revision"| ECS
~~~

### Service responsibilities

| Service | Responsibility |
| --- | --- |
| ECS and Fargate | Run the whole modular monolith in one service. Replace unhealthy tasks, roll task revisions and scale as a unit. Application state and durable work reside in PostgreSQL. |
| ALB | Route HTTPS API traffic from CloudFront to healthy task IP targets. Handle target registration, readiness and connection draining. |
| RDS PostgreSQL | Persist FoodStock data, tenant isolation controls and transactional outbox. Provide managed backup and recovery. Align local/managed major versions and validate compatible minor versions, parameters and migrations. |
| S3 | Store compiled static SPA assets in a nonpublic bucket; no tenant data or secrets in frontend bundles. |
| CloudFront | Public HTTPS entry point for the SPA and uncached API, with separate origin behaviors. |
| ECR | Store immutable image digests, scan images and apply lifecycle retention that preserves rollback artifacts. |
| VPC and security groups | Isolate ingress, application and data network paths. Control traffic to AWS dependencies and restrict direct access to origins. |
| IAM and Secrets Manager | Separate execution, application, migration and delivery privileges. Restrict secret access by purpose and environment. |
| OpenTelemetry and CloudWatch | Collect approved application operational signals, subject to application observability review. |

## Private networking and ingress

- Use private ingress and application subnets across two Availability Zones. Place RDS in a private database subnet group spanning two Availability Zones; disable public database accessibility and public IPs on tasks. Do not expose SSH or direct administrative ingress.
- Configure the internal ALB as an Amazon CloudFront VPC origin. Verify availability in the deployment region, attach the required internet gateway to the VPC and reserve suitable private subnet IPv4 capacity for CloudFront's service-managed network interfaces. The internet gateway requirement does not grant a public route to the private origins.
- During VPC-origin creation, use the AWS-supported origin-facing prefix list if necessary. After the CloudFront service-managed security group exists, restrict ALB ingress on HTTPS to that security group. Restrict application ingress to the ALB security group on the configured backend port. Restrict PostgreSQL ingress on TCP 5432 to the designated application and migration task security groups. Apply least privilege to egress.
- Require HTTPS for browser and CloudFront-to-ALB traffic with trusted certificates and matching hostnames. Use ACM in us-east-1 for the CloudFront viewer certificate and the selected region for the ALB certificate. Use HTTPS from ALB to tasks if required by the approved internal transport threat model; the task network path is already restricted by security groups. Require TLS with trusted RDS CA and hostname verification for PostgreSQL connections.
- Private Fargate tasks require connectivity for ECR image pulls, S3 image layers, secrets, logs and approved telemetry. Compare interface endpoints plus an S3 gateway endpoint with NAT connectivity, including fixed hourly and traffic charges, availability and operational complexity. A single NAT gateway is acceptable only if explicitly approved for a noncritical lab. Production egress must meet availability requirements. Database subnets require no internet route.

[AWS CloudFront VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) · [Fargate networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html) · [CloudFront and ALB](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/restrict-access-to-load-balancer.html)

### Static content and API cache behavior

- Use the S3 REST endpoint as the static origin. Enable S3 Block Public Access and bucket-owner-enforced ownership. Use Origin Access Control (OAC) with SigV4 signing enabled for every request, permitting read access to the CloudFront service principal only when the distribution ARN matches the intended distribution. Separate the deployment identity's write permissions.
- Static hashed assets may use long cache lifetimes; the SPA entry document must have a short lifetime or revalidation policy. Publish assets before the entry document, retaining the prior build for rollback.
- Select API paths explicitly using the existing OpenAPI contract. A routing map or approved path-prefix mapping must preserve the public API contract. The more specific API behaviors take precedence over SPA fallback. SPA deep-link rewrites apply only to frontend navigation. Do not use a distribution-wide error mapping to return the SPA for API errors.
- Disable API caching, including authenticated responses, redirects, and error responses. Configure zero minimum, default and maximum TTL for the API and zero applicable CloudFront error-cache TTLs. Require no-store for sensitive API responses. Reject configurations that could cache sign-in, authorization failures, or tenant-specific results, including browser/service-worker caches.
- Forward Authorization to the API origin explicitly, using a compatible origin-request policy such as Managed-AllViewer, with all required HTTP methods, query strings, body and contract headers (including Idempotency-Key). Verify Host/origin TLS compatibility and forward only necessary application inputs where feasible. Keep bearer tokens in memory as specified in ADR-011. Prevent request headers, cookies and secrets from entering logs.
- Every API request, including replays and repeated GETs with the same URL, reaches NestJS and performs the current authorization checks. Test requests from distinct authenticated users, a revoked membership and an unauthorized user at the same URL, and verify errors are neither cached nor rewritten.

[AWS S3 OAC](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html) · [Forwarding Authorization](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/add-origin-custom-headers.html) · [Origin request policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/origin-request-understand-origin-request-policy.html)

## Security and identity

### IAM and database roles

- Use separate ECS task execution and task application roles. The execution role can pull the designated ECR image, emit logs and retrieve only that task's designated secrets. The application task role may call only approved AWS APIs for its work, including approved telemetry exports. Migration tasks use separate execution and application roles and only the migration secret. No task role grants general infrastructure administration.
- Use GitHub Actions OIDC to assume short-lived, environment-specific delivery roles. Restrict trust to the intended repository and protected deployment environment, and constrain iam:PassRole to the specific task roles. Separate build/publish, release and infrastructure administration permissions as appropriate. Production credentials and administrative cloud access are never available to agents.
- Bootstrap database roles under a restricted administrative workflow. RDS master privileges differ from local PostgreSQL; validate RDS-compatible bootstrap, ownership and grants. Maintain foodstock_migration, foodstock_runtime, foodstock_dispatcher and the dedicated non-login foodstock_auth_owner as distinct PostgreSQL roles.
- Migration owns the schema and runs independently of the API and dispatch workload. Runtime and dispatcher never own tenant tables, bypass RLS, assume privileged roles or use unauthorized privileged functions. Dispatcher grants are limited to approved outbox reads and delivery metadata updates. Notification processing uses separate tenant-scoped access. Preserve role and function ownership constraints in [ADR-006](006-database-security-and-agent-isolation.md).
- Store distinct runtime, dispatcher, migration and JWT signing secrets in Secrets Manager, with separately restricted administrative credentials. Use IAM-scoped secret references in task definitions. Values must never be placed in Git, images, frontend bundles, Terraform state or CI/telemetry output. ECS startup injection requires a coordinated task replacement after secret changes. Review rotation, JWT continuity, DB credentials and failure recovery before activation.

[AWS RDS master privileges](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.MasterAccounts.html) · [ECS secret handling](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/specifying-sensitive-data.html) · [GitHub OIDC trust](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-idp_oidc.html)

### Tenant isolation and transactional outbox

The AWS deployment preserves [ADR-002](002-inter-module-communication.md), [ADR-003](003-multi-tenancy.md), [ADR-004](004-inventory-consistency.md), [ADR-005](005-module-ownership-and-authorization.md), [ADR-006](006-database-security-and-agent-isolation.md), [ADR-007](007-request-idempotency.md), [ADR-008](008-transactional-outbox.md) and [ADR-009](009-inventory-business-rules.md).

- Verify JWT and current database membership and permissions on every protected request, including replays. Use transaction-local app.user_id and app.restaurant_id only at the approved boundaries and deny missing/invalid context. Preserve RLS, tenant-aware foreign keys, safe errors and isolation after commit or rollback on reused connections.
- Inventory transaction claims the scoped idempotency key, atomically updates stock, records movement, writes the applicable outbox event and stores the success result. Preserve exact decimal quantities, nonnegative stock and normal-to-low transition guarantees.
- Initially run the PostgreSQL outbox dispatcher in the always-on NestJS deployment, using separate restricted dispatcher credentials. Maintain at least one healthy task during normal operation. Claiming across instances must be concurrency-safe and retryable; committed events remain recoverable when all tasks are unavailable. Notification records the business effect and processed event ID in one tenant-scoped transaction. The MVP uses no message broker.
- Review bounded polling, claims/lease recovery, backoff and permanent-failure handling under [Issue #12](https://github.com/chbarbosa/foodstock/issues/12). Stop claiming work during shutdown and recover interrupted work after expiry/restart. Track pending event age, retries and processing failures. Independent scheduling, such as EventBridge Scheduler invoking the same image, requires a justified later decision.

## Deployment and recovery

- [Issue #2](https://github.com/chbarbosa/foodstock/issues/2) remains a blocking deployment prerequisite. Preserve its listener requirements, bind to 0.0.0.0 and honor PORT. Exercise the actual Linux container entry point, external container-network HTTP access, SIGTERM, graceful shutdown and Prisma resource cleanup. Require bounded in-flight transaction completion or rollback before the ECS stop timeout; coordinate readiness, target deregistration and stop timing. Review the current unconditional health endpoint before relying on it for readiness. [Issue #24](https://github.com/chbarbosa/foodstock/issues/24) authentication abuse controls must be validated before external API exposure.
- Build reproducible Linux container images using the supported Node version, locked dependencies, non-root runtime and generated Prisma client. Preserve existing builds, lint, tests, PostgreSQL security gate and release policies. Validate React behavior, security and quality gates according to ADR-011.
- After human-approved release gating, publish the image by immutable digest. Run a one-off migration task with dedicated credentials; abort rollout if migration fails. Use compatible expand/contract migrations and reviewed DB recovery plans. Deploy ECS revision with health checks and automatic failure rollback to a prior usable revision. Publish versioned SPA assets and entry document, and retain rollback artifacts.
- Use encrypted RDS storage/backups and point-in-time recovery for persistent environments. Test restoration. Select Single-AZ only for an explicitly approved noncritical environment; choose Multi-AZ and sufficient task replicas across zones when required by approved availability, RPO and RTO. Monitor pool pressure, DB saturation and task health.
- Use separate local and AWS Terraform configurations, state, endpoints and credentials. Real infrastructure state must be encrypted, access-restricted, versioned and locked. Resource creation and deployment require separate approval.

[AWS connection draining and SIGTERM](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/load-balancer-connection-draining.html)

## Observability

Use OpenTelemetry/OTLP as the application instrumentation standard. CloudWatch is the target for approved structured application logs, metrics and alarms; evaluate an OTel collector alongside the backend and X-Ray for approved trace export under [Issue #27](https://github.com/chbarbosa/foodstock/issues/27).

Measure API and authorization latency, errors, DB and connection-pool pressure, ECS/ALB health, outbox backlog age and retries. Bound metric cardinality, sampling, buffer sizes and retention. Exclude credentials, authorization headers, customer data, SQL parameters and raw sensitive payloads. Telemetry failure must not prevent business processing.

[ADR-010](010-agentic-observability.md) remains in force for agentic telemetry. Its initial local metrics-only scope, filtering, retention and approval requirements continue to apply; external export or activation of additional signals requires separate approval.

## Local development and validation

Docker Compose with real PostgreSQL and production-equivalent restricted database roles remains mandatory for integration, RLS, security, concurrency, rollback, idempotency and outbox tests. Use independent connections for concurrency and preserve all existing required security gates. Use local Linux containers for entry-point lifecycle tests and browser/API validation.

LocalStack may supplement local Terraform and AWS API smoke checks. The following vendor coverage and plan entitlements were verified on 2026-12-19. Recheck against the selected pinned version and exact API operations in Issue #51.

| AWS service | LocalStack coverage and minimum plan | Behavior requiring real AWS validation |
| --- | --- | --- |
| ECS/Fargate and ECR | Base; Docker-backed local task execution, image registry and service APIs, partial Fargate behavior. | ENIs, actual task identities, compute limits, deployment transitions, AZ scheduling and draining. |
| RDS PostgreSQL | Base; local PostgreSQL engine and RDS APIs. Major versions 13–17, minor selection, storage encryption and IAM authentication have documented limitations. | RDS managed roles, exact engine compatibility, TLS, encryption, backups, PITR and Multi-AZ failover. |
| S3 | Hobby; object and bucket APIs. | Effective OAC, bucket policy, encryption and anonymous access denial. |
| CloudFront and ELBv2 | Base; selected routing and resource APIs. CloudFront caching is unimplemented and edge execution differs. | VPC origins, TLS, SG isolation, CDN routing, real cache behavior, ALB health and invalidations. |
| EC2/VPC, IAM, STS and Secrets Manager | Hobby; basic APIs. Base adds IAM policy enforcement. | Managed networking, OIDC trust, PassRole, effective IAM policies, secret rotation and delivery. |
| CloudWatch Logs and Metrics | Hobby; supported API operations. Real local OTel Collector can validate filtering. | Service delivery, IAM, alarms, retention, sampling and cost. |

Hobby is free for eligible personal/noncommercial use with registration/token. Commercial plans include Base, Ultimate and Enterprise. As of review, Base advertises USD 39/user/month annually (45 monthly) and Ultimate USD 89/user/month annually; Enterprise is quoted. Eligible students and approved noncommercial OSS projects may qualify for special access. Verify FoodStock's eligibility and current terms, including CI use, before adoption. No subscription or purchase is authorized. LocalStack is not evidence of complete AWS parity.

Use synthetic data, scoped dummy credentials, explicit emulator endpoints, separate state and enforced denial of unintended AWS calls. Locally running ECS containers may require Docker daemon access; constrain this to an isolated, approved environment without real credentials or host administrative access for agents.

[LocalStack licensing](https://docs.localstack.cloud/aws/licensing/) · [Pricing](https://www.localstack.cloud/pricing) · [ECS](https://docs.localstack.cloud/aws/services/ecs/) · [RDS](https://docs.localstack.cloud/aws/services/rds/) · [CloudFront](https://docs.localstack.cloud/aws/services/cloudfront/) · [IAM enforcement](https://docs.localstack.cloud/aws/developer-tools/security-testing/iam-policy-enforcement/) · [Terms](https://www.localstack.cloud/legal/terms-of-service)

### Production verification requirements

Before approved AWS exposure or operation, demonstrate these outcomes in an authorized nonproduction AWS environment with synthetic data. Follow issue-level scenario review and approval before implementing associated tests.

| Area | Required outcome |
| --- | --- |
| Network and ingress | Only CloudFront reaches the internal ALB through its VPC origin; only authorized SG paths reach Fargate and RDS; direct anonymous S3 requests fail; TLS and DNS work with valid certificates. |
| API routing and caching | Same URL across users/tenants, revoked membership, unauthorized requests and idempotent replays receive correct distinct authorization decisions. No protected/error responses served from cache or rewritten to SPA. OpenAPI methods, query and headers reach NestJS correctly. |
| Identity and secrets | Unauthorized role assumptions, PassRole, secret access and other privilege escalation fail. Scoped task execution, runtime and migration roles function. Rotation succeeds without exposure and has a tested failure recovery path. |
| Data and concurrency | Existing PostgreSQL security/consistency scenarios pass with production-equivalent RDS roles. Contexts clear on reused connections, including rollback; independent connection tests preserve inventory and outbox guarantees. Verify backup restore/PITR, encryption and failover when configured. |
| Release and lifecycle | Actual container ingress, health, graceful SIGTERM/Prisma cleanup, deployment circuit breaker, migration failure handling and rollback work. Concurrent tasks recover outbox leases with one notification effect per event. |
| Observability | Approved signals reach intended destinations, excluded data remains absent, cardinality and retention are bounded, alarms activate and collector failure is recoverable. |
| Availability and budget | Validate agreed load, recovery and availability targets and estimated costs. Exercise AZ or task failure for HA deployments, review DB connection limits and budget alerts. |

Local success cannot establish these managed-service behaviors. The detailed local IaC test plan and expected outcomes must be published and approved under [Issue #51](https://github.com/chbarbosa/foodstock/issues/51) before coding. Security test changes require independent validation and explicit Tech Lead approval.

## Rationale

Fargate preserves the existing NestJS container lifecycle and single-deployment module boundaries while removing host maintenance. RDS matches current PostgreSQL requirements. A private static origin and a private API origin provide a single public HTTPS entry point with explicit cache and access controls. Terraform, local containers and selective emulation support reviewable infrastructure development without needing real cloud credentials during the initial phase.

## Alternatives considered

- **ECS Express Mode.** Simplifies creation of Fargate and ALB resources. Explicit ECS service configuration gives FoodStock direct control over network boundaries, roles, migration tasks and delivery behavior. Reassess Express Mode if its generated resources satisfy these constraints with simpler management.
- **App Runner.** Closed to new customers on 2026-04-30. AWS recommends ECS Express Mode.
- **ECS on EC2 or a single EC2 instance.** Potentially lower compute costs for sustained workloads; introduces host patching, capacity and operational responsibilities.
- **Lambda/API Gateway.** Usage-based compute and scale-to-zero introduce changes to NestJS lifecycle, DB pooling and outbox scheduling.
- **Aurora PostgreSQL.** Additional scaling and failover capabilities require further engine and cost validation. RDS PostgreSQL fits the existing requirements.
- **EKS, external broker or additional API gateway.** These need demonstrated operational or business requirements before adoption.

[AWS App Runner availability](https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html)

## Consequences and cost drivers

Fargate, ALB, RDS and private egress can have persistent baseline costs even with little API traffic. Fargate bills allocated CPU, memory and applicable storage per task duration. ALB bills runtime and capacity usage. RDS bills instance runtime, storage, backup and possible burst credits or additional availability capacity. NAT gateways and interface endpoints incur fixed and traffic-dependent charges; public IPv4 where used, ECR and S3 storage, CloudFront requests/transfer, Secrets Manager and CloudWatch telemetry also contribute.

Use AWS pricing for the selected region, measured sizing and 730-hour monthly baseline; compare disposable lab and availability-oriented production. For scale illustration, a NAT gateway at AWS's Ohio example rate of USD 0.045/hour costs approximately USD 32.85/month before processing and other charges. Actual region, traffic, task sizing, DB class and budget are open decisions. Use budget alerts, limited retention, lifecycle policies and measurement-based right-sizing. Keep initial development local.

[Fargate pricing](https://aws.amazon.com/fargate/pricing/) · [RDS pricing](https://aws.amazon.com/rds/postgresql/pricing/) · [ALB pricing](https://aws.amazon.com/elasticloadbalancing/pricing/) · [VPC pricing](https://aws.amazon.com/vpc/pricing/) · [AWS Pricing Calculator](https://calculator.aws/)

## Coordination and implementation boundaries

- ADR-011 (#46) establishes the AWS/React/Terraform baseline and explicit supersession of historical Cloud Run references. ADR-012 provides the AWS-specific deployment design. Integrate ADR-011 before or with ADR-012 through the respective focused reviews; preserve historical ADRs and their business/security guarantees.
- Issue #2 is a deployment prerequisite and #24 must pass before external exposure. #12 covers detailed outbox scheduling, #27 application observability, and #49 delivery quality gates.
- After the ADRs and applicable test scenarios receive human approval, #51 may implement Terraform and local emulation. #49 coordinates CI/CD after its baseline/frontend/infrastructure dependencies. Preserve PostgreSQL security gates and Flutter-to-React parity requirements.
- This decision does not authorize unapproved dependencies, Terraform implementation, real provisioning, paid services, CI security-policy changes, commit, push, merge or deployment. Review and authorize those activities at their respective gates.
