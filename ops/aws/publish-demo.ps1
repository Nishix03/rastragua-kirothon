#Requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Profile,
    [Parameter(Mandatory)][ValidatePattern('^[a-z]{2}(?:-[a-z0-9]+)+-\d+$')][string]$Region,
    [Parameter(Mandatory)][ValidatePattern('^\d{12}$')][string]$ExpectedAccount,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{40}$')][string]$CommitSha,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$AppId,
    [ValidateNotNullOrEmpty()][string]$Branch = 'main',
    [ValidateSet('Git', 'Manual')][string]$Mode = 'Git',
    [ValidateRange(30, 3600)][int]$HostingTimeoutSeconds = 900,
    [switch]$Apply,
    [switch]$Bootstrap
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$hosting = Join-Path $root 'ops/hosting/amplify.ps1'
$state = Join-Path $root '.local/aws'
$hostingTarget = @{ Profile = $Profile; Region = $Region; AppId = $AppId; Branch = $Branch }

function Save-Json([string]$Path, $Record) {
    $temporary = "$Path.$([guid]::NewGuid()).tmp"
    try {
        $Record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $temporary -Encoding utf8
        [IO.File]::Move($temporary, $Path, $true)
    } finally {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    }
}

$head = git -C $root rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw "git rev-parse HEAD terminó con código $LASTEXITCODE." }
$dirty = git -C $root status --porcelain
if ($LASTEXITCODE -ne 0) { throw "git status terminó con código $LASTEXITCODE." }
if ("$head".Trim() -ine $CommitSha -or $dirty) {
    throw 'La publicación requiere un checkout limpio en el SHA acordado.'
}
if (!(Test-Path -LiteralPath (Join-Path $root 'apps/web/package-lock.json') -PathType Leaf)) {
    throw 'El SHA acordado debe incluir el frontend y su package-lock.json.'
}
if ($Apply -and $Mode -eq 'Git') {
    $remoteRef = git -C $root ls-remote --exit-code origin "refs/heads/$Branch"
    if ($LASTEXITCODE -ne 0) { throw "git ls-remote no encontró refs/heads/$Branch en origin (código $LASTEXITCODE)." }
    $remoteSha = ($remoteRef -split '\s+', 2)[0]
    if ($remoteSha -ine $CommitSha) {
        throw 'El SHA acordado debe ser la revisión actual de la rama de publicación en origin.'
    }
}

& (Join-Path $PSScriptRoot 'preflight.ps1') -Profile $Profile -Region $Region `
    -ExpectedAccount $ExpectedAccount -SkipServiceProbes | Out-Null
$frontend = & $hosting -Action Info @hostingTarget
if ($frontend.RepositoryConnected -ne ($Mode -eq 'Git')) {
    throw 'El modo indicado debe coincidir con el tipo de app de Amplify.'
}

$api = & (Join-Path $PSScriptRoot 'deploy-api.ps1') -Profile $Profile -Region $Region `
    -ExpectedAccount $ExpectedAccount -CommitSha $CommitSha -AllowedOrigins $frontend.AppOrigin `
    -Apply:$Apply -Bootstrap:$Bootstrap
if (!$Apply) { return }

New-Item -ItemType Directory -Path $state -Force | Out-Null
if ($Mode -eq 'Manual') {
    $release = & $hosting -Action Manual @hostingTarget -ApiBaseUrl $api.ApiBaseUrl `
        -CommitSha $CommitSha -TimeoutSeconds $HostingTimeoutSeconds
} else {
    $config = & $hosting -Action Configure @hostingTarget -ApiBaseUrl $api.ApiBaseUrl
    if (!$config.ConfiguredAtUtc) { throw 'Amplify no devolvió la hora de actualización de la rama.' }
    $release = & $hosting -Action Wait @hostingTarget -CommitSha $CommitSha `
        -TimeoutSeconds $HostingTimeoutSeconds -NotBefore ([DateTimeOffset]$config.ConfiguredAtUtc) `
        -RetryStale -StartIfMissing
}

if ($release.JobStatus -cne 'SUCCEED' -or $release.CommitSha -ine $CommitSha -or
    $release.AppOrigin -cne $frontend.AppOrigin -or !$release.JobId) {
    throw 'Amplify no confirmó una compilación exitosa para el origen y SHA esperados.'
}

$evidence = Join-Path $state 'smoke-latest.json'
& (Join-Path $root 'ops/smoke.ps1') -AmplifyUrl $release.AppOrigin -ApiBaseUrl $api.ApiBaseUrl `
    -AwsProfile $Profile -Region $Region -ApiLogGroup $api.GatewayLogGroup -LambdaLogGroup $api.LambdaLogGroup `
    -Sha $CommitSha -JobId $release.JobId -JobStatus $release.JobStatus -EvidencePath $evidence | Out-Null

$healthy = [ordered]@{
    commitSha = $CommitSha.ToLowerInvariant()
    jobId = [string]$release.JobId
    amplifyUrl = [string]$release.AppOrigin
    apiBaseUrl = [string]$api.ApiBaseUrl
    checkedAtUtc = [DateTimeOffset]::UtcNow.ToString('o')
}
Save-Json (Join-Path $state 'last-healthy.json') $healthy
[pscustomobject]$healthy
