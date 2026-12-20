[CmdletBinding()]
param(
    [switch]$LicenseConfirmed
)

$ErrorActionPreference = 'Stop'

function Invoke-Docker {
    param([Parameter(Mandatory)][string[]]$Arguments)
    & docker @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker command failed. Local AWS run stopped.'
    }
}

if (-not $LicenseConfirmed -or [string]::IsNullOrWhiteSpace($env:LOCALSTACK_AUTH_TOKEN)) {
    throw 'An eligible noncommercial Hobby or approved OSS licence and token must be confirmed first.'
}

if ($env:FOODSTOCK_LOCALSTACK_IMAGE -cnotmatch '^localstack/localstack(-pro)?:2026\.12\.0@sha256:[a-f0-9]{64}$' -or
    $env:FOODSTOCK_TERRAFORM_IMAGE -cnotmatch '^hashicorp/terraform:1\.16\.2@sha256:[a-f0-9]{64}$') {
    throw 'Use reviewed exact image tags and digests.'
}

$unsafe = Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(AWS_|TF_|COMPOSE_|DOCKER_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$)'
}
if ($unsafe) {
    throw 'Remove inherited AWS, Terraform, Docker, Compose and proxy overrides before running.'
}
$context = & docker context inspect --format '{{.Endpoints.docker.Host}}'
if ($LASTEXITCODE -ne 0 -or $context -notmatch '^(npipe:////\./pipe/docker(_engine|DesktopLinuxEngine)|unix:///var/run/docker\.sock)$') {
    throw 'A local Docker engine is required.'
}

$tfRoot = Join-Path $PSScriptRoot '../terraform'
if (-not (Test-Path -LiteralPath (Join-Path $tfRoot 'local/.terraform.lock.hcl') -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $tfRoot '.tooling/provider-mirror') -PathType Container)) {
    throw 'The reviewed provider lock and offline Linux mirror are required.'
}

$project = 'foodstock-local-aws-' + [Guid]::NewGuid().ToString('N')
$compose = @('compose', '--project-name', $project, '--file', (Join-Path $PSScriptRoot 'compose.yaml'))
$started = $false
$env:COMPOSE_DISABLE_ENV_FILE = '1'
try {
    # Both services use only the same internal network. No public network or
    # licence-validation egress is permitted by this starter configuration.
    $started = $true
    Invoke-Docker ($compose + @('up', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '90', 'localstack'))
    $network = & docker network inspect --format '{{.Internal}} {{index .Options "com.docker.network.bridge.gateway_mode_ipv4"}}' ($project + '_isolated')
    if ($LASTEXITCODE -ne 0 -or $network -ne 'true isolated') {
        throw 'Internal network boundary could not be verified.'
    }
    $container = & docker @compose ps -q localstack
    $networkCount = & docker inspect --format '{{len .NetworkSettings.Networks}}' $container
    if ($LASTEXITCODE -ne 0 -or $networkCount -ne '1') {
        throw 'Emulator network isolation could not be verified.'
    }

    $aws = $compose + @('exec', '-T', 'localstack', 'awslocal', '--endpoint-url', 'http://localhost:4566')
    $account = & docker @aws sts get-caller-identity --query Account --output text
    if ($LASTEXITCODE -ne 0 -or $account.Trim() -ne '000000000000') {
        throw 'The synthetic LocalStack account could not be verified.'
    }

    $terraform = $compose + @('run', '--rm', '--no-deps', '-T', 'terraform')
    # The documentation-reserved TEST-NET address is a controlled negative
    # probe. No AWS destination is contacted.
    Invoke-Docker ($compose + @('exec', '-T', 'localstack', 'sh', '-ec', 'if curl --noproxy "*" --connect-timeout 2 --max-time 3 --silent http://192.0.2.1:4566 >/dev/null; then exit 1; fi'))
    Invoke-Docker ($compose + @('run', '--rm', '--no-deps', '-T', '--entrypoint', '/bin/sh', 'terraform', '-ec', 'routes=$(ip -4 route show default); test -z "$routes"; routes=$(ip -6 route show default); test -z "$routes"'))
    Invoke-Docker ($terraform + @('init', '-input=false', '-lockfile=readonly'))
    Invoke-Docker ($terraform + @('fmt', '-check'))
    Invoke-Docker ($terraform + @('validate'))
    Invoke-Docker ($terraform + @('plan', '-input=false', '-out=/run/foodstock/local.plan'))
    $planJson = & docker @terraform show -json /run/foodstock/local.plan
    if ($LASTEXITCODE -ne 0) {
        throw 'The local plan could not be inspected.'
    }
    $changes = ($planJson | ConvertFrom-Json).resource_changes | Where-Object mode -eq 'managed'
    $expectedAddresses = @(
        'terraform_data.local_account', 'aws_s3_bucket.spa', 'aws_s3_bucket_public_access_block.spa',
        'aws_s3_bucket_ownership_controls.spa', 'aws_vpc.smoke', 'aws_subnet.smoke',
        'aws_security_group.smoke', 'aws_iam_role.smoke', 'aws_iam_role_policy.smoke',
        'aws_secretsmanager_secret.smoke', 'aws_cloudwatch_log_group.smoke'
    )
    if ((Compare-Object $expectedAddresses @($changes.address)) -or
        ($changes | Where-Object { ($_.change.actions -join ',') -ne 'create' })) {
        throw 'Unexpected resource or action in disposable local plan.'
    }
    Invoke-Docker ($terraform + @('apply', '-input=false', '/run/foodstock/local.plan'))

    Invoke-Docker ($compose + @('exec', '-T', 'localstack', 'sh', '/opt/foodstock/smoke.sh'))

    & docker @terraform plan -input=false -detailed-exitcode
    if ($LASTEXITCODE -ne 0) {
        throw 'Local plan did not converge.'
    }
    Invoke-Docker ($terraform + @('destroy', '-input=false', '-auto-approve'))
    $remaining = & docker @terraform state list
    if ($LASTEXITCODE -ne 0 -or $remaining) {
        throw 'Terraform state still contains resources after destroy.'
    }
    $remainingBuckets = & docker @aws s3api list-buckets --query "length(Buckets[?Name=='foodstock-local-spa'])" --output text
    if ($LASTEXITCODE -ne 0 -or $remainingBuckets -ne '0') {
        throw 'The disposable S3 bucket was not removed.'
    }
    $remainingVpcs = & docker @aws ec2 describe-vpcs --filters 'Name=cidr,Values=10.90.0.0/16' --query 'length(Vpcs)' --output text
    if ($LASTEXITCODE -ne 0 -or $remainingVpcs -ne '0') {
        throw 'The disposable VPC was not removed.'
    }
}
finally {
    try {
        if ($started) {
            # Project name is generated internally; this cannot select the existing
            # PostgreSQL Compose project or its volume.
            Invoke-Docker ($compose + @('down', '--volumes', '--remove-orphans'))
        }
    }
    finally {
        Remove-Item Env:COMPOSE_DISABLE_ENV_FILE -ErrorAction SilentlyContinue
    }
}
