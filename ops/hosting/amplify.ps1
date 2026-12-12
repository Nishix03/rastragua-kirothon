#Requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Info', 'Configure', 'Wait', 'Manual')][string]$Action,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Profile,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Region,
    [Parameter(Mandatory)][ValidatePattern('^d[a-z0-9]{1,19}$')][string]$AppId,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Branch,
    [uri]$ApiBaseUrl,
    [ValidatePattern('^[a-fA-F0-9]{40}$')][string]$CommitSha,
    [ValidatePattern('^[0-9]+$')][string]$JobId,
    [datetimeoffset]$NotBefore,
    [switch]$RetryStale,
    [switch]$StartIfMissing,
    [ValidateRange(1, 7200)][int]$TimeoutSeconds = 900,
    [ValidateRange(1, 60)][int]$PollSeconds = 10
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$aws = (Get-Command aws -CommandType Application -TotalCount 1 -ErrorAction Stop).Source
$appOptions = @('--app-id', $AppId)
$branchOptions = $appOptions + @('--branch-name', $Branch)
$terminalStates = @('SUCCEED', 'FAILED', 'CANCELLED')

if ($Action -in @('Configure', 'Manual')) {
    if (!$ApiBaseUrl -or !$ApiBaseUrl.IsAbsoluteUri -or $ApiBaseUrl.Scheme -ne 'https' -or
        $ApiBaseUrl.UserInfo -or $ApiBaseUrl.Query -or $ApiBaseUrl.Fragment -or
        $ApiBaseUrl.AbsolutePath.TrimEnd('/').EndsWith('/v1')) {
        throw 'Supply an HTTPS -ApiBaseUrl without credentials, a query, a fragment, or the /v1 suffix.'
    }
    $apiUrl = $ApiBaseUrl.AbsoluteUri.TrimEnd('/')
}
if ($Action -in @('Wait', 'Manual') -and !$CommitSha) {
    throw "-CommitSha is required for $Action. Pass the agreed 40-character Git SHA."
}
if ($RetryStale -and ($Action -ne 'Wait' -or !$PSBoundParameters.ContainsKey('NotBefore') -or $JobId)) {
    throw '-RetryStale requires -Action Wait and -NotBefore, with no -JobId.'
}
if ($StartIfMissing -and ($Action -ne 'Wait' -or $JobId)) {
    throw '-StartIfMissing requires -Action Wait with no -JobId.'
}

function Invoke-Amplify {
    param([string]$Operation, [string[]]$Options)
    $response = & $aws amplify $Operation @Options --profile $Profile --region $Region `
        --output json --no-cli-pager --no-cli-auto-prompt --cli-connect-timeout 5 --cli-read-timeout 15 2>&1
    if ($LASTEXITCODE -ne 0) {
        # Raw CLI messages may include signed URLs or values from update requests.
        $code = [regex]::Match(($response -join "`n"), 'An error occurred \(([A-Za-z0-9]+)\)').Groups[1].Value
        if ($code) { throw "AWS CLI amplify $Operation failed ($code)." }
        throw "AWS CLI amplify $Operation failed (exit $LASTEXITCODE). Check the named AWS profile, region and connectivity."
    }
    return ConvertFrom-Json -InputObject ($response -join "`n") -AsHashtable
}

function Get-SurcoApiBaseUrl {
    $output = & $aws cloudformation describe-stacks --stack-name RastraguaSurcoWeb --profile $Profile --region $Region `
        --query "Stacks[0].Outputs[?OutputKey=='SurcoApiBaseUrl'].OutputValue | [0]" --output json `
        --no-cli-pager --no-cli-auto-prompt --cli-connect-timeout 5 --cli-read-timeout 15 2>&1
    if ($LASTEXITCODE -ne 0) {
        if (($output -join "`n") -match 'ValidationError.*(?:does not exist|not exist)') { return }
        throw 'Could not verify the deployed Surco API URL with the named profile and region.'
    }
    $value = ($output -join "`n") | ConvertFrom-Json
    if (!$value) { return }
    $url = [uri]$value
    if (!$url.IsAbsoluteUri -or $url.Scheme -cne 'https' -or $url.UserInfo -or
        $url.Query -or $url.Fragment -or $url.AbsolutePath -ne '/') {
        throw 'The Surco stack returned an invalid API origin.'
    }
    return $url.GetLeftPart([UriPartial]::Authority)
}

