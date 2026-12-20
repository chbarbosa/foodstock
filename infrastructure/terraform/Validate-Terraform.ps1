[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

if ($env:FOODSTOCK_TERRAFORM_IMAGE -cnotmatch '^hashicorp/terraform:1\.16\.2@sha256:[a-f0-9]{64}$') {
    throw 'Provide the reviewed exact Terraform image tag and digest.'
}
if (Get-ChildItem Env: | Where-Object { $_.Name -match '^(AWS_|TF_|DOCKER_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$)' }) {
    throw 'Remove inherited credentials, provider, Docker and proxy overrides.'
}
$context = & docker context inspect --format '{{.Endpoints.docker.Host}}'
if ($LASTEXITCODE -ne 0 -or $context -notmatch '^(npipe:////\./pipe/docker(_engine|DesktopLinuxEngine)|unix:///var/run/docker\.sock)$') {
    throw 'A local Docker engine is required.'
}
$mirror = Join-Path $PSScriptRoot '.tooling/provider-mirror'
$cliConfig = Join-Path $PSScriptRoot 'local/terraform.rc'
if (-not (Test-Path -LiteralPath $mirror -PathType Container)) {
    throw 'Reviewed offline provider mirror is required.'
}

foreach ($root in @('local', 'aws')) {
    $directory = Join-Path $PSScriptRoot $root
    if (-not (Test-Path -LiteralPath (Join-Path $directory '.terraform.lock.hcl') -PathType Leaf)) {
        throw "Missing reviewed dependency lock for $root."
    }
    $command = 'terraform fmt -check -recursive && terraform init -backend=false -input=false -lockfile=readonly && terraform validate'
    if ($root -eq 'aws') {
        $command += ' && terraform test'
    }
    $dockerArguments = @(
        'run', '--rm', '--pull', 'never', '--network', 'none', '--read-only',
        '--tmpfs', '/tmp:exec', '--workdir', '/workspace',
        '--volume',"${directory}:/workspace:ro",
        '--volume',"${mirror}:/provider-mirror:ro",
        '--volume',"${cliConfig}:/terraform.rc:ro",
        '--env', 'TF_DATA_DIR=/tmp/terraform-data',
        '--env', 'TF_CLI_CONFIG_FILE=/terraform.rc',
        '--env', 'TF_IN_AUTOMATION=1', '--env', 'CHECKPOINT_DISABLE=1',
        '--env', 'AWS_EC2_METADATA_DISABLED=true',
        '--env', 'AWS_CONFIG_FILE=/dev/null', '--env', 'AWS_SHARED_CREDENTIALS_FILE=/dev/null',
        '--env', 'HTTP_PROXY=', '--env', 'HTTPS_PROXY=', '--env', 'ALL_PROXY=', '--env', 'NO_PROXY=*',
        '--entrypoint', '/bin/sh', $env:FOODSTOCK_TERRAFORM_IMAGE, '-ec', $command
    )
    & docker @dockerArguments
    if ($LASTEXITCODE -ne 0) {
        throw "Offline Terraform validation failed for $root."
    }
}
