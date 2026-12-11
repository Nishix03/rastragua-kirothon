#Requires -Version 7.2
<#
.SYNOPSIS
Creates or reuses the static Amplify Hosting app and branch for the demo.
.DESCRIPTION
Idempotent. Looks up a WEB app by name, creates it without a repository for
manual deployments only when it is missing, and ensures the branch exists.
The appId, branch and origin are written to .local/aws/amplify-app.json, which
stays out of the repository.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Profile,
    [Parameter(Mandatory)][ValidatePattern('^[a-z]{2}(?:-[a-z0-9]+)+-\d+$')][string]$Region,
    [ValidatePattern('^[A-Za-z0-9-]{1,255}$')][string]$Name = 'rastragua',
    [ValidatePattern('^[A-Za-z0-9-]{1,255}$')][string]$Branch = 'main'
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$aws = (Get-Command aws -CommandType Application -TotalCount 1 -ErrorAction Stop).Source
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$recordPath = Join-Path $root '.local/aws/amplify-app.json'

function Invoke-Amplify {
    param([string]$Operation, [string[]]$Options, [switch]$AllowNotFound)
    $response = & $aws amplify $Operation @Options --profile $Profile --region $Region `
        --output json --no-cli-pager --no-cli-auto-prompt --cli-connect-timeout 5 --cli-read-timeout 15 2>&1
    if ($LASTEXITCODE -ne 0) {
        $code = [regex]::Match(($response -join "`n"), 'An error occurred \(([A-Za-z0-9]+)\)').Groups[1].Value
        if ($AllowNotFound -and $code -eq 'NotFoundException') { return $null }
        if ($code) { throw "AWS CLI amplify $Operation failed ($code)." }
        throw "AWS CLI amplify $Operation failed (exit $LASTEXITCODE). Check the named AWS profile, region and connectivity."
    }
    return ConvertFrom-Json -InputObject ($response -join "`n") -AsHashtable
}

$apps = @(Invoke-Amplify list-apps @('--max-items', '100', '--query',
        "apps[?name=='$Name'].{appId:appId,platform:platform,repository:repository,defaultDomain:defaultDomain}"))
$apps = @($apps | Where-Object { $_ })
if ($apps.Count -gt 1) {
    throw "There are $($apps.Count) Amplify apps named '$Name'. Keep one or pass another -Name."
}
$created = $false
if ($apps.Count -eq 1) {
    $app = $apps[0]
    if ($app.platform -ne 'WEB') { throw "Amplify app '$Name' is not a static WEB app." }
} else {
    $app = Invoke-Amplify create-app @('--name', $Name, '--platform', 'WEB', '--query',
        'app.{appId:appId,platform:platform,repository:repository,defaultDomain:defaultDomain}')
    $created = $true
}
if ($app.appId -notmatch '^d[a-z0-9]{1,19}$' -or !$app.defaultDomain) {
    throw 'Amplify did not return a valid appId and default domain.'
}

$branchQuery = 'branch.{displayName:displayName,stage:stage}'
$branchState = Invoke-Amplify get-branch @('--app-id', $app.appId, '--branch-name', $Branch, '--query', $branchQuery) -AllowNotFound
if (!$branchState) {
    $branchState = Invoke-Amplify create-branch @('--app-id', $app.appId, '--branch-name', $Branch,
        '--stage', 'PRODUCTION', '--query', $branchQuery)
}
$origin = "https://$($branchState.displayName).$($app.defaultDomain)"

$record = [ordered]@{
    appId = $app.appId
    branch = $Branch
    appOrigin = $origin
    repositoryConnected = ![string]::IsNullOrWhiteSpace($app.repository)
    region = $Region
    recordedAtUtc = [DateTimeOffset]::UtcNow.ToString('o')
}
$null = New-Item -ItemType Directory -Path (Split-Path -Parent $recordPath) -Force
$record | ConvertTo-Json | Set-Content -LiteralPath $recordPath -Encoding utf8
[pscustomobject]($record + [ordered]@{ Created = $created; RecordPath = $recordPath })