$app = Invoke-Amplify get-app ($appOptions + @('--query', 'app.{repository:repository,platform:platform,defaultDomain:defaultDomain}'))
$branchQuery = 'branch.{displayName:displayName,enableAutoBuild:enableAutoBuild,updateTime:updateTime}'
if ($Action -eq 'Configure') {
    $branchQuery = 'branch.{displayName:displayName,enableAutoBuild:enableAutoBuild,updateTime:updateTime,environmentVariables:environmentVariables}'
}
$branchState = Invoke-Amplify get-branch ($branchOptions + @('--query', $branchQuery))
if (!$app.defaultDomain -or !$branchState.displayName) {
    throw 'Amplify did not return a default domain and branch domain prefix.'
}
$appOrigin = [uri]"https://$($branchState.displayName).$($app.defaultDomain)"
if ($appOrigin.HostNameType -ne [UriHostNameType]::Dns -or $appOrigin.AbsolutePath -ne '/') {
    throw 'Amplify returned an invalid public branch origin.'
}
$target = [ordered]@{
    AppOrigin = $appOrigin.GetLeftPart([UriPartial]::Authority)
    AppId = $AppId
    Branch = $Branch
    RepositoryConnected = ![string]::IsNullOrWhiteSpace($app.repository)
    AutoBuildEnabled = [bool]$branchState.enableAutoBuild
}

function Get-RecentJobs {
    Invoke-Amplify list-jobs ($branchOptions + @('--max-items', '100', '--query',
        'jobSummaries[].{jobId:jobId,commitId:commitId,status:status,startTime:startTime}'))
}

function Get-JobSummary {
    param([string]$Id)
    Invoke-Amplify get-job ($branchOptions + @('--job-id', $Id, '--query',
        'job.summary.{jobId:jobId,commitId:commitId,status:status,startTime:startTime,jobType:jobType}'))
}

function Write-JobResult {
    param($Job)
    if ($Job.status -ne 'SUCCEED') {
        throw "Amplify job $($Job.jobId) for $CommitSha ended in $($Job.status)."
    }
    [pscustomobject]($target + [ordered]@{
        JobId = [string]$Job.jobId
        CommitSha = $CommitSha.ToLowerInvariant()
        JobStatus = $Job.status
        CheckedAtUtc = [datetimeoffset]::UtcNow.ToString('o')
    })
}

function Wait-ForJob {
    param([string]$Id, [datetimeoffset]$Deadline)
    while ([datetimeoffset]::UtcNow -lt $Deadline) {
        $job = Get-JobSummary -Id $Id
        if ($job.status -in $terminalStates) { return $job }
        Start-Sleep -Seconds ([math]::Min($PollSeconds, [math]::Max(0, ($Deadline - [datetimeoffset]::UtcNow).TotalSeconds)))
    }
    throw "Timed out waiting for Amplify job $Id for $CommitSha."
}

if ($Action -eq 'Info') { return [pscustomobject]$target }
if ($Action -in @('Configure', 'Manual')) { $surcoApiUrl = Get-SurcoApiBaseUrl }

if ($Action -eq 'Configure') {
    if (!$target.RepositoryConnected -or $app.platform -ne 'WEB') {
        throw 'Use an existing static Amplify Hosting app connected by the repository owner.'
    }
    $variables = $branchState.environmentVariables ?? @{}
    $changed = !$branchState.enableAutoBuild -or $variables['PUBLIC_API_BASE_URL'] -cne $apiUrl -or
        $variables['PUBLIC_DATA_MODE'] -cne 'live' -or
        ($surcoApiUrl -and $variables['PUBLIC_SURCO_API_BASE_URL'] -cne $surcoApiUrl)
    if ($changed) {
        $variables['PUBLIC_API_BASE_URL'] = $apiUrl
        $variables['PUBLIC_DATA_MODE'] = 'live'
        if ($surcoApiUrl) { $variables['PUBLIC_SURCO_API_BASE_URL'] = $surcoApiUrl }
        $inputFile = [IO.Path]::GetTempFileName()
        try {
            $payload = @{
                appId = $AppId
                branchName = $Branch
                enableAutoBuild = $true
                environmentVariables = $variables
            }
            [IO.File]::WriteAllText($inputFile, ($payload | ConvertTo-Json -Depth 5 -Compress -EscapeHandling EscapeNonAscii))
            $updated = Invoke-Amplify update-branch @('--cli-input-json', "file://$inputFile", '--query', $branchQuery)
            if (!$updated.enableAutoBuild -or $updated.environmentVariables['PUBLIC_API_BASE_URL'] -cne $apiUrl -or
                $updated.environmentVariables['PUBLIC_DATA_MODE'] -cne 'live' -or
                ($surcoApiUrl -and $updated.environmentVariables['PUBLIC_SURCO_API_BASE_URL'] -cne $surcoApiUrl)) {
                throw 'Amplify did not confirm the requested build settings.'
            }
            $branchState = $updated
        } finally {
            Remove-Item -LiteralPath $inputFile -Force
        }
    }
    $target.AutoBuildEnabled = $true
    return [pscustomobject]($target + [ordered]@{
        Changed = $changed
        ConfiguredAtUtc = ([datetimeoffset]$branchState.updateTime).ToUniversalTime().ToString('o')
    })
}

