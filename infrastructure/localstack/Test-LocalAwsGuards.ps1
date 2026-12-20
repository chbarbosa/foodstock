[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$runner = Join-Path $PSScriptRoot 'Run-LocalAws.ps1'
$validationRunner = Join-Path $PSScriptRoot '../terraform/Validate-Terraform.ps1'
$script:dockerCalls = 0

function docker {
    $script:dockerCalls++
    throw 'Unexpected Docker invocation.'
}

function Assert-NoLeak {
    param([object[]]$Output)
    $rendered = ($Output | Out-String)
    foreach ($secret in @('synthetic-test-token', 'synthetic-unsafe-input')) {
        if ($rendered.Contains($secret)) {
            throw 'Synthetic credential appeared in runner output.'
        }
    }
    if ($script:dockerCalls -ne 0) {
        throw 'Rejected input invoked Docker.'
    }
}

# Supply synthetic values only. No scenario may reach Docker.
$guardVariables = @(
    'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_PROFILE', 'AWS_REGION',
    'AWS_ENDPOINT_URL', 'AWS_ENDPOINT_URL_STS', 'AWS_WEB_IDENTITY_TOKEN_FILE',
    'AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE', 'AWS_CONTAINER_CREDENTIALS_FULL_URI',
    'AWS_EC2_METADATA_DISABLED', 'TF_CLI_ARGS', 'TF_CLI_ARGS_plan', 'TF_DATA_DIR',
    'TF_CLI_CONFIG_FILE', 'TF_VAR_account_id', 'DOCKER_HOST', 'COMPOSE_PROJECT_NAME',
    'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'
)
$inherited = Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(AWS_|TF_|COMPOSE_|DOCKER_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$)'
}
$names = @(
    'LOCALSTACK_AUTH_TOKEN', 'FOODSTOCK_LOCALSTACK_IMAGE', 'FOODSTOCK_TERRAFORM_IMAGE'
) + $guardVariables + @($inherited.Name) | Sort-Object -Unique
$original = @{}
foreach ($name in $names) {
    $original[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

function Assert-Rejected {
    param([string]$Expected, [switch]$ApprovedLicence)
    $output = @()
    $failure = $null
    try {
        & $runner -LicenseConfirmed:$ApprovedLicence *>&1 | ForEach-Object { $output += $_ }
    }
    catch {
        $failure = $_
    }
    Assert-NoLeak ($output + @($failure))
    if ($null -eq $failure -or $failure.Exception.Message -ne $Expected) {
        throw 'Runner did not reject input with the expected error.'
    }
}

function Assert-ValidationRejected {
    param([string]$Expected)
    $output = @()
    $failure = $null
    try {
        & $validationRunner *>&1 | ForEach-Object { $output += $_ }
    }
    catch {
        $failure = $_
    }
    Assert-NoLeak ($output + @($failure))
    if ($null -eq $failure -or $failure.Exception.Message -ne $Expected) {
        throw 'Validation runner did not reject input with the expected error.'
    }
}

try {
    foreach ($name in $names) {
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
    }
    Assert-Rejected 'An eligible noncommercial Hobby or approved OSS licence and token must be confirmed first.'
    Assert-Rejected 'An eligible noncommercial Hobby or approved OSS licence and token must be confirmed first.' -ApprovedLicence
    $env:LOCALSTACK_AUTH_TOKEN = 'synthetic-test-token'
    Assert-Rejected 'An eligible noncommercial Hobby or approved OSS licence and token must be confirmed first.'
    $env:FOODSTOCK_LOCALSTACK_IMAGE = 'localstack/localstack:latest'
    $env:FOODSTOCK_TERRAFORM_IMAGE = 'hashicorp/terraform:latest'
    Assert-Rejected 'Use reviewed exact image tags and digests.' -ApprovedLicence

    $env:FOODSTOCK_LOCALSTACK_IMAGE = 'localstack/localstack:2026.12.0@sha256:' + ('0' * 64)
    $env:FOODSTOCK_TERRAFORM_IMAGE = 'hashicorp/terraform:1.16.2@sha256:' + ('0' * 64)
    foreach ($name in $guardVariables) {
        [Environment]::SetEnvironmentVariable($name, 'synthetic-unsafe-input', 'Process')
        Assert-Rejected 'Remove inherited AWS, Terraform, Docker, Compose and proxy overrides before running.' -ApprovedLicence
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
    }
    foreach ($argument in @('ProjectName', 'TerraformRoot', 'StatePath', 'Endpoint')) {
        $rejected = $false
        $parameters = @{ LicenseConfirmed = $true }
        $parameters[$argument] = 'synthetic-unsafe-input'
        $output = @()
        $failure = $null
        try {
            & $runner @parameters *>&1 | ForEach-Object { $output += $_ }
        }
        catch [System.Management.Automation.ParameterBindingException] {
            $rejected = $true
            $failure = $_
        }
        Assert-NoLeak ($output + @($failure))
        if (-not $rejected) {
            throw 'An arbitrary project, root, state or endpoint argument was accepted.'
        }
    }
    $env:FOODSTOCK_TERRAFORM_IMAGE = 'hashicorp/terraform:latest'
    Assert-ValidationRejected 'Provide the reviewed exact Terraform image tag and digest.'
    $env:FOODSTOCK_TERRAFORM_IMAGE = 'hashicorp/terraform:1.16.2@sha256:' + ('0' * 64)
    foreach ($name in $guardVariables | Where-Object { $_ -notmatch '^COMPOSE_' }) {
        [Environment]::SetEnvironmentVariable($name, 'synthetic-unsafe-input', 'Process')
        Assert-ValidationRejected 'Remove inherited credentials, provider, Docker and proxy overrides.'
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
    }
    Write-Output "PASS: local runner licence, image pin, $($guardVariables.Count) environment and 4 argument rejections; validation runner image pin and $($guardVariables.Count - 1) environment rejections. No Docker calls or synthetic credential output."
}
finally {
    foreach ($name in $names) {
        [Environment]::SetEnvironmentVariable($name, $original[$name], 'Process')
    }
}