if ($Action -eq 'Wait') {
    if (!$target.RepositoryConnected) { throw 'Use Manual for a static Amplify app with no Git connection.' }
    $deadline = [datetimeoffset]::UtcNow.AddSeconds($TimeoutSeconds)
    while (!$JobId -and [datetimeoffset]::UtcNow -lt $deadline) {
        $recent = @(Get-RecentJobs | Where-Object { $_.jobId } | Sort-Object { [bigint]$_.jobId } -Descending)
        $matching = @($recent | Where-Object { $_.commitId -eq $CommitSha })
        if ($StartIfMissing) {
            $otherActive = $recent | Where-Object {
                $_.commitId -ne $CommitSha -and $_.status -notin $terminalStates
            } | Select-Object -First 1
            if ($otherActive -and ($matching.Count -eq 0 -or [bigint]$otherActive.jobId -gt [bigint]$matching[0].jobId)) {
                throw "Amplify job $($otherActive.jobId) is active for another SHA. Wait before releasing this commit."
            }
        }
        $fresh = $matching | Where-Object { !$NotBefore -or !$_.startTime -or [datetimeoffset]$_.startTime -ge $NotBefore } | Select-Object -First 1
        if ($fresh) {
            $JobId = $fresh.jobId
            break
        }
        if ($matching.Count -gt 0 -and $matching[0].status -in $terminalStates -and $RetryStale) {
            if ($recent[0].commitId -ne $CommitSha) {
                throw 'The latest Amplify job belongs to another SHA. Confirm the release SHA before retrying.'
            }
            $retry = Invoke-Amplify start-job ($branchOptions + @('--job-type', 'RETRY', '--job-id',
                $matching[0].jobId, '--query', 'jobSummary.{jobId:jobId,commitId:commitId}'))
            if (!$retry.jobId -or ($retry.commitId -and $retry.commitId -ne $CommitSha)) {
                throw 'Amplify did not confirm a retry of the requested SHA.'
            }
            $JobId = $retry.jobId
            break
        }
        if ($StartIfMissing -and $matching.Count -eq 0) {
            # RELEASE builds the branch head. The caller must verify that head
            # before enabling this fallback, and the completed job is verified below.
            $release = Invoke-Amplify start-job ($branchOptions + @('--job-type', 'RELEASE', '--commit-id',
                $CommitSha.ToLowerInvariant(), '--query', 'jobSummary.jobId'))
            if (!$release) { throw 'Amplify did not return an ID for the release job.' }
            $JobId = $release
            break
        }
        Start-Sleep -Seconds ([math]::Min($PollSeconds, [math]::Max(0, ($deadline - [datetimeoffset]::UtcNow).TotalSeconds)))
    }
    if (!$JobId) { throw "Timed out finding an Amplify job for $CommitSha after the required configuration time." }
    $job = Wait-ForJob -Id $JobId -Deadline $deadline
    if ($job.commitId -ne $CommitSha -or ($NotBefore -and (!$job.startTime -or [datetimeoffset]$job.startTime -lt $NotBefore))) {
        throw "Amplify job $JobId did not build the agreed SHA after the required configuration time."
    }
    $newerDeployment = Get-RecentJobs | Where-Object {
        $_.status -eq 'SUCCEED' -and [bigint]$_.jobId -gt [bigint]$JobId -and $_.commitId -ne $CommitSha
    } | Select-Object -First 1
    if ($newerDeployment) { throw 'A newer SHA was deployed while verifying this Amplify job.' }
    return Write-JobResult -Job $job
}

if ($target.RepositoryConnected -or $app.platform -ne 'WEB') {
    throw 'Manual deployment requires an existing static Amplify Hosting app without a Git connection.'
}

# Manual Amplify jobs do not report a Git SHA. Keep the uploaded job's identity per
# target outside the repository so an interrupted deployment can be resumed safely.
$receiptKey = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes(
    "$Region/$AppId/$Branch")))
$receiptPath = Join-Path ([IO.Path]::GetTempPath()) "rastragua-amplify-$receiptKey.json"
$lockPath = "$receiptPath.lock"
$lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
try {
    $receipt = $null
    if (Test-Path -LiteralPath $receiptPath) {
        $receipt = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json -AsHashtable
    }
    $previousJob = $null
    if ($receipt -and $receipt.commitSha -eq $CommitSha -and $receipt.apiBaseUrl -ceq $apiUrl -and
        [string]$receipt.surcoApiBaseUrl -ceq [string]$surcoApiUrl) {
        $previousJob = Get-JobSummary -Id $receipt.jobId
    }
    if ($JobId -and (!$previousJob -or $JobId -ne $previousJob.jobId)) {
        throw 'The manual job does not match the local receipt for this SHA and API URL.'
    }
    $latest = Get-RecentJobs | Where-Object { $_.jobId } | Sort-Object { [bigint]$_.jobId } -Descending | Select-Object -First 1
    if ($previousJob -and $previousJob.status -notin @('FAILED', 'CANCELLED') -and
        (!$latest -or [bigint]$latest.jobId -le [bigint]$previousJob.jobId)) {
        $JobId = $previousJob.jobId
    } elseif ($JobId) {
        throw "Manual job $JobId failed or was superseded. To create a new deployment, omit -JobId."
    } else {
        if ($latest -and $latest.status -notin ($terminalStates + 'CREATED')) {
            throw "Manual Amplify job $($latest.jobId) is still active. Wait before starting another deployment."
        }
        $repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
        $actualSha = & git -C $repoRoot rev-parse HEAD
        if ($LASTEXITCODE -ne 0 -or $actualSha -ne $CommitSha) { throw 'Check out the agreed SHA before building the manual ZIP.' }
        $dirty = & git -C $repoRoot status --porcelain --untracked-files=all
        if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Build the manual ZIP from a clean checkout.' }
        $nodeMajor = & node -p 'process.versions.node.split(".")[0]'
        if ($LASTEXITCODE -ne 0 -or $nodeMajor -ne '24') { throw 'Use Node.js 24 for the manual build to match amplify.yml.' }

        $webDirectory = Join-Path $repoRoot 'apps/web'
        $previousApiUrl = $env:PUBLIC_API_BASE_URL
        $previousSurcoApiUrl = $env:PUBLIC_SURCO_API_BASE_URL
        $previousMode = $env:PUBLIC_DATA_MODE
        try {
            $env:PUBLIC_API_BASE_URL = $apiUrl
            $env:PUBLIC_SURCO_API_BASE_URL = $surcoApiUrl
            $env:PUBLIC_DATA_MODE = 'live'
            $npm = if ($IsWindows) { 'npm.cmd' } else { 'npm' }
            & $npm --prefix $webDirectory ci | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Frontend npm ci failed.' }
            & $npm --prefix $webDirectory run build | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Frontend npm run build failed.' }
        } finally {
            $env:PUBLIC_API_BASE_URL = $previousApiUrl
            $env:PUBLIC_SURCO_API_BASE_URL = $previousSurcoApiUrl
            $env:PUBLIC_DATA_MODE = $previousMode
        }

        $artifact = Join-Path $webDirectory 'dist'
        if (!(Test-Path -LiteralPath (Join-Path $artifact 'index.html') -PathType Leaf)) {
            throw 'The frontend build must produce apps/web/dist/index.html.'
        }
        $zipPath = Join-Path ([IO.Path]::GetTempPath()) "rastragua-$([guid]::NewGuid()).zip"
        try {
            [IO.Compression.ZipFile]::CreateFromDirectory($artifact, $zipPath)
            $deployment = Invoke-Amplify create-deployment ($branchOptions + @('--query', '{jobId:jobId,zipUploadUrl:zipUploadUrl}'))
            if (!$deployment.jobId -or !$deployment.zipUploadUrl) { throw 'Amplify did not allocate a ZIP upload.' }
            try {
                Invoke-WebRequest -Uri $deployment.zipUploadUrl -Method Put -InFile $zipPath -ContentType 'application/zip' `
                    -MaximumRedirection 0 -TimeoutSec 120 -ErrorAction Stop -Verbose:$false -Debug:$false | Out-Null
            } catch {
                throw "Amplify ZIP upload failed for job $($deployment.jobId)."
            }
            $JobId = $deployment.jobId
            $receipt = @{ jobId = $JobId; commitSha = $CommitSha; apiBaseUrl = $apiUrl; surcoApiBaseUrl = $surcoApiUrl }
            [IO.File]::WriteAllText($receiptPath, ($receipt | ConvertTo-Json -Compress))
            $previousJob = @{ status = 'CREATED' }
        } finally {
            if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
        }
    }

    if ($previousJob.status -eq 'CREATED') {
        $null = Invoke-Amplify start-deployment ($branchOptions + @('--job-id', $JobId, '--query', 'jobSummary.jobId'))
    }
    $job = Wait-ForJob -Id $JobId -Deadline ([datetimeoffset]::UtcNow.AddSeconds($TimeoutSeconds))
    # Amplify returns an empty jobType for ZIP deployments; the app has no Git connection (checked above).
    if ($job.jobType -and $job.jobType -ne 'MANUAL') { throw "Amplify job $JobId is not a manual ZIP deployment." }
    return Write-JobResult -Job $job
} finally {
    $lock.Dispose()
}
